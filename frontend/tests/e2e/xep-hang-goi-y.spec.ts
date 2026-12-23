import { randomUUID } from "node:crypto";
import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { API_URL, docShot, expect, test } from "./support/fixtures";
import { cards, FOR_YOU_LIST, forYouItems, GRID, newEmail, openShop, PREFERENCE_TITLE } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/xep-hang-goi-y.md (TC-15 → TC-36; TC-01 → TC-14 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/xep-hang-goi-y.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/xep-hang-goi-y.spec.ts --headed --workers=1
 *
 * Mỗi test dùng anonId mới và khách mới. Hồ sơ POPULAR không cache (§5.4), hồ sơ PROFILE / PREFERENCE cache
 * 5 phút và VIEW không xoá cache: test nào cần thấy VIEW vừa gửi thì đọc hồ sơ (profile / for-you / related)
 * lần đầu SAU khi gửi. Lượt tải 30 ngày ở DB local bị các spec khác làm lệch, nên test POPULAR chỉ kiểm tính
 * chất (số phong cách, quota Premium), không kiểm thứ tự cụ thể.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";
const ANON_KEY = "downbeat.anonId";
const NOT_FOUND = "Không tìm thấy LUT";

/** 6 LUT phong cách `lanh` của seed (★ = Premium: xanh-dem, anh-trang, bang-gia). */
const COLD = {
  "xanh-dem": "Xanh Đêm",
  "anh-trang": "Ánh Trăng",
  "bang-gia": "Băng Giá",
  "bac-cuc": "Bắc Cực",
  "da-lat-suong": "Đà Lạt Sương",
  "mua-pho": "Mưa Phố"
} as const;
const COLD_SLUGS = Object.keys(COLD);
const COLD_TITLES: string[] = Object.values(COLD);
const VIEWED = ["xanh-dem", "da-lat-suong", "bang-gia"];

type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };
type Strategy = "PROFILE" | "PREFERENCE" | "POPULAR";
interface LutItem {
  id: number;
  slug: string;
  title: string;
  style: string;
  isPremium: number;
  downloadCount: number;
  coverUrl?: string;
  categories?: string[];
  reason?: string;
  score?: number;
  similarity?: number;
}
interface ForYou {
  impressionId?: number;
  strategy: Strategy;
  items: LutItem[];
}
interface Paged {
  total: number;
  page: number;
  items: LutItem[];
}
interface Signal {
  type: string;
  lutId?: number;
  count: number;
  weight: number;
}
interface Profile {
  strategy: Strategy;
  signals: Signal[];
}

// ───────────────────────── Helper API ─────────────────────────

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

async function fail(res: APIResponse, status: number, message: string, errorCode: string) {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(status);
  const body = await res.json();
  expect(body.errorCode).toBe(errorCode);
  expect(body.message).toBe(message);
  return body;
}

async function newCustomer(request: APIRequestContext, name = "Khách Gợi Ý"): Promise<Customer> {
  const email = newEmail();
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(
    await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } })
  );
  return { ...t, email, name };
}

const lutIds = new Map<string, number>();
async function lutId(request: APIRequestContext, slug: string) {
  if (!lutIds.has(slug)) {
    const r = await ok<{ id: number }>(await request.get(url("lut/public/get"), { params: { slug } }));
    lutIds.set(slug, r.id);
  }
  return lutIds.get(slug)!;
}

