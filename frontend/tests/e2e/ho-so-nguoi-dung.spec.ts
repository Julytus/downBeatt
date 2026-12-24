import { randomUUID } from "node:crypto";
import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { API_URL, AUTH_KEY, docShot, expect, test } from "./support/fixtures";
import { cardByTitle, newEmail, openShop, PREFERENCE_TITLE } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/ho-so-nguoi-dung.md (TC-16 → TC-43; TC-01 → TC-15 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/ho-so-nguoi-dung.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/ho-so-nguoi-dung.spec.ts --headed --workers=1
 *
 * Mỗi test dùng anonId mới (UUID) và tự đăng ký khách mới, nên luật chống ghi lặp 30 phút và cache hồ sơ
 * 5 phút không chặn giữa các lần chạy. Hồ sơ đọc qua `recommend/public/profile` (cùng cache với for-you):
 * test nào cần thấy sự kiện vừa gửi thì đọc hồ sơ lần đầu SAU khi gửi, hoặc sau một thao tác có xoá cache
 * (lưu sở thích, tải, bộ sưu tập, merge-anon, clear-history).
 *
 * `signals` của hồ sơ chỉ gồm các cặp ĐÃ DÙNG (plan §5.4): SEARCH không khớp thẻ / từ nào bị bỏ. Vì vậy TC-21
 * kiểm việc chuẩn hoá / cắt 100 ký tự bằng luật chống ghi lặp (gửi lại chuỗi đã chuẩn hoá → `false`).
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ANON_KEY = "downbeat.anonId";

const MSG = { invalid: "Lựa chọn không hợp lệ" };

/** 16 danh mục đang hiện, theo sort_order (seed kho LUT). */
const ALL_CATEGORIES = [
  "dien-anh", "co-dien", "phim-nhua", "den-trang", "am-ap", "lanh", "teal-orange", "ruc-ro",
  "du-lich", "dam-cuoi", "chan-dung", "ban-dem", "premiere-pro", "davinci-resolve", "final-cut-pro", "capcut"
];

type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };
type EventType = "VIEW" | "PREVIEW" | "SEARCH" | "FILTER_STYLE";
interface EventBody {
  anonId?: string;
  type?: string;
  lutId?: number;
  value?: string | null;
  impressionId?: number | null;
}
interface Signal {
  type: string;
  lutId?: number;
  slug?: string;
  value?: string;
  count: number;
  days: number;
  weight: number;
}
interface Term {
  key: string;
  weight: number;
}
interface Profile {
  strategy: "PROFILE" | "PREFERENCE" | "POPULAR";
  alpha: number;
  positiveLutCount: number;
  preference: string[];
  topStyles: Term[];
  topCategories: Term[];
  topTags: Term[];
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

async function newCustomer(request: APIRequestContext, name = "Khách Hồ Sơ"): Promise<Customer> {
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

/** Id LUT không xuất bản (DRAFT / HIDDEN) qua API quản trị. */
async function adminLutId(api: APIRequestContext, slug: string) {
  const r = await ok<{ items: { id: number; slug: string }[] }>(
    await api.get("lut/list", { params: { keyword: slug, limit: 100 } })
  );
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug}`).toBeTruthy();
  return item!.id;
}

/** Các API của lát này; `token` null = không gửi header Authorization. */
function rec(request: APIRequestContext) {
  const h = (token?: string | null) => (token ? bearer(token) : {});
  return {
    eventRes: (data: EventBody, token?: string | null, headers?: Record<string, string>) =>
      request.post(url("recommend/public/event"), { data, headers: headers ?? h(token) }),
    event: async (data: EventBody, token?: string | null) =>
      ok<boolean>(await request.post(url("recommend/public/event"), { data, headers: h(token) })),
    profileRes: (data: { anonId?: string }, token?: string | null) =>
      request.post(url("recommend/public/profile"), { data, headers: h(token) }),
    profile: async (data: { anonId?: string }, token?: string | null) =>
      ok<Profile>(await request.post(url("recommend/public/profile"), { data, headers: h(token) })),
    mergeRes: (data: { anonId?: string }, token?: string | null) =>
      request.post(url("recommend/merge-anon"), { data, headers: h(token) }),
    merge: async (data: { anonId?: string }, token: string) =>
      ok<number>(await request.post(url("recommend/merge-anon"), { data, headers: h(token) })),
    clearRes: (data: { anonId?: string }, token?: string | null) =>
      request.post(url("recommend/clear-history"), { data, headers: h(token) }),
    clear: async (data: { anonId?: string }, token: string) =>
      ok<number>(await request.post(url("recommend/clear-history"), { data, headers: h(token) })),
    getPrefRes: (token?: string | null) => request.get(url("account/preference"), { headers: h(token) }),
    getPref: async (token: string) =>
      (await ok<{ categorySlugs: string[] }>(await request.get(url("account/preference"), { headers: h(token) })))
        .categorySlugs,
    savePrefRes: (data: unknown, token?: string | null) =>
      request.post(url("account/preference"), { data, headers: h(token) }),
    savePref: async (categorySlugs: string[], token: string) =>
      (
        await ok<{ categorySlugs: string[] }>(
          await request.post(url("account/preference"), { data: { categorySlugs }, headers: h(token) })
        )
      ).categorySlugs
  };
}

const signalsOf = (p: Profile, type: string) => p.signals.filter((s) => s.type === type);
const lutSignal = (p: Profile, type: string, id: number) => p.signals.find((s) => s.type === type && s.lutId === id);
const valueSignal = (p: Profile, type: string, value: string) =>
  p.signals.find((s) => s.type === type && s.value === value);

function expectEmptyProfile(p: Profile) {
  expect(p.strategy).toBe("POPULAR");
  expect(p.positiveLutCount).toBe(0);
  expect(p.signals).toEqual([]);
  expect(p.topStyles).toEqual([]);
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-16 không token: 3 API cá nhân trả 401, event / profile vẫn 200", async ({ request }) => {
    const r = rec(request);
    const noir = await lutId(request, "noir");
    expect((await r.getPrefRes()).status()).toBe(401);
    expect((await r.savePrefRes({ categorySlugs: ["lanh"] })).status()).toBe(401);
    expect((await r.mergeRes({ anonId: randomUUID() })).status()).toBe(401);
    expect((await r.clearRes({ anonId: randomUUID() })).status()).toBe(401);

    const anonId = randomUUID();
    expect(await r.event({ anonId, type: "VIEW", lutId: noir })).toBe(true);
    const p = await r.profile({ anonId });
    expect(p.strategy).toBeTruthy();
    expect(Array.isArray(p.signals)).toBe(true);
  });

  test("TC-17 lưu và đọc sở thích: bỏ trùng, sắp theo sort_order, [] xoá hết", async ({ request }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    expect(await r.getPref(c.token)).toEqual([]);
    const saved = await r.savePref(["capcut", "am-ap", "phim-nhua", "dam-cuoi", "am-ap"], c.token);
    expect(saved).toEqual(["phim-nhua", "am-ap", "dam-cuoi", "capcut"]);
    expect(await r.getPref(c.token)).toEqual(["phim-nhua", "am-ap", "dam-cuoi", "capcut"]);
    expect(await r.savePref([], c.token)).toEqual([]);
    expect(await r.getPref(c.token)).toEqual([]);
  });

  test("TC-18 PREFERENCE_INVALID: slug lạ, quá 12 mục, thiếu categorySlugs — không xoá lựa chọn cũ", async ({
    request
  }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    expect(await r.savePref(["lanh"], c.token)).toEqual(["lanh"]);

    await fail(
      await r.savePrefRes({ categorySlugs: ["phim-nhua", "khong-ton-tai"] }, c.token),
      400,
      MSG.invalid,
      "PREFERENCE_INVALID"
    );
    await fail(
      await r.savePrefRes({ categorySlugs: ALL_CATEGORIES.slice(0, 13) }, c.token),
      400,
      MSG.invalid,
      "PREFERENCE_INVALID"
    );
    await fail(await r.savePrefRes({}, c.token), 400, MSG.invalid, "PREFERENCE_INVALID");
    expect(await r.getPref(c.token)).toEqual(["lanh"]);

    const twelve = ALL_CATEGORIES.slice(0, 12);
    expect(await r.savePref(twelve, c.token)).toHaveLength(12);
    expect(await r.getPref(c.token)).toEqual(twelve);
  });

  test("TC-19 chống ghi lặp 30 phút (API-07)", async ({ request }) => {
    const r = rec(request);
    const xanh = await lutId(request, "xanh-dem");
    const anonId = randomUUID();
    const results: boolean[] = [];
    for (let i = 0; i < 5; i++) results.push(await r.event({ anonId, type: "VIEW", lutId: xanh }));
    expect(results).toEqual([true, false, false, false, false]);
    expect(await r.event({ anonId, type: "PREVIEW", lutId: xanh })).toBe(true);

    const p = await r.profile({ anonId });
    expect(signalsOf(p, "VIEW")).toHaveLength(1);
    const view = lutSignal(p, "VIEW", xanh)!;
    expect(view).toBeTruthy();
    expect(view.slug).toBe("xanh-dem");
    expect(view.count).toBe(1);
    expect(view.weight).toBeCloseTo(1.0, 3);
    const preview = lutSignal(p, "PREVIEW", xanh)!;
    expect(preview).toBeTruthy();
    expect(preview.weight).toBeCloseTo(2.0, 3);
    expect(p.signals[0].type).toBe("PREVIEW"); // sắp |weight| giảm dần
  });

  test("TC-20 sự kiện không hợp lệ vẫn 200, result false, không ghi", async ({ request, api }) => {
    const r = rec(request);
    const noir = await lutId(request, "noir");
    const hidden = await adminLutId(api, "hoang-hon-cu");
    const draft = await adminLutId(api, "thu-nghiem-nhap");
    const anonId = randomUUID();
    const bodies: EventBody[] = [
      { anonId, type: "DISMISS", lutId: noir },
      { anonId, type: "BUY", lutId: noir },
      { anonId, type: "view", lutId: noir },
      { anonId, type: "VIEW" },
      { anonId, type: "VIEW", lutId: 999999 },
      { anonId, type: "VIEW", lutId: hidden },
      { anonId, type: "VIEW", lutId: draft },
      { type: "VIEW", lutId: noir },
      { anonId: "abc", type: "VIEW", lutId: noir },
      { anonId, type: "FILTER_STYLE", value: "premiere-pro" },
      { anonId, type: "FILTER_STYLE", value: "khong-co" },
      { anonId, type: "SEARCH", value: "   " }
    ];
    for (const b of bodies) {
      const res = await r.eventRes(b);
      expect(res.status(), JSON.stringify(b)).toBe(200);
      expect((await res.json()).result, JSON.stringify(b)).toBe(false);
    }
    expectEmptyProfile(await r.profile({ anonId }));
  });

  test("TC-21 chuẩn hoá từ khoá (NFC, chữ thường, gộp khoảng trắng, phân biệt dấu, cắt 100 ký tự)", async ({
    request
  }) => {
    const r = rec(request);
    const anonId = randomUUID();
    const search = (value: string) => r.event({ anonId, type: "SEARCH", value });
    expect(await search("  Hoàng   HÔN  ")).toBe(true);
    expect(await search("hoàng hôn")).toBe(false); // đã lưu "hoàng hôn" → trùng
    expect(await search("hoang hon")).toBe(true); // collation phân biệt dấu
    expect(await search("a".repeat(150))).toBe(true);
    expect(await search("a".repeat(100))).toBe(false); // đã lưu đúng 100 ký tự → trùng
    expect(await search("a".repeat(99))).toBe(true);
    expect(await r.event({ anonId, type: "FILTER_STYLE", value: "lanh" })).toBe(true);
    expect(await r.event({ anonId, type: "FILTER_STYLE", value: " LANH " })).toBe(false);

    const p = await r.profile({ anonId });
    const s = valueSignal(p, "SEARCH", "hoàng hôn")!;
    expect(s, JSON.stringify(p.signals)).toBeTruthy();
    expect(s.count).toBe(1);
    expect(s.weight).toBeCloseTo(0.5, 3);
    expect(valueSignal(p, "FILTER_STYLE", "lanh")?.weight).toBeCloseTo(0.5, 3);
    for (const sig of p.signals) {
      expect(sig.lutId, "SEARCH / FILTER_STYLE không có lutId").toBeUndefined();
      expect((sig.value ?? "").length).toBeLessThanOrEqual(100);
    }
    expect(p.positiveLutCount).toBe(0);
    expect(p.strategy).toBe("PROFILE");
    expect(p.alpha).toBe(0);
  });

  test("TC-22 khách vãng lai xem 3 LUT lạnh (API-02 phần hồ sơ)", async ({ request }) => {
    const r = rec(request);
    const X = randomUUID();
    const Y = randomUUID();
    const slugs = ["xanh-dem", "da-lat-suong", "bang-gia"];
    for (const slug of slugs) {
      expect(await r.event({ anonId: X, type: "VIEW", lutId: await lutId(request, slug) })).toBe(true);
    }
    const p = await r.profile({ anonId: X });
    expect(p.strategy).toBe("PROFILE");
    expect(p.alpha).toBe(0);
    expect(p.positiveLutCount).toBe(3);
    expect(p.preference).toEqual([]);
    expect(p.topStyles[0]).toEqual({ key: "lanh", weight: 1 });
    expect(p.topTags[0].key).toBe("lạnh");
    expect(p.topTags.length).toBeLessThanOrEqual(5);
    expect(p.topCategories.length).toBeLessThanOrEqual(3);
    const views = signalsOf(p, "VIEW");
    expect(views).toHaveLength(3);
    expect(views.map((v) => v.slug).sort()).toEqual([...slugs].sort());
    for (const sig of p.signals) {
      expect(sig).not.toHaveProperty("userId");
      expect(sig).not.toHaveProperty("anonId");
    }

    const empty = await r.profile({ anonId: Y });
    expectEmptyProfile(empty);
    expect(empty.alpha).toBe(0);
    expect(empty.preference).toEqual([]);
    expect(empty.topCategories).toEqual([]);
    expect(empty.topTags).toEqual([]);
    // không anonId, không token → hồ sơ rỗng
    expectEmptyProfile(await r.profile({}));
  });

  test("TC-23 chỉ khai báo → PREFERENCE; VIEW không xoá cache; lưu lại sở thích → PROFILE (API-03)", async ({
    request
  }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const kodak = await lutId(request, "kodak-400");
    await r.savePref(["phim-nhua", "am-ap"], c.token);

    const p1 = await r.profile({}, c.token);
    expect(p1.strategy).toBe("PREFERENCE");
    expect(p1.alpha).toBe(1);
    expect(p1.positiveLutCount).toBe(0);
    expect(p1.preference).toEqual(["phim-nhua", "am-ap"]);
    expect(p1.signals).toEqual([]);
    expect(p1.topStyles).toHaveLength(2);
    expect(p1.topStyles.map((t) => t.key).sort()).toEqual(["am-ap", "phim-nhua"]);
    for (const t of p1.topStyles) expect(t.weight).toBeCloseTo(0.5, 4);

    expect(await r.event({ anonId: randomUUID(), type: "VIEW", lutId: kodak }, c.token)).toBe(true);
    const p2 = await r.profile({}, c.token);
    expect(p2.strategy).toBe("PREFERENCE"); // VIEW không xoá cache (§3 A7)
    expect(p2.signals).toEqual([]);

    await r.savePref(["phim-nhua", "am-ap"], c.token);
    const p3 = await r.profile({}, c.token);
    expect(p3.strategy).toBe("PROFILE");
    expect(p3.alpha).toBeCloseTo(0.8333, 4);
    expect(p3.positiveLutCount).toBe(1);
    expect(lutSignal(p3, "VIEW", kodak)?.slug).toBe("kodak-400");
  });

  test("TC-24 sự kiện có token ghi vào tài khoản; token hỏng ở /public/ không 401", async ({ request }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const noir = await lutId(request, "noir");
    const X = randomUUID();
    const Y = randomUUID();

    expect(await r.event({ anonId: X, type: "VIEW", lutId: noir }, c.token)).toBe(true);
    expect((await r.profile({ anonId: X })).signals).toEqual([]);
    const mine = await r.profile({ anonId: X }, c.token);
    expect(lutSignal(mine, "VIEW", noir)).toBeTruthy();

    const res = await r.eventRes({ anonId: Y, type: "VIEW", lutId: noir }, null, { Authorization: "Bearer abc" });
    expect(res.status()).toBe(200);
    expect((await res.json()).result).toBe(true);
    const anon = await r.profile({ anonId: Y });
    expect(lutSignal(anon, "VIEW", noir)).toBeTruthy();
  });

  test("TC-25 gộp phiên ẩn danh vào tài khoản (API-08)", async ({ request }) => {
    const r = rec(request);
    const xanh = await lutId(request, "xanh-dem");
    const Z = randomUUID();
    expect(await r.event({ anonId: Z, type: "VIEW", lutId: xanh })).toBe(true);
    expect(await r.event({ anonId: Z, type: "PREVIEW", lutId: xanh })).toBe(true);
    expect(await r.event({ anonId: Z, type: "SEARCH", value: "neon" })).toBe(true);

    const c = await newCustomer(request);
    expect(await r.merge({ anonId: Z }, c.token)).toBe(3);
    const mine = await r.profile({}, c.token);
    expect(mine.strategy).toBe("PROFILE");
    expect(mine.signals).toHaveLength(3);
    expect(lutSignal(mine, "VIEW", xanh)).toBeTruthy();
    expect(lutSignal(mine, "PREVIEW", xanh)).toBeTruthy();
    expect(valueSignal(mine, "SEARCH", "neon")).toBeTruthy();

    expectEmptyProfile(await r.profile({ anonId: Z }));
    expect(await r.merge({ anonId: Z }, c.token)).toBe(0);
    expect(await r.merge({ anonId: "abc" }, c.token)).toBe(0);
    expect(await r.merge({}, c.token)).toBe(0);
  });

  test("TC-26 bộ sưu tập + tải vào hồ sơ; clear-history chỉ xoá hành vi nhẹ (API-09)", async ({ request }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const mua = await lutId(request, "mua-thu-ha-noi");
    const noir = await lutId(request, "noir");
    await r.savePref(["lanh"], c.token);

    expect(await r.event({ anonId: randomUUID(), type: "VIEW", lutId: mua }, c.token)).toBe(true);
    const coll = await ok<{ id: number }>(
      await request.post(url("collection/update"), { data: { name: "Ấm", lutId: noir }, headers: bearer(c.token) })
    );
    await ok(await request.post(url("lut/download"), { data: { lutId: mua }, headers: bearer(c.token) }));

    const p1 = await r.profile({}, c.token);
    expect(lutSignal(p1, "DOWNLOAD", mua)?.weight).toBeCloseTo(5.0, 3);
    expect(lutSignal(p1, "FAVORITE", noir)?.weight).toBeCloseTo(4.0, 3);
    expect(lutSignal(p1, "VIEW", mua)?.weight).toBeCloseTo(1.0, 3);
    expect(p1.signals[0].type).toBe("DOWNLOAD");

    expect(await r.clear({}, c.token)).toBeGreaterThanOrEqual(1);
    const p2 = await r.profile({}, c.token);
    expect(lutSignal(p2, "VIEW", mua)).toBeUndefined();
    expect(lutSignal(p2, "DOWNLOAD", mua)).toBeTruthy();
    expect(lutSignal(p2, "FAVORITE", noir)).toBeTruthy();
    expect(p2.strategy).toBe("PROFILE");
    expect(await r.getPref(c.token)).toEqual(["lanh"]);
    expect(await r.clear({}, c.token)).toBe(0);

    await ok(
      await request.post(url("collection/item/remove"), {
        data: { collectionId: coll.id, lutId: noir },
        headers: bearer(c.token)
      })
    );
    const p3 = await r.profile({}, c.token);
    expect(signalsOf(p3, "FAVORITE")).toEqual([]); // cache đã xoá ngay
    expect(lutSignal(p3, "DOWNLOAD", mua)).toBeTruthy();
  });

  test("TC-27 đơn PAID có sourceLutId thành tín hiệu PURCHASE", async ({ request }) => {
    const r = rec(request);
    const kodak = await lutId(request, "kodak-400");

    const buy = async (c: Customer, sourceLutId?: number) => {
      const res = await request.post(url("order/create"), {
        data: { planCode: "pro", cycle: "MONTH", ...(sourceLutId ? { sourceLutId } : {}) },
        headers: bearer(c.token)
      });
      test.skip(res.status() === 502, "order/create cần mạng tới payOS (502 PAYMENT_GATEWAY_ERROR)");
      const o = await ok<{ code: string }>(res);
      await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(c.token) }));
    };

    const c1 = await newCustomer(request, "Khách Mua Từ LUT");
    await buy(c1, kodak);
    const p1 = await r.profile({}, c1.token);
    expect(lutSignal(p1, "PURCHASE", kodak)?.weight).toBeCloseTo(6.0, 3);
    expect(p1.strategy).toBe("PROFILE");
    expect(p1.positiveLutCount).toBe(1);

    const c2 = await newCustomer(request, "Khách Mua Từ Bảng Giá");
    await buy(c2);
    const p2 = await r.profile({}, c2.token);
    expect(signalsOf(p2, "PURCHASE")).toEqual([]);
    expect(p2.strategy).toBe("POPULAR");
  });

  test("TC-28 clear-history kèm anonId xoá cả dòng ẩn danh chưa gộp", async ({ request }) => {
    const r = rec(request);
    const c = await newCustomer(request);
    const W = randomUUID();
    expect(await r.event({ anonId: W, type: "VIEW", lutId: await lutId(request, "noir") })).toBe(true);
    expect(await r.event({ anonId: randomUUID(), type: "VIEW", lutId: await lutId(request, "xanh-dem") }, c.token)).toBe(
      true
    );
    expect(await r.clear({ anonId: W }, c.token)).toBe(2);
    expect((await r.profile({ anonId: W })).signals).toEqual([]);
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const shopHeader = (page: Page) => page.locator("header").first();
const accountButton = (page: Page, name: string) => page.getByRole("button", { name: `Tài khoản ${name}` });
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const toast = (page: Page, text: string) => toasts(page).filter({ hasText: text });
const prefDialog = (page: Page, name = PREFERENCE_TITLE) => page.getByRole("dialog", { name });
const styleGroup = (d: Locator) => d.getByRole("group", { name: "Phong cách màu" });
const slider = (page: Page) => page.getByRole("slider", { name: "Vị trí so sánh trước / sau" });

const isEvent = (r: Request) => r.method() === "POST" && r.url().includes("/api/recommend/public/event");

/** Ghi lại mọi request gửi sự kiện (kèm thời điểm) từ lúc gọi. */
function captureEvents(page: Page) {
  const list: { body: EventBody; at: number }[] = [];
  page.on("request", (r) => {
    if (isEvent(r)) list.push({ body: r.postDataJSON() as EventBody, at: Date.now() });
  });
  const of = (type: EventType) => list.filter((e) => e.body.type === type);
  return { list, of };
}

/** Đếm request tới một đường dẫn API (theo method). */
function countRequests(page: Page, method: string, path: string) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === method && r.url().includes(`/api/${path}`)) reqs.push(r);
  });
  return reqs;
}

const readAnonId = (page: Page) => page.evaluate((k) => localStorage.getItem(k), ANON_KEY);
async function readToken(page: Page) {
  const raw = await page.evaluate((k) => localStorage.getItem(k) ?? sessionStorage.getItem(k), AUTH_KEY);
  return (JSON.parse(raw ?? "{}") as { state?: { accessToken?: string } }).state?.accessToken ?? "";
}

async function fillRegister(dialog: Locator, name: string) {
  await dialog.getByLabel("Họ tên").fill(name);
  await dialog.getByLabel("Email").fill(newEmail());
  await dialog.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
  await dialog.getByRole("button", { name: "Tạo tài khoản" }).click();
}

async function registerFromHeader(page: Page, name: string) {
  await shopHeader(page).getByRole("button", { name: "Đăng ký", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" });
  await expect(d).toBeVisible();
  await fillRegister(d, name);
}

async function loginFromHeader(page: Page, c: Customer) {
  await shopHeader(page).getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Đăng nhập" });
  await d.getByLabel("Email").fill(c.email);
  await d.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await d.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

/** Tích / bỏ tích một ô hoặc chip bằng cách bấm vào tên của nó (checkbox thật được ẩn). */
async function tick(scope: Locator, name: string) {
  await scope.getByText(name, { exact: true }).click();
}
const box = (scope: Locator, name: string) => scope.getByRole("checkbox", { name, exact: true });

async function openAccountItem(page: Page, name: string, item: string) {
  await accountButton(page, name).click();
  await page.getByRole("menu").getByRole("menuitem", { name: item }).click();
}

async function dragSlider(page: Page, from: number, to: number) {
  const b = (await slider(page).locator("..").boundingBox())!;
  await page.mouse.move(b.x + b.width * from, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to, b.y + b.height / 2, { steps: 4 });
  await page.mouse.up();
}

const STYLE_NAMES = ["Điện ảnh", "Cổ điển", "Phim nhựa", "Đen trắng", "Teal & Orange", "Ấm áp", "Lạnh", "Du lịch"];

// ───────────────────────── Giao diện: ghi sự kiện ─────────────────────────

test.describe("giao diện — ghi sự kiện", () => {
  test("TC-29 VIEW một lần khi mở trang, PREVIEW một lần dù kéo 2 lần, tải lại thì VIEW mới cùng anonId", async ({
    page,
    request
  }) => {
    const noir = await lutId(request, "noir");
    const ev = captureEvents(page);
    await openShop(page, "/luts/noir", { ready: "h1" });
    await expect.poll(() => ev.of("VIEW").length).toBe(1);
    const anonId = await readAnonId(page);
    expect(anonId).toMatch(UUID_RE);
    expect(ev.of("VIEW")[0].body).toMatchObject({ anonId, type: "VIEW", lutId: noir });

    await dragSlider(page, 0.5, 0.2);
    await dragSlider(page, 0.2, 0.8);
    await expect.poll(() => ev.of("PREVIEW").length).toBe(1);
    await page.waitForTimeout(800);
    expect(ev.of("PREVIEW")).toHaveLength(1);
    expect(ev.of("PREVIEW")[0].body).toMatchObject({ anonId, type: "PREVIEW", lutId: noir });
    expect(ev.of("VIEW")).toHaveLength(1);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Noir" })).toBeVisible();
    await expect.poll(() => ev.of("VIEW").length).toBe(2);
    expect(ev.of("VIEW")[1].body.anonId).toBe(anonId);
    expect(await readAnonId(page)).toBe(anonId);
  });

  test("TC-30 PREVIEW bằng video khi phát tới giây thứ 3", async ({ page, request }) => {
    const pastel = await lutId(request, "pastel-hong");
    const ev = captureEvents(page);
    await openShop(page, "/luts/pastel-hong", { ready: "h1" });
    const video = page.getByLabel("Pastel Hồng: video xem trước sau khi áp LUT");
    await expect(video).toBeVisible();
    const canPlay = await video.evaluate((v) => (v as HTMLVideoElement).canPlayType('video/mp4; codecs="avc1.42E01E"'));
    test.skip(canPlay === "", "Chromium của Playwright không phát được H.264 trên máy này");

    const req = await page.waitForRequest((r) => isEvent(r) && (r.postDataJSON() as EventBody).type === "PREVIEW", {
      timeout: 10_000
    });
    const t = await video.evaluate((v) => (v as HTMLVideoElement).currentTime);
    expect(t).toBeGreaterThanOrEqual(3);
    expect(req.postDataJSON()).toMatchObject({ type: "PREVIEW", lutId: pastel });
    await page.waitForTimeout(1500);
    expect(ev.of("PREVIEW")).toHaveLength(1);
  });

  test("TC-31 SEARCH chờ 1 giây, chỉ khi có kết quả, đổi nhanh chỉ gửi chuỗi cuối", async ({ page }) => {
    const ev = captureEvents(page);
    let listAt = 0;
    page.on("response", (r) => {
      if (!listAt && r.url().includes("/api/lut/public/list") && r.status() === 200) listAt = Date.now();
    });
    await openShop(page, `/luts?q=${encodeURIComponent("hoàng hôn")}`);
    await expect.poll(() => ev.of("SEARCH").length, { timeout: 5000 }).toBe(1);
    expect(ev.of("SEARCH")[0].body).toMatchObject({ type: "SEARCH", value: "hoàng hôn" });
    expect(ev.of("SEARCH")[0].body.anonId).toMatch(UUID_RE);
    expect(listAt).toBeGreaterThan(0);
    expect(ev.of("SEARCH")[0].at - listAt, "SEARCH phải chờ 1 giây sau khi có kết quả").toBeGreaterThanOrEqual(900);

    await openShop(page, "/luts?q=zzzkhongcoketqua", { ready: "#shop-main" });
    await page.waitForTimeout(2500);
    expect(ev.list.filter((e) => e.body.value === "zzzkhongcoketqua")).toEqual([]);

    await openShop(page, "/luts");
    const before = ev.of("SEARCH").length;
    // Một lệnh duy nhất (không bị slowMo chen giữa): gõ "đêm" + Enter rồi "lạnh" + Enter trong ~200 ms
    await page.getByLabel("Thêm từ khoá").pressSequentially("đêm\nlạnh\n", { delay: 20 });
    await page.waitForTimeout(2500);
    const after = ev.of("SEARCH").slice(before).map((e) => e.body.value);
    expect(after).toEqual(["đêm lạnh"]);
  });

  test("TC-32 FILTER_STYLE chỉ khi bật một phong cách", async ({ page }) => {
    const ev = captureEvents(page);
    await openShop(page, "/luts");
    const toggle = async (name: string) => {
      const item = page.getByRole("menuitemcheckbox", { name });
      if (!(await item.isVisible())) await page.getByRole("button", { name: /Phong cách/ }).click();
      await item.click();
    };
    await toggle("Lạnh");
    await toggle("Lạnh");
    await toggle("Ấm áp");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1200);
    expect(ev.of("FILTER_STYLE").map((e) => e.body.value)).toEqual(["lanh", "am-ap"]);
  });

  test("TC-33 gửi sự kiện lỗi 500 không ảnh hưởng trang, không toast", async ({ page }) => {
    let hits = 0;
    await page.route("**/api/recommend/public/event", (route) => {
      hits++;
      return route.fulfill({ status: 500, json: { code: 500, message: "Lỗi" } });
    });
    await openShop(page, "/luts/noir", { ready: "h1" });
    await expect(page.getByRole("heading", { level: 1, name: "Noir" })).toBeVisible();
    await dragSlider(page, 0.5, 0.2);
    await expect(page.getByRole("button", { name: "Tải miễn phí" })).toBeVisible();
    await openShop(page, `/luts?q=noir`);
    await expect(cardByTitle(page, "Noir")).toBeVisible();
    await page.waitForTimeout(1800);
    expect(hits).toBeGreaterThanOrEqual(2);
    await expect(toasts(page)).toHaveCount(0);
  });

  test("TC-34 localStorage bị chặn: trang vẫn chạy, VIEW vẫn có anonId hợp lệ", async ({ page, request }) => {
    const noir = await lutId(request, "noir");
    // Giả lập trình duyệt chặn storage như thật (Chrome "chặn cookie"): truy cập window.localStorage /
    // sessionStorage ném SecurityError. Không ghi đè Storage.prototype vì TanStack Router gọi
    // sessionStorage.getItem lúc nạp module mà không bọc try/catch (lỗi thư viện, ngoài phạm vi app).
    await page.addInitScript(() => {
      for (const key of ["localStorage", "sessionStorage"] as const) {
        Object.defineProperty(window, key, {
          configurable: true,
          get() {
            throw new DOMException("blocked", "SecurityError");
          }
        });
      }
    });
    const view = page.waitForRequest((r) => isEvent(r) && (r.postDataJSON() as EventBody).type === "VIEW");
    await page.goto("/luts/noir");
    await expect(page.getByRole("heading", { level: 1, name: "Noir" })).toBeVisible();
    const body = (await view).postDataJSON() as EventBody;
    expect(body.lutId).toBe(noir);
    expect(body.anonId).toMatch(UUID_RE);
  });
});

// ───────────────────────── Giao diện: sở thích màu ─────────────────────────

test.describe("giao diện — sở thích màu", () => {
  test("TC-35 đăng ký → bước 2 chọn phong cách → lưu, gộp phiên ẩn danh (UI-02)", async ({ page, request }) => {
    const viewDone = page.waitForResponse((r) => r.url().includes("/api/recommend/public/event"));
    await openShop(page, "/luts/xanh-dem", { ready: "h1" });
    await viewDone;
    const anonId = await readAnonId(page);

    const merge = page.waitForResponse((r) => r.url().includes("/api/recommend/merge-anon"));
    await registerFromHeader(page, "Khách Chọn Gu");
    const mergeRes = await merge;
    expect(mergeRes.request().postDataJSON()).toMatchObject({ anonId });
    expect((await mergeRes.json()).result).toBeGreaterThanOrEqual(1);

    const d = prefDialog(page);
    await expect(d).toBeVisible();
    await expect(d.getByText("Bước 2 / 2", { exact: true })).toBeVisible();
    await expect(d).toContainText("Chọn 1 đến 5 phong cách, chúng tôi gợi ý LUT hợp gu.");
    const styles = styleGroup(d);
    await expect(styles.getByRole("checkbox")).toHaveCount(8);
    for (const name of STYLE_NAMES) await expect(box(styles, name)).toBeVisible();
    const imgs = styles.locator("img");
    await expect(imgs).toHaveCount(8);
    await expect
      .poll(() => imgs.evaluateAll((els) => els.filter((e) => (e as HTMLImageElement).naturalWidth > 0).length), {
        timeout: 15_000
      })
      .toBe(8);
    await expect(d.getByRole("group", { name: /Bạn hay quay gì\?/ })).toContainText("Không bắt buộc");
    const primary = d.getByRole("button", { name: "Xem gợi ý cho tôi" });
    await expect(primary).toBeDisabled();
    await expect(d.getByRole("button", { name: "Bỏ qua", exact: true })).toBeEnabled();
    await docShot(page, "01-buoc-2-trong");

    for (const name of ["Phim nhựa", "Ấm áp", "Lạnh"]) await tick(styles, name);
    await expect(d.getByText("Đã chọn 3 / 5 phong cách")).toBeVisible();
    await expect(primary).toBeEnabled();
    for (const name of ["Điện ảnh", "Cổ điển"]) await tick(styles, name);
    await expect(d.getByText("Đã chọn 5 / 5 phong cách")).toBeVisible();
    await tick(styles, "Đen trắng");
    await expect(box(styles, "Đen trắng")).not.toBeChecked();
    await expect(d.getByText("Tối đa 5 phong cách")).toBeVisible();
    await tick(d.getByRole("group", { name: /Bạn hay quay gì\?/ }), "Ban đêm");
    await tick(d.getByRole("group", { name: /Bạn dựng phim bằng phần mềm nào\?/ }), "DaVinci Resolve");
    await expect(box(d, "Ban đêm")).toBeChecked();
    await expect(box(d, "DaVinci Resolve")).toBeChecked();
    await docShot(page, "02-buoc-2-da-chon");

    const save = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/api/account/preference"));
    await primary.click();
    expect((await save).postDataJSON()).toEqual({
      categorySlugs: ["dien-anh", "co-dien", "phim-nhua", "am-ap", "lanh", "ban-dem", "davinci-resolve"]
    });
    await expect(toast(page, "Đã lưu sở thích màu")).toBeVisible();
    await expect(d).toBeHidden();
    await expect(page).toHaveURL(/\/luts\/?(\?.*)?$/);
    await docShot(page, "03-da-luu-chuyen-kho-lut");

    const token = await readToken(page);
    expect(await rec(request).getPref(token)).toEqual([
      "dien-anh", "co-dien", "phim-nhua", "am-ap", "lanh", "ban-dem", "davinci-resolve"
    ]);
  });

  test("TC-36 \"Bỏ qua\" không gọi API; sửa lại ở menu \"Sở thích màu\" (UI-03)", async ({ page }) => {
    const saves = countRequests(page, "POST", "account/preference");
    await openShop(page, "/luts");
    await registerFromHeader(page, "Khách Bỏ Qua");
    const d = prefDialog(page);
    await expect(d).toBeVisible();
    await d.getByRole("button", { name: "Bỏ qua", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(page).toHaveURL(/\/luts$/);
    expect(saves).toHaveLength(0);

    await openAccountItem(page, "Khách Bỏ Qua", "Sở thích màu");
    const e = prefDialog(page, "Sở thích màu");
    await expect(e).toBeVisible();
    await expect(styleGroup(e).getByRole("checkbox")).toHaveCount(8);
    await expect(e.getByText("Bước 2 / 2")).toHaveCount(0);
    await expect(e).toContainText("Chọn 1 đến 5 phong cách, chúng tôi gợi ý LUT hợp gu.");
    for (const cb of await e.getByRole("checkbox").all()) await expect(cb).not.toBeChecked();
    const saveBtn = e.getByRole("button", { name: "Lưu sở thích" });
    await expect(saveBtn).toBeDisabled();
    await expect(e.getByRole("button", { name: "Huỷ" })).toBeVisible();
    await tick(styleGroup(e), "Phim nhựa");
    await docShot(page, "04-so-thich-mau");
    await saveBtn.click();
    await expect(toast(page, "Đã lưu sở thích màu")).toBeVisible();
    await expect(e).toBeHidden();
    expect(saves).toHaveLength(1);

    await openAccountItem(page, "Khách Bỏ Qua", "Sở thích màu");
    await expect(box(styleGroup(e), "Phim nhựa")).toBeChecked();
    await expect(box(styleGroup(e), "Lạnh")).not.toBeChecked();
  });

  test("TC-37 đăng ký để tải: bước 2 có dòng nhắc, \"Lưu và tải LUT\" rồi tải", async ({ page }) => {
    await openShop(page, "/luts/noir", { ready: "h1" });
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" });
    await expect(reg).toBeVisible();
    await fillRegister(reg, "Khách Gu Tải");

    const d = prefDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText("Xong bước này, “Noir” sẽ được tải ngay.");
    await tick(styleGroup(d), "Đen trắng");
    await docShot(page, "05-buoc-2-khi-tai");
    const dl = page.waitForEvent("download");
    await d.getByRole("button", { name: "Lưu và tải LUT" }).click();
    await expect(toast(page, "Đã lưu sở thích màu")).toBeVisible();
    expect((await dl).suggestedFilename()).toBe("Noir-LUT-DownBeat.zip");
    await expect(page.getByRole("dialog", { name: "Đã tải xong" })).toBeVisible();
  });

  test("TC-38 đăng ký để lưu bộ sưu tập: bước 2 → \"Bỏ qua\" → hộp thoại lưu", async ({ page }) => {
    const title = "Xanh Điện Ảnh";
    await openShop(page, `/luts?q=${encodeURIComponent(title)}`);
    const card = cardByTitle(page, title);
    await card.hover();
    await card.getByRole("button", { name: `Thêm ${title} vào bộ sưu tập` }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để lưu bộ sưu tập" });
    await expect(reg).toBeVisible();
    await fillRegister(reg, "Khách Gu Lưu");

    const d = prefDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText(`Xong bước này, bạn chọn bộ sưu tập để lưu “${title}”.`);
    await expect(d.getByRole("button", { name: "Lưu và tiếp tục" })).toBeVisible();
    await d.getByRole("button", { name: "Bỏ qua", exact: true }).click();
    const save = page.getByRole("dialog", { name: "Lưu vào bộ sưu tập" });
    await expect(save).toBeVisible();
    await expect(save.getByText(title, { exact: true })).toBeVisible();
  });

  test("TC-39 không hiện bước 2 khi đăng ký để mua gói, hoặc khi đăng nhập", async ({ page, request }) => {
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    await page.getByRole("button", { name: "Chọn gói Pro" }).first().click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để mua gói Pro" });
    await expect(reg).toBeVisible();
    // merge-anon của bước đăng ký có thể đi trễ: chờ nó xong rồi mới đếm lượt của bước đăng nhập
    const regMerge = page.waitForResponse((r) => r.url().includes("/api/recommend/merge-anon"));
    await fillRegister(reg, "Khách Mua Gói Gu");
    await expect(page.getByRole("dialog", { name: "Mua gói Pro" })).toBeVisible();
    await regMerge;
    await expect(prefDialog(page)).toHaveCount(0);

    const c = await newCustomer(request, "Khách Đăng Nhập Gu");
    const merges = countRequests(page, "POST", "recommend/merge-anon");
    await openShop(page, "/luts");
    await loginFromHeader(page, c);
    await expect(accountButton(page, c.name)).toBeVisible();
    await expect.poll(() => merges.length).toBe(1);
    await page.waitForTimeout(800);
    await expect(prefDialog(page)).toHaveCount(0);
  });

  test("TC-40 đăng nhập gộp các LUT đã xem khi chưa đăng nhập", async ({ page, request }) => {
    const xanh = await lutId(request, "xanh-dem");
    const c = await newCustomer(request, "Khách Gộp Phiên");
    const view = page.waitForResponse((r) => r.url().includes("/api/recommend/public/event"));
    await openShop(page, "/luts/xanh-dem", { ready: "h1" });
    expect((await (await view).json()).result).toBe(true);

    const merge = page.waitForResponse((r) => r.url().includes("/api/recommend/merge-anon"));
    await loginFromHeader(page, c);
    expect((await (await merge).json()).result).toBeGreaterThanOrEqual(1);
    const p = await rec(request).profile({}, c.token);
    expect(lutSignal(p, "VIEW", xanh)).toBeTruthy();
  });

  test("TC-41 \"Xoá lịch sử gợi ý\": Huỷ không gửi; Xoá lịch sử → toast, hồ sơ mất VIEW", async ({
    page,
    request
  }) => {
    const r = rec(request);
    const noir = await lutId(request, "noir");
    const c = await newCustomer(request, "Khách Xoá Lịch Sử");
    expect(await r.event({ anonId: randomUUID(), type: "VIEW", lutId: noir }, c.token)).toBe(true);
    const clears = countRequests(page, "POST", "recommend/clear-history");
    await openShop(page, "/luts", { tokens: c });

    await openAccountItem(page, c.name, "Xoá lịch sử gợi ý");
    const a = page.getByRole("alertdialog", { name: "Xoá lịch sử gợi ý?" });
    await expect(a).toBeVisible();
    await expect(a).toContainText(
      "DownBeat sẽ quên các LUT bạn đã xem, xem trước, đã ẩn khỏi gợi ý, từ khoá đã tìm và phong cách đã lọc. Lượt tải, bộ sưu tập và sở thích màu vẫn được giữ."
    );
    await docShot(page, "06-xoa-lich-su");
    await a.getByRole("button", { name: "Huỷ" }).click();
    await expect(a).toBeHidden();
    expect(clears).toHaveLength(0);

    await openAccountItem(page, c.name, "Xoá lịch sử gợi ý");
    await a.getByRole("button", { name: "Xoá lịch sử" }).click();
    await expect(toast(page, "Đã xoá lịch sử gợi ý")).toBeVisible();
    await expect(a).toBeHidden();
    expect(clears).toHaveLength(1);
    const p = await r.profile({}, c.token);
    expect(lutSignal(p, "VIEW", noir)).toBeUndefined();
  });

  test("TC-42 lỗi tải sở thích: thông báo + \"Thử lại\"", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Lỗi Sở Thích");
    let fail = true;
    await page.route("**/api/account/preference", (route) =>
      fail && route.request().method() === "GET"
        ? route.fulfill({ status: 500, json: { code: 500, message: "Lỗi máy chủ" } })
        : route.continue()
    );
    await openShop(page, "/luts", { tokens: c });
    await openAccountItem(page, c.name, "Sở thích màu");
    const e = prefDialog(page, "Sở thích màu");
    await expect(e.getByText("Không tải được sở thích màu")).toBeVisible();
    await docShot(page, "07-loi-tai-so-thich");
    fail = false;
    await e.getByRole("button", { name: "Thử lại" }).click();
    await expect(styleGroup(e).getByRole("checkbox")).toHaveCount(8);
  });

  test("TC-43 điện thoại: không tràn ngang, lưới 2 cột, nút chính thấy được", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openShop(page, "/luts");
    await registerFromHeader(page, "Khách Điện Thoại");
    const d = prefDialog(page);
    await expect(d).toBeVisible();
    const tiles = styleGroup(d).locator("label");
    await expect(tiles).toHaveCount(8);
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const [b0, b1, b2] = await Promise.all([0, 1, 2].map(async (i) => (await tiles.nth(i).boundingBox())!));
    expect(Math.abs(b0.y - b1.y)).toBeLessThan(2);
    expect(b2.y).toBeGreaterThan(b0.y + b0.height / 2);
    await expect(d.getByRole("button", { name: "Xem gợi ý cho tôi" })).toBeInViewport();
    await docShot(page, "08-dien-thoai-buoc-2");

    await d.getByRole("button", { name: "Bỏ qua", exact: true }).click();
    await expect(d).toBeHidden();
    await openAccountItem(page, "Khách Điện Thoại", "Sở thích màu");
    const e = prefDialog(page, "Sở thích màu");
    await expect(styleGroup(e).getByRole("checkbox")).toHaveCount(8);
    expect(await findHorizontalOverflow(page)).toEqual([]);
    await expect(e.getByRole("button", { name: "Lưu sở thích" })).toBeInViewport();
  });
});