/** Id LUT (kể cả DRAFT / HIDDEN) qua API quản trị. */
async function adminLutId(api: APIRequestContext, slug: string) {
  const r = await ok<{ items: { id: number; slug: string }[] }>(
    await api.get("lut/list", { params: { keyword: slug, limit: 100 } })
  );
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug}`).toBeTruthy();
  return item!.id;
}

/** API của lát này; `token` null = không gửi Authorization. */
function rec(request: APIRequestContext) {
  const h = (token?: string | null) => (token ? bearer(token) : {});
  return {
    forYouRes: (data?: { anonId?: string; limit?: number }, token?: string | null) =>
      request.post(url("recommend/public/for-you"), { ...(data === undefined ? {} : { data }), headers: h(token) }),
    forYou: async (data?: { anonId?: string; limit?: number }, token?: string | null) =>
      ok<ForYou>(
        await request.post(url("recommend/public/for-you"), {
          ...(data === undefined ? {} : { data }),
          headers: h(token)
        })
      ),
    dismissRes: (data: { lutId?: number; impressionId?: number }, token?: string | null) =>
      request.post(url("recommend/dismiss"), { data, headers: h(token) }),
    dismiss: async (data: { lutId?: number; impressionId?: number }, token: string) =>
      ok<boolean>(await request.post(url("recommend/dismiss"), { data, headers: h(token) })),
    relatedRes: (params: Record<string, string | number>, token?: string | null) =>
      request.get(url("lut/public/related"), { params, headers: h(token) }),
    related: async (params: Record<string, string | number>, token?: string | null) =>
      ok<Paged>(await request.get(url("lut/public/related"), { params, headers: h(token) })),
    event: async (data: { anonId?: string; type: string; lutId: number; impressionId?: number }, token?: string | null) =>
      ok<boolean>(await request.post(url("recommend/public/event"), { data, headers: h(token) })),
    profile: async (data: { anonId?: string }, token?: string | null) =>
      ok<Profile>(await request.post(url("recommend/public/profile"), { data, headers: h(token) })),
    savePref: async (categorySlugs: string[], token: string) =>
      ok(await request.post(url("account/preference"), { data: { categorySlugs }, headers: h(token) }))
  };
}

/** VIEW 3 LUT lạnh (xanh-dem, da-lat-suong, bang-gia), mỗi lần phải `true`. */
async function viewCold(request: APIRequestContext, anonId: string, token?: string | null) {
  const r = rec(request);
  for (const slug of VIEWED) {
    expect(await r.event({ anonId, type: "VIEW", lutId: await lutId(request, slug) }, token), `VIEW ${slug}`).toBe(
      true
    );
  }
}

const premiumCount = (items: LutItem[]) => items.filter((i) => i.isPremium === 1).length;
const expectUnique = (items: LutItem[]) => expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
const POPULAR_REASONS = ["Đang được tải nhiều", "Mới thêm vào kho"];

function expectPopular(r: ForYou, limit: number) {
  expect(r.strategy).toBe("POPULAR");
  expect(r.items).toHaveLength(limit);
  expectUnique(r.items);
  expect(premiumCount(r.items)).toBeLessThanOrEqual(Math.floor(limit * 0.34 + 1e-9));
  for (const i of r.items) {
    expect(POPULAR_REASONS, `${i.slug}: ${i.reason}`).toContain(i.reason);
    expect(i.score, `${i.slug} không được có score khi POPULAR`).toBeUndefined();
  }
  expect(r.impressionId).toBeGreaterThan(0);
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-15 khách vãng lai lần đầu: POPULAR, 12 LUT, xen kẽ phong cách, ≤ 4 Premium (API-01)", async ({
    request
  }) => {
    const r = rec(request);
    const anonId = randomUUID();
    const first = await r.forYou({ anonId });
    expectPopular(first, 12);
    expect(new Set(first.items.slice(0, 8).map((i) => i.style)).size, "8 LUT đầu có 8 phong cách").toBe(8);
    // item có đủ khoá của lut/public/get
    expect(first.items[0]).toMatchObject({ slug: expect.any(String), title: expect.any(String) });
    expect(first.items[0].coverUrl).toBeTruthy();
    expect(Array.isArray(first.items[0].categories)).toBe(true);

    const second = await r.forYou({ anonId });
    expectPopular(second, 12);
    expect(second.impressionId!).toBeGreaterThan(first.impressionId!);

    const noBody = await r.forYou(undefined);
    expectPopular(noBody, 12);
  });

  test("TC-16 limit: 24, 100 → 24, 0 / −3 → 12, 5 (≤ 1 Premium)", async ({ request }) => {
    const r = rec(request);
    const anonId = randomUUID();
    const cases: [number, number][] = [
      [24, 24],
      [100, 24],
      [0, 12],
      [-3, 12],
      [5, 5]
    ];
    for (const [limit, expected] of cases) {
      const res = await r.forYou({ anonId, limit });
      expect(res.items, `limit ${limit}`).toHaveLength(expected);
      expectUnique(res.items);
      expect(premiumCount(res.items), `limit ${limit}`).toBeLessThanOrEqual(Math.floor(expected * 0.34 + 1e-9));
    }
  });

  test("TC-17 3 VIEW LUT lạnh → PROFILE ngay, LUT lạnh lên đầu, có score + câu giải thích (API-02)", async ({
    request
  }) => {
    const r = rec(request);
    const anonId = randomUUID();
    expect((await r.forYou({ anonId })).strategy).toBe("POPULAR");
    await viewCold(request, anonId);

    const res = await r.forYou({ anonId });
    expect(res.strategy, "hồ sơ POPULAR không cache → đổi ngay").toBe("PROFILE");
    expect(res.items).toHaveLength(12);
    expectUnique(res.items);
    expect(res.items[0].style).toBe("lanh");
    expect(res.items.slice(0, 6).filter((i) => i.style === "lanh").length).toBeGreaterThanOrEqual(4);
    expect(premiumCount(res.items)).toBeLessThanOrEqual(4);
    expect(res.impressionId).toBeGreaterThan(0);
    for (const i of res.items) {
      expect(typeof i.score, `${i.slug} score`).toBe("number");
      expect(i.reason, `${i.slug} reason`).toBeTruthy();
      if (VIEWED.includes(i.slug)) expect(i.reason).toBe("Bạn đã xem LUT này");
    }
  });

  test("TC-18 chỉ khai báo phim-nhua → PREFERENCE, câu \"Vì bạn thích phong cách Phim nhựa\" (API-03)", async ({
    request
  }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    await r.savePref(["phim-nhua"], c.token);
    const res = await r.forYou({}, c.token);
    expect(res.strategy).toBe("PREFERENCE");
    expect(res.items[0].style).toBe("phim-nhua");
    const film = res.items.filter((i) => i.style === "phim-nhua");
    expect(film.length).toBeGreaterThanOrEqual(1);
    for (const i of film) expect(i.reason, i.slug).toBe("Vì bạn thích phong cách Phim nhựa");
    expect(premiumCount(res.items)).toBeLessThanOrEqual(4);
  });

  test("TC-19 LUT đã tải biến mất; score = similarity khi hồ sơ chỉ có một LUT (API-05)", async ({ request }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const mua = await lutId(request, "mua-thu-ha-noi");
    await ok(await request.post(url("lut/download"), { data: { lutId: mua }, headers: bearer(c.token) }));

    const res = await r.forYou({}, c.token);
    expect(res.strategy).toBe("PROFILE");
    expect(res.items.map((i) => i.slug)).not.toContain("mua-thu-ha-noi");
    expectUnique(res.items);

    const base = await r.related({ slug: "mua-thu-ha-noi", limit: 48 });
    const simOf = new Map(base.items.map((i) => [i.slug, i.similarity!]));
    let compared = 0;
    for (const i of res.items) {
      if (!simOf.has(i.slug)) continue;
      expect(Math.abs(i.score! - simOf.get(i.slug)!), `${i.slug}: score ${i.score} vs sim ${simOf.get(i.slug)}`)
        .toBeLessThanOrEqual(0.0001);
      compared++;
    }
    expect(compared, "phần lớn LUT gợi ý có trong related").toBeGreaterThanOrEqual(6);

    const re =
      /^(Cùng phong cách .+ với Mùa Thu Hà Nội bạn đã tải|Tông màu giống Mùa Thu Hà Nội bạn đã tải|Có “.+” như các LUT bạn hay xem|Thuộc danh mục .+ bạn quan tâm|Cùng tác giả .+|Có thể hợp gu của bạn)$/;
    for (const i of res.items) expect(i.reason, i.slug).toMatch(re);
    expect(res.items.some((i) => i.reason!.includes("Mùa Thu Hà Nội bạn đã tải"))).toBe(true);
  });

  test("TC-20 dismiss: loại khỏi gợi ý, lần hai false, hồ sơ có DISMISS −4; lỗi 404 / 401 (API-06)", async ({
    request,
    api
  }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const first = await r.forYou({}, c.token);
    expect(first.strategy).toBe("POPULAR");
    const target = first.items[0];

    expect(await r.dismiss({ lutId: target.id, impressionId: first.impressionId }, c.token)).toBe(true);
    const after = await r.forYou({}, c.token);
    expect(after.strategy, "chỉ có DISMISS → vẫn POPULAR").toBe("POPULAR");
    expect(after.items.map((i) => i.id)).not.toContain(target.id);

    expect(await r.dismiss({ lutId: target.id, impressionId: first.impressionId }, c.token)).toBe(false);
    const p = await r.profile({}, c.token);
    const dismisses = p.signals.filter((s) => s.type === "DISMISS");
    expect(dismisses).toHaveLength(1);
    expect(dismisses[0].lutId).toBe(target.id);
    expect(dismisses[0].weight).toBeCloseTo(-4.0, 3);

    const hidden = await adminLutId(api, "hoang-hon-cu");
    const draft = await adminLutId(api, "thu-nghiem-nhap");
    for (const data of [{ lutId: 999999 }, { lutId: hidden }, { lutId: draft }, {}]) {
      await fail(await r.dismissRes(data, c.token), 404, NOT_FOUND, "DATA_NOT_FOUND");
    }
    expect((await r.dismissRes({ lutId: target.id })).status()).toBe(401);
  });

  test("TC-21 ẩn LUT ở quản trị → biến khỏi for-you và related; xuất bản lại thì quay lại (API-10)", async ({
    request,
    api
  }) => {
    const r = rec(request);
    const anonId = randomUUID();
    await viewCold(request, anonId);
    const slugsOf = (x: { items: LutItem[] }) => x.items.map((i) => i.slug);
    expect(slugsOf(await r.forYou({ anonId, limit: 24 })), "tiền điều kiện").toContain("mua-pho");

    const id = await adminLutId(api, "mua-pho");
    await ok(await api.post(`lut/hide/${id}`));
    try {
      await expect
        .poll(async () => slugsOf(await r.forYou({ anonId, limit: 24 })), { timeout: 10_000 })
        .not.toContain("mua-pho");
      expect(slugsOf(await r.related({ slug: "da-lat-suong", limit: 48 }))).not.toContain("mua-pho");
      expect(slugsOf(await r.related({ slug: "da-lat-suong", limit: 48, anonId }))).not.toContain("mua-pho");
    } finally {
      await ok(await api.post(`lut/publish/${id}`));
    }
    await expect
      .poll(async () => slugsOf(await r.forYou({ anonId, limit: 24 })), { timeout: 10_000 })
      .toContain("mua-pho");
  });

  test("TC-22 khách Pro không bị giới hạn LUT Premium", async ({ request }) => {
    const r = rec(request);
    const a = await newCustomer(request, "Khách Miễn Phí Gợi Ý");
    const b = await newCustomer(request, "Khách Pro Gợi Ý");
    const order = await request.post(url("order/create"), {
      data: { planCode: "pro", cycle: "MONTH" },
      headers: bearer(b.token)
    });
    test.skip(order.status() === 502, "order/create 502 PAYMENT_GATEWAY_ERROR: không kết nối được payOS");
    const o = await ok<{ code: string }>(order);
    await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(b.token) }));

    const ra = await r.forYou({ limit: 24 }, a.token);
    const rb = await r.forYou({ limit: 24 }, b.token);
    expect(ra.strategy).toBe("POPULAR");
    expect(rb.strategy).toBe("POPULAR");
    const pa = premiumCount(ra.items);
    const pb = premiumCount(rb.items);
    expect(pa).toBeLessThanOrEqual(8);
    expect(pb).toBeGreaterThanOrEqual(pa);
    if (pb > 8) expect(pa).toBe(8);
  });

  test("TC-23 related cá nhân hoá: 0.8 · sim + 0.2 · score, không hồ sơ thì giữ nguyên; lỗi 404 / 400", async ({
    request
  }) => {
    const r = rec(request);
    const x = randomUUID();
    const y = randomUUID();
    await viewCold(request, x);

    const base = await r.related({ slug: "kodak-400", limit: 48 });
    const withY = await r.related({ slug: "kodak-400", limit: 48, anonId: y });
    const withX = await r.related({ slug: "kodak-400", limit: 48, anonId: x });

    const shape = (p: Paged) => p.items.map((i) => [i.slug, i.similarity]);
    expect(shape(withY)).toEqual(shape(base));
    expect(withY.total).toBe(base.total);
    for (const i of [...base.items, ...withY.items]) expect(i.score, i.slug).toBeUndefined();

    expect(withX.total).toBe(base.total);
    expect(withX.total).toBe(35);
    const baseSim = new Map(base.items.map((i) => [i.slug, i.similarity]));
    for (let k = 0; k < withX.items.length; k++) {
      const i = withX.items[k];
      expect(typeof i.score, `${i.slug} score`).toBe("number");
      expect(i.similarity, `${i.slug} similarity giữ nguyên`).toBe(baseSim.get(i.slug));
      if (k > 0) expect(i.score!, `score không tăng tại ${k}`).toBeLessThanOrEqual(withX.items[k - 1].score!);
    }

    const fy = await r.forYou({ anonId: x });
    expect(fy.strategy).toBe("PROFILE");
    const fyScore = new Map(fy.items.map((i) => [i.slug, i.score!]));
    let overlap = 0;
    for (const i of withX.items) {
      if (!fyScore.has(i.slug)) continue;
      const expected = 0.8 * i.similarity! + 0.2 * fyScore.get(i.slug)!;
      expect(Math.abs(i.score! - expected), `${i.slug}: ${i.score} vs ${expected}`).toBeLessThanOrEqual(0.0002);
      overlap++;
    }
    expect(overlap).toBeGreaterThanOrEqual(1);

    const rankSum = (p: Paged) =>
      COLD_SLUGS.reduce((s, slug) => {
        const k = p.items.findIndex((i) => i.slug === slug);
        return s + (k < 0 ? p.items.length : k);
      }, 0);
    expect(rankSum(withX), "LUT lạnh được đẩy lên").toBeLessThan(rankSum(base));

    const page2 = await r.related({ slug: "kodak-400", page: 2, limit: 4, anonId: x });
    expect(page2.items.map((i) => i.slug)).toEqual(withX.items.slice(4, 8).map((i) => i.slug));

    await fail(await r.relatedRes({ slug: "khong-co" }), 404, NOT_FOUND, "DATA_NOT_FOUND");
    expect((await r.relatedRes({})).status()).toBe(400);
  });

  test("TC-24 VIEW có impressionId không bị chống ghi lặp 30 phút", async ({ request }) => {
    const r = rec(request);
    const anonId = randomUUID();
    const noir = await lutId(request, "noir");
    expect(await r.event({ anonId, type: "VIEW", lutId: noir })).toBe(true);
    expect(await r.event({ anonId, type: "VIEW", lutId: noir })).toBe(false);
    // Lấy impressionId bằng anonId khác: for-you của chính anonId sẽ cache hồ sơ (PROFILE) và che VIEW sau đó.
    const { impressionId } = await r.forYou({ anonId: randomUUID() });
    expect(impressionId).toBeGreaterThan(0);
    expect(await r.event({ anonId, type: "VIEW", lutId: noir, impressionId })).toBe(true);
    const p = await r.profile({ anonId });
    const view = p.signals.find((s) => s.type === "VIEW" && s.lutId === noir);
    expect(view?.count).toBe(2);
  });

  test("TC-25 có token thì bỏ qua anonId khi tính hồ sơ", async ({ request }) => {
    const r = rec(request);
    const z = randomUUID();
    await viewCold(request, z);
    const c = await newCustomer(request);
    const res = await r.forYou({ anonId: z }, c.token);
    expect(res.strategy, "hồ sơ tài khoản rỗng, không theo anonId").toBe("POPULAR");
    expect(res.items).toHaveLength(12);
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const shopHeader = (page: Page) => page.locator("header").first();
const accountButton = (page: Page, name: string) => page.getByRole("button", { name: `Tài khoản ${name}` });
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const toast = (page: Page, text: string) => toasts(page).filter({ hasText: text });
const prefDialog = (page: Page, name = PREFERENCE_TITLE) => page.getByRole("dialog", { name });
const styleGroup = (d: Locator) => d.getByRole("group", { name: "Phong cách màu" });
const box = (scope: Locator, name: string) => scope.getByRole("checkbox", { name, exact: true });
async function tick(scope: Locator, name: string) {
  await scope.getByText(name, { exact: true }).click();
}

const FOR_YOU = "Dành cho bạn";
const POPULAR = "Phổ biến tuần này";
const SUB = {
  PROFILE: "Dựa trên các LUT bạn đã tải và xem gần đây",
  PREFERENCE: "Dựa trên sở thích màu bạn đã chọn",
  POPULAR: "Được tải nhiều gần đây, đủ các phong cách màu"
};
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const LOADING = '[aria-label="Đang tải gợi ý"]';
/** Con `p` trực tiếp của một thẻ trong khối: [0] tiêu đề, [1] câu giải thích (không có khi POPULAR). */
const ps = (li: Locator) => li.locator("xpath=./p");
const itemByTitle = (page: Page, title: string) =>
  forYouItems(page).filter({ has: page.getByRole("link", { name: `Xem LUT ${title}`, exact: true }) });

const isForYou = (u: string) => u.includes("/api/recommend/public/for-you");
const waitForYou = (page: Page) => page.waitForResponse((r) => isForYou(r.url()) && r.request().method() === "POST");

function countRequests(page: Page, method: string, path: string) {
  const reqs: { req: Request; at: number }[] = [];
  page.on("request", (r) => {
    if (r.method() === method && r.url().includes(`/api/${path}`)) reqs.push({ req: r, at: Date.now() });
  });
  return reqs;
}

function captureViews(page: Page) {
  const list: { lutId?: number; impressionId?: number | null }[] = [];
  page.on("request", (r) => {
    if (r.method() !== "POST" || !r.url().includes("/api/recommend/public/event")) return;
    const body = r.postDataJSON() as { type?: string; lutId?: number; impressionId?: number | null };
    if (body.type === "VIEW") list.push(body);
  });
  return list;
}

/** Mở trang chi tiết và chờ VIEW được ghi (`result: true`). */
async function openAndView(page: Page, slug: string) {
  const res = page.waitForResponse(
    (r) =>
      r.url().includes("/api/recommend/public/event") &&
      (r.request().postDataJSON() as { type?: string })?.type === "VIEW"
  );
  await page.goto(`/luts/${slug}`);
  expect((await (await res).json()).result, `VIEW ${slug}`).toBe(true);
}

async function registerFromHeader(page: Page, name: string) {
  await shopHeader(page).getByRole("button", { name: "Đăng ký", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" });
  await expect(d).toBeVisible();
  await d.getByLabel("Họ tên").fill(name);
  await d.getByLabel("Email").fill(newEmail());
  await d.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await d.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
  await d.getByRole("button", { name: "Tạo tài khoản" }).click();
}

async function openAccountItem(page: Page, name: string, item: string) {
  await accountButton(page, name).click();
  await page.getByRole("menu").getByRole("menuitem", { name: item }).click();
}

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện — khối gợi ý", () => {
  test("TC-26 \"Phổ biến tuần này\" → xem 3 LUT lạnh → \"Dành cho bạn\" (UI-01)", async ({ page }) => {
    await openShop(page, "/luts");
    const pop = region(page, POPULAR);
    await expect(pop).toBeVisible();
    await expect(pop.getByText(SUB.POPULAR, { exact: true })).toBeVisible();
    await expect(forYouItems(page)).toHaveCount(12);
    for (const li of await forYouItems(page).all()) await expect(ps(li)).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Không quan tâm / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sửa sở thích màu" })).toHaveCount(0);
    await docShot(page, "01-pho-bien-tuan-nay");

    for (const slug of VIEWED) await openAndView(page, slug);

    const loaded = waitForYou(page);
    await page.goto("/luts");
    await loaded;
    const mine = region(page, FOR_YOU);
    await expect(mine).toBeVisible();
    await expect(mine.getByText(SUB.PROFILE, { exact: true })).toBeVisible();
    await expect(forYouItems(page)).toHaveCount(12);
    for (const li of await forYouItems(page).all()) {
      await expect(ps(li)).toHaveCount(2);
      expect((await ps(li).nth(1).textContent())?.trim()).toBeTruthy();
    }
    const firstTitle = (await ps(forYouItems(page).first()).first().textContent())?.trim() ?? "";
    expect(COLD_TITLES).toContain(firstTitle);
    await docShot(page, "02-danh-cho-ban");
  });

  test("TC-27 đăng ký, chọn phong cách → khối \"Dành cho bạn\" theo sở thích (UI-02)", async ({ page }) => {
    await openShop(page, "/luts");
    await expect(region(page, POPULAR)).toBeVisible();
    await registerFromHeader(page, "Khách Gu Gợi Ý");
    const d = prefDialog(page);
    await expect(d).toBeVisible();
    for (const name of ["Phim nhựa", "Ấm áp", "Lạnh"]) await tick(styleGroup(d), name);
    await d.getByRole("button", { name: "Xem gợi ý cho tôi" }).click();
    await expect(d).toBeHidden();

    const mine = region(page, FOR_YOU);
    await expect(mine).toBeVisible();
    await expect(mine.getByText(SUB.PREFERENCE, { exact: true })).toBeVisible();
    const wanted = ["Phim nhựa", "Ấm áp", "Lạnh"].map((s) => `Vì bạn thích phong cách ${s}`);
    await expect
      .poll(async () => {
        const reasons = await Promise.all(
          (await forYouItems(page).all()).map(async (li) => (await ps(li).nth(1).textContent())?.trim() ?? "")
        );
        return reasons.some((t) => wanted.includes(t));
      })
      .toBe(true);
    await expect(mine.getByRole("button", { name: "Sửa sở thích màu" })).toBeVisible();
    await docShot(page, "03-dang-ky-chon-phong-cach");
  });

  test("TC-28 \"Sửa sở thích màu\" từ khối → lưu → khối tải lại (UI-03)", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Sửa Gu");
    await rec(request).savePref(["phim-nhua"], c.token);
    await openShop(page, "/luts", { tokens: c });
    const mine = region(page, FOR_YOU);
    await expect(mine).toBeVisible();
    await expect(mine.getByText("Vì bạn thích phong cách Phim nhựa", { exact: true }).first()).toBeAttached();

    await mine.getByRole("button", { name: "Sửa sở thích màu" }).click();
    const e = prefDialog(page, "Sở thích màu");
    await expect(e).toBeVisible();
    await expect(box(styleGroup(e), "Phim nhựa")).toBeChecked();
    await tick(styleGroup(e), "Phim nhựa");
    await tick(styleGroup(e), "Đen trắng");
    await docShot(page, "04-sua-so-thich-tu-khoi");
    await e.getByRole("button", { name: "Lưu sở thích" }).click();
    await expect(toast(page, "Đã lưu sở thích màu")).toBeVisible();
    await expect(e).toBeHidden();

    await expect(mine.getByText("Vì bạn thích phong cách Đen trắng", { exact: true }).first()).toBeAttached();
    await expect(mine.getByText("Vì bạn thích phong cách Phim nhựa", { exact: true })).toHaveCount(0);
  });

  test("TC-29 \"Không quan tâm\" + \"Hoàn tác\": chờ 5 giây mới gửi dismiss (UI-04)", async ({ page, request }) => {
    test.setTimeout(60_000);
    const c = await newCustomer(request, "Khách Không Quan Tâm");
    await rec(request).savePref(["am-ap"], c.token);
    const dismisses = countRequests(page, "POST", "recommend/dismiss");
    const loaded = waitForYou(page);
    await openShop(page, "/luts", { tokens: c });
    const fy = (await (await loaded).json()).result as ForYou;
    await expect(region(page, FOR_YOU)).toBeVisible();
    await expect(forYouItems(page)).toHaveCount(12);

    const t1 = fy.items[0].title;
    const li1 = itemByTitle(page, t1);
    await li1.hover();
    await li1.getByRole("button", { name: `Không quan tâm ${t1}` }).click();
    await expect(li1.getByText("Đã ẩn khỏi gợi ý", { exact: true })).toBeVisible();
    await docShot(page, "05-da-an-hoan-tac");
    await li1.getByRole("button", { name: "Hoàn tác" }).click();
    await expect(li1.getByText("Đã ẩn khỏi gợi ý", { exact: true })).toHaveCount(0);
    await expect(li1.getByRole("link", { name: `Xem LUT ${t1}`, exact: true })).toBeVisible();
    await page.waitForTimeout(6000);
    expect(dismisses, "Hoàn tác thì không gửi dismiss").toHaveLength(0);

    const lut2 = fy.items[1];
    const li2 = itemByTitle(page, lut2.title);
    await li2.hover();
    const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/api/recommend/dismiss"));
    const done = page.waitForResponse((r) => r.url().includes("/api/recommend/dismiss"));
    // Lấy thời điểm bấm thật trong trang (slowMo của chế độ --headed làm Date.now() sau click() bị trễ)
    await page.evaluate(() => {
      document.addEventListener("click", () => ((window as unknown as { __clickAt: number }).__clickAt = Date.now()), {
        capture: true,
        once: true
      });
    });
    await li2.getByRole("button", { name: `Không quan tâm ${lut2.title}` }).click();
    await expect(li2.getByText("Đã ẩn khỏi gợi ý", { exact: true })).toBeVisible();
    const req = await sent;
    const sentAt = Date.now();
    const clickedAt = await page.evaluate(() => (window as unknown as { __clickAt: number }).__clickAt);
    expect(sentAt - clickedAt, "gửi sau ≥ 4,9 giây").toBeGreaterThanOrEqual(4900);
    expect(req.postDataJSON()).toEqual({ lutId: lut2.id, impressionId: fy.impressionId });
    expect((await (await done).json()).result).toBe(true);
    await expect(forYouItems(page)).toHaveCount(11);
    await expect(itemByTitle(page, lut2.title)).toHaveCount(0);
    expect(dismisses).toHaveLength(1);

    const reloaded = waitForYou(page);
    await page.reload();
    const again = (await (await reloaded).json()).result as ForYou;
    expect(again.items.map((i) => i.id)).not.toContain(lut2.id);
    await expect(region(page, FOR_YOU)).toBeVisible();
    await expect(itemByTitle(page, lut2.title)).toHaveCount(0);
  });

  test("TC-30 bấm thẻ trong khối → VIEW kèm impressionId; bấm thẻ ở lưới thì không", async ({ page }) => {
    const views = captureViews(page);
    const loaded = waitForYou(page);
    await openShop(page, "/luts");
    const fy = (await (await loaded).json()).result as ForYou;
    await expect(forYouItems(page)).toHaveCount(12);

    const lut = fy.items[1];
    await forYouItems(page).nth(1).getByRole("link", { name: `Xem LUT ${lut.title}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/luts/${lut.slug}`));
    await expect.poll(() => views.length).toBe(1);
    expect(views[0]).toMatchObject({ lutId: lut.id, impressionId: fy.impressionId });

    await page.goBack();
    await expect(page.locator(GRID)).toBeVisible();
    const gridCards = cards(page);
    let pick = gridCards.first();
    let title = (await pick.getByRole("heading").first().textContent())?.trim() ?? "";
    if (title === lut.title) {
      pick = gridCards.nth(1);
      title = (await pick.getByRole("heading").first().textContent())?.trim() ?? "";
    }
    await pick.getByRole("link", { name: `Xem LUT ${title}`, exact: true }).click();
    await expect.poll(() => views.length).toBe(2);
    expect(views[1].impressionId ?? null, "VIEW từ lưới không có impressionId").toBeNull();
  });

  test("TC-31 không hiện khối khi có từ khoá, khi API lỗi; có skeleton khi đang tải", async ({ page }) => {
    // (a) có từ khoá
    await openShop(page, "/luts?q=noir");
    await expect(region(page, POPULAR)).toHaveCount(0);
    await expect(region(page, FOR_YOU)).toHaveCount(0);
    await expect(page.locator(FOR_YOU_LIST)).toHaveCount(0);

    // (b) API lỗi 500
    await page.route("**/api/recommend/public/for-you", (route) =>
      route.fulfill({ status: 500, json: { code: 500, message: "Lỗi máy chủ" } })
    );
    await page.goto("/luts");
    await expect(page.locator(GRID)).toBeVisible();
    await expect(page.locator(LOADING)).toHaveCount(0, { timeout: 10_000 });
    await expect(region(page, POPULAR)).toHaveCount(0);
    await expect(region(page, FOR_YOU)).toHaveCount(0);
    expect(await cards(page).count()).toBeGreaterThan(0);
    await expect(toasts(page)).toHaveCount(0);
    await page.unroute("**/api/recommend/public/for-you");

    // (c) chậm 1,5 giây
    await page.route("**/api/recommend/public/for-you", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto("/luts");
    await expect(page.locator(LOADING)).toBeVisible();
    await expect(page.locator(LOADING)).toHaveAttribute("aria-busy", "true");
    // Bước (a) đã ghi SEARCH "noir" cho anonId này nên khối có thể là "Phổ biến tuần này" hoặc "Dành cho bạn"
    // (tuỳ sự kiện đã ghi kịp chưa); ở đây chỉ kiểm skeleton được thay bằng hàng thẻ
    await expect(page.locator(FOR_YOU_LIST)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(LOADING)).toHaveCount(0);
  });

  test("TC-32 nút \"Tải\" trên thẻ trong khối mở hộp thoại đăng ký như lưới", async ({ page }) => {
    await openShop(page, "/luts");
    const li = forYouItems(page).first();
    await expect(li).toBeVisible();
    const title = (await ps(li).first().textContent())?.trim() ?? "";
    await li.hover();
    await li.getByRole("button", { name: `Tải ${title}`, exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" })).toBeVisible();
  });

  test("TC-33 \"Có thể bạn cũng thích\" gửi anonId", async ({ page }) => {
    const rel = page.waitForRequest((r) => r.method() === "GET" && r.url().includes("/api/lut/public/related"));
    await openShop(page, "/luts/noir", { ready: "h1" });
    const req = await rel;
    const anonId = await page.evaluate((k) => localStorage.getItem(k), ANON_KEY);
    expect(anonId).toBeTruthy();
    expect(new URL(req.url()).searchParams.get("anonId")).toBe(anonId);
  });

  test("TC-34 nút \"LUT trước\" / \"LUT tiếp theo\" cuộn hàng", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openShop(page, "/luts");
    await expect(forYouItems(page)).toHaveCount(12);
    const prev = page.getByRole("button", { name: "LUT trước", exact: true });
    const next = page.getByRole("button", { name: "LUT tiếp theo", exact: true });
    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();
    await next.click();
    await expect.poll(() => page.locator(FOR_YOU_LIST).evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect(prev).toBeEnabled();
  });

  test("TC-36 \"Xoá lịch sử gợi ý\" làm khối về \"Phổ biến tuần này\"", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Xoá Gợi Ý");
    await viewCold(request, randomUUID(), c.token);
    await openShop(page, "/luts", { tokens: c });
    await expect(region(page, FOR_YOU)).toBeVisible();

    await openAccountItem(page, c.name, "Xoá lịch sử gợi ý");
    const a = page.getByRole("alertdialog", { name: "Xoá lịch sử gợi ý?" });
    await expect(a).toBeVisible();
    await expect(a).toContainText(
      "DownBeat sẽ quên các LUT bạn đã xem, xem trước, đã ẩn khỏi gợi ý, từ khoá đã tìm và phong cách đã lọc. Lượt tải, bộ sưu tập và sở thích màu vẫn được giữ."
    );
    await docShot(page, "08-xoa-lich-su");
    await a.getByRole("button", { name: "Xoá lịch sử" }).click();
    await expect(toast(page, "Đã xoá lịch sử gợi ý")).toBeVisible();
    await expect(region(page, POPULAR)).toBeVisible();
    await expect(region(page, FOR_YOU)).toHaveCount(0);
  });
});

test.describe("giao diện — điện thoại", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("TC-35 điện thoại: vuốt ngang, không nút cuộn, \"Không quan tâm\" luôn hiện", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Điện Thoại Gợi Ý");
    await openShop(page, "/luts", { tokens: c });
    await expect(forYouItems(page)).toHaveCount(12);
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const list = page.locator(FOR_YOU_LIST);
    expect(await list.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const li = forYouItems(page).first();
    expect((await li.boundingBox())!.width).toBeLessThan(390);
    await expect(page.getByRole("button", { name: "LUT trước", exact: true })).toBeHidden();
    await expect(page.getByRole("button", { name: "LUT tiếp theo", exact: true })).toBeHidden();

    const title = (await ps(li).first().textContent())?.trim() ?? "";
    const btn = li.getByRole("button", { name: `Không quan tâm ${title}`, exact: true });
    await expect(btn).toBeVisible();
    // Không phụ thuộc hover: độ mờ hiệu dụng (tích opacity của nút và các tổ tiên trong thẻ) > 0
    const opacity = await btn.evaluate((el) => {
      let o = 1;
      for (let n: HTMLElement | null = el as HTMLElement; n && n.tagName !== "LI"; n = n.parentElement) {
        o *= Number(getComputedStyle(n).opacity);
      }
      return o;
    });
    expect(opacity).toBeGreaterThan(0.5);
    await docShot(page, "07-dien-thoai");
  });
});
