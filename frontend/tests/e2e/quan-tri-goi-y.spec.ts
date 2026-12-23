import { randomUUID } from "node:crypto";
import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { ACCOUNTS, accountTokens, API_URL, docShot, expect, signInAs, test } from "./support/fixtures";
import { newEmail } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/quan-tri-goi-y.md (TC-10 → TC-28; TC-01 → TC-09 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/quan-tri-goi-y.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/quan-tri-goi-y.spec.ts --headed --workers=1
 *
 * DB local có rec_impression / user_event của các spec khác (chạy song song), nên test `stats` so CHÊNH LỆCH
 * trước / sau trong cùng ngày và chỉ kiểm `≥`; kiểm "đúng bằng" khi chênh lệch số impression đúng bằng số
 * impression test tự tạo. Test trong file chạy tuần tự (mode "default": một test đỏ không làm bỏ qua test sau).
 * Test đổi quyền role "Không quyền" (id 2) trả quyền lại trong `finally`.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";
const NOACCESS_ROLE_ID = 2;
const VIEWED_COLD = ["xanh-dem", "da-lat-suong", "bang-gia"];

const MSG = {
  forbiddenView: "Bạn không có quyền thực hiện thao tác này! Path: /recommend/, Action: VIEW",
  forbiddenUpdate: "Bạn không có quyền thực hiện thao tác này! Path: /recommend/, Action: UPDATE",
  badDate: "Ngày không hợp lệ",
  dateOrder: "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc",
  dateMax: "Khoảng thời gian tối đa 366 ngày",
  noTarget: "Chọn một khách hàng hoặc nhập mã ẩn danh",
  badAnon: "Mã ẩn danh không hợp lệ",
  noCustomer: "Không tìm thấy khách hàng"
};

const BLOCKS = ["tag", "color", "category", "style", "text", "creator"] as const;
const EVENT_KEYS = ["VIEW", "PREVIEW", "SEARCH", "FILTER_STYLE", "FAVORITE", "DOWNLOAD", "PURCHASE", "DISMISS"];
const PARAM_KEYS = [
  "similarity-top",
  "half-life-days",
  "history-days",
  "history-max-pairs",
  "cold-start-k",
  "mmr-lambda",
  "candidate-top",
  "premium-max-ratio",
  "related-personal-ratio",
  "popular-days",
  "for-you-limit",
  "for-you-max-limit",
  "event-dedup-minutes",
  "profile-cache-minutes",
  "preference-max",
  "stats-download-window-minutes",
  "stats-max-days",
  "rebuild-cron",
  "event-cleanup-cron"
];
const COLOR_KEYS = [
  "brightness",
  "contrast",
  "saturation",
  "warmth",
  "tint",
  "shadowA",
  "shadowB",
  "highlightA",
  "highlightB",
  "isMono"
];
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };
type Strategy = "PROFILE" | "PREFERENCE" | "POPULAR";
type Block = (typeof BLOCKS)[number];
interface LutItem {
  id: number;
  slug: string;
  title: string;
  style: string;
  isPremium: number;
  score?: number;
  reason?: string;
  contributions?: Record<Block, number>;
}
interface IndexStatus {
  lutCount?: number;
  similarityRows?: number;
  builtTime?: string;
  elapsedMs?: number;
  reason?: string;
  lastError?: string;
  lastErrorTime?: string;
}
interface Config {
  variant: string;
  weights: Record<Block, number>;
  normalizedWeights: Record<Block, number>;
  eventWeights: Record<string, number>;
  params: Record<string, number | string>;
  index?: IndexStatus;
}
interface Rebuild {
  featureMissing: number;
  featureComputed: number;
  featureFailed: { id: number; title: string; error: string }[];
  lutCount: number;
  similarityRows: number;
  elapsedMs: number;
  builtTime: string;
  reason: string;
}
interface StatsRow {
  impressions: number;
  clicked: number;
  ctr: number;
  downloaded: number;
  downloadRate: number;
  dismissals: number;
  dismissRate: number;
}
interface Stats {
  from: string;
  to: string;
  summary: StatsRow;
  byVariant: (StatsRow & { variant: string; strategy: Strategy })[];
  byPosition: { position: number; impressions: number; clicks: number; ctr: number }[];
}
interface CustomerOption {
  id: number;
  name: string;
  email: string;
}
interface TryProfile {
  customer?: CustomerOption;
  anonId?: string;
  strategy: Strategy;
  premiumLimited: boolean;
  premiumQuota?: number;
  profile: {
    strategy: Strategy;
    alpha: number;
    positiveLutCount: number;
    preference: string[];
    // ProfileTerm của lát 2.2 (recommend/public/profile): { key, weight }
    topStyles: { key: string; weight: number }[];
    topCategories: { key: string; weight: number }[];
    topTags: { key: string; weight: number }[];
    signals: { type: string; lutId?: number; slug?: string; count: number; weight: number }[];
  };
  color: { key: string; value: number }[];
  categoryNames: Record<string, string>;
  items: LutItem[];
}
interface ForYou {
  impressionId?: number;
  strategy: Strategy;
  items: LutItem[];
}

// ───────────────────────── Helper chung ─────────────────────────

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

const rand = () => `${Date.now() % 1_000_000}${Math.floor(Math.random() * 100)}`;

async function newCustomer(request: APIRequestContext, name = "Khách Quản Trị Gợi Ý"): Promise<Customer> {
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

async function publicTotal(request: APIRequestContext) {
  return (await ok<{ total: number }>(await request.get(url("lut/public/list")))).total;
}

/** Ngày theo giờ VN, dạng yyyy-MM-dd. */
const todayVN = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Tỉ lệ = round4(num / den), mẫu 0 → 0 (chừa sai số làm tròn HALF_UP ↔ Math.round). */
function expectRatio(actual: number, num: number, den: number, label: string) {
  const expected = den === 0 ? 0 : num / den;
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${num}/${den}`).toBeLessThanOrEqual(0.00006);
}

/** API quản trị của lát này; `token` null = không gửi Authorization. */
function admin(request: APIRequestContext, token: string | null) {
  const headers = token ? bearer(token) : {};
  return {
    configRes: () => request.get(url("recommend/config"), { headers }),
    rebuildRes: () => request.post(url("recommend/rebuild"), { headers }),
    statsRes: (params: Record<string, string> = {}) => request.get(url("recommend/stats"), { params, headers }),
    customersRes: (params: Record<string, string | number> = {}) =>
      request.get(url("recommend/customers"), { params, headers }),
    tryRes: (data?: Record<string, unknown>) =>
      request.post(url("recommend/try-profile"), { ...(data === undefined ? {} : { data }), headers })
  };
}

async function adminApi(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const a = admin(request, token);
  return {
    ...a,
    config: async () => ok<Config>(await a.configRes()),
    rebuild: async () => ok<Rebuild>(await a.rebuildRes()),
    stats: async (params: Record<string, string> = {}) => ok<Stats>(await a.statsRes(params)),
    customers: async (params: Record<string, string | number> = {}) =>
      ok<CustomerOption[]>(await a.customersRes(params)),
    tryProfile: async (data: Record<string, unknown>) => ok<TryProfile>(await a.tryRes(data))
  };
}

/** API phía khách (lát 2.2 / 2.3). */
function shop(request: APIRequestContext) {
  const h = (token?: string | null) => (token ? bearer(token) : {});
  return {
    forYou: async (data: { anonId?: string; limit?: number }, token?: string | null) =>
      ok<ForYou>(await request.post(url("recommend/public/for-you"), { data, headers: h(token) })),
    event: async (
      data: { anonId?: string; type: string; lutId: number; impressionId?: number },
      token?: string | null
    ) => ok<boolean>(await request.post(url("recommend/public/event"), { data, headers: h(token) })),
    dismiss: async (data: { lutId: number; impressionId?: number }, token: string) =>
      ok<boolean>(await request.post(url("recommend/dismiss"), { data, headers: h(token) })),
    download: async (lutId: number, token: string) =>
      ok(await request.post(url("lut/download"), { data: { lutId }, headers: h(token) }))
  };
}

async function viewCold(request: APIRequestContext, anonId: string) {
  const s = shop(request);
  for (const slug of VIEWED_COLD) {
    expect(await s.event({ anonId, type: "VIEW", lutId: await lutId(request, slug) }), `VIEW ${slug}`).toBe(true);
  }
}

/** Khách mới đã tải `mua-thu-ha-noi` (hồ sơ PROFILE, phong cách nổi bật "am-ap"). */
async function customerWithDownload(request: APIRequestContext, name: string) {
  const c = await newCustomer(request, name);
  await shop(request).download(await lutId(request, "mua-thu-ha-noi"), c.token);
  return c;
}

/** Một impression vãng lai có một lần bấm (vị trí 2). */
async function impressionWithClick(request: APIRequestContext) {
  const s = shop(request);
  const anonId = randomUUID();
  const fy = await s.forYou({ anonId });
  expect(fy.impressionId).toBeGreaterThan(0);
  expect(await s.event({ anonId, type: "VIEW", lutId: fy.items[1].id, impressionId: fy.impressionId })).toBe(true);
  return fy;
}

async function recommendResourceId(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const page = await ok<{ items: { id: number; code: string; uri: string; actions: string }[] }>(
    await request.get(url("resource/list"), { params: { keyword: "RECOMMEND", limit: 50 }, headers: bearer(token) })
  );
  const found = page.items.find((r) => r.code === "RECOMMEND");
  expect(found, "thiếu resource RECOMMEND (Flyway V13 đã chạy chưa?)").toBeTruthy();
  expect(found!.uri).toBe("/recommend/");
  expect(JSON.parse(found!.actions)).toEqual(["VIEW", "UPDATE"]);
  return found!.id;
}

async function setNoaccessRecommend(request: APIRequestContext, actions: string[]) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const resourceId = await recommendResourceId(request);
  await ok(
    await request.post(url("permission/update"), {
      data: [{ roleId: NOACCESS_ROLE_ID, resourceId, actions: JSON.stringify(actions) }],
      headers: bearer(token)
    })
  );
}

const posClicks = (s: Stats, k: number) => s.byPosition.find((p) => p.position === k)?.clicks ?? 0;
const premiumCount = (items: LutItem[]) => items.filter((i) => i.isPremium === 1).length;
const singleWorker = () => test.info().config.workers === 1;

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-10 API-11 phân quyền: khách và noaccess 403 (VIEW / UPDATE, 403 thắng 400), không token 401", async ({
    request
  }) => {
    const customer = await newCustomer(request);
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    for (const token of [customer.token, noaccess.token]) {
      const a = admin(request, token);
      await fail(await a.configRes(), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.statsRes(), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.statsRes({ from: "2026-13-01" }), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.customersRes(), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.tryRes({}), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.rebuildRes(), 403, MSG.forbiddenUpdate, "FORBIDDEN");
    }
    const anon = admin(request, null);
    for (const res of [
      await anon.configRes(),
      await anon.statsRes(),
      await anon.customersRes(),
      await anon.tryRes({}),
      await anon.rebuildRes()
    ]) {
      expect(res.status(), res.url()).toBe(401);
    }
  });

  test("TC-11 config: trọng số, trọng số sự kiện, 19 tham số đúng thứ tự, trạng thái chỉ mục", async ({ request }) => {
    const a = await adminApi(request);
    const c = await a.config();
    expect(c.variant).toBe("cbf-full");
    expect(Object.keys(c.weights)).toEqual([...BLOCKS]);
    expect(c.weights).toEqual({ tag: 0.3, color: 0.25, category: 0.15, style: 0.15, text: 0.1, creator: 0.05 });
    expect(Object.keys(c.normalizedWeights)).toEqual([...BLOCKS]);
    expect(c.normalizedWeights).toEqual(c.weights);
    const sum = Object.values(c.normalizedWeights).reduce((s, v) => s + v, 0);
    expect(Math.abs(sum - 1)).toBeLessThanOrEqual(1e-4);

    expect(Object.keys(c.eventWeights)).toEqual(EVENT_KEYS);
    expect(c.eventWeights).toEqual({
      VIEW: 1,
      PREVIEW: 2,
      SEARCH: 0.5,
      FILTER_STYLE: 0.5,
      FAVORITE: 4,
      DOWNLOAD: 5,
      PURCHASE: 6,
      DISMISS: -4
    });

    expect(Object.keys(c.params)).toEqual(PARAM_KEYS);
    expect(c.params).toMatchObject({
      "similarity-top": 50,
      "half-life-days": 30,
      "history-days": 180,
      "history-max-pairs": 200,
      "cold-start-k": 5,
      "mmr-lambda": 0.7,
      "candidate-top": 100,
      "premium-max-ratio": 0.34,
      "related-personal-ratio": 0.2,
      "popular-days": 30,
      "for-you-limit": 12,
      "for-you-max-limit": 24,
      "event-dedup-minutes": 30,
      "profile-cache-minutes": 5,
      "preference-max": 12,
      "stats-download-window-minutes": 30,
      "stats-max-days": 366,
      "rebuild-cron": "0 0 3 * * *",
      "event-cleanup-cron": "0 30 0 * * *"
    });

    expect(c.index, "backend đã dựng chỉ mục lúc khởi động").toBeTruthy();
    expect(c.index!.lutCount).toBe(await publicTotal(request));
    expect(c.index!.similarityRows).toBeGreaterThan(0);
    expect(c.index!.builtTime).toMatch(ISO_TIME);
    expect(c.index!.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(c.index!.reason).toBeTruthy();
  });

  test("TC-12 rebuild: đo đặc trưng thiếu, dựng lại chỉ mục, config ghi lý do \"quản trị\"", async ({ request }) => {
    const a = await adminApi(request);
    const before = await a.config();
    const oldBuilt = before.index?.builtTime ?? "";

    let r = await a.rebuild();
    expect(r.featureMissing).toBeGreaterThanOrEqual(0);
    expect(r.featureComputed + r.featureFailed.length).toBe(r.featureMissing);
    for (const f of r.featureFailed) {
      expect(f.id).toBeGreaterThan(0);
      expect(f.title).toBeTruthy();
      expect(f.error).toBeTruthy();
    }
    // Đo xong đặc trưng có thể phát LutCatalogChangedEvent và dựng thêm một lần (§5.2 mục 4) → bấm lại cho chắc
    if (r.featureComputed > 0) {
      r = await a.rebuild();
      expect(r.featureComputed).toBe(0);
    }
    const total = await publicTotal(request);
    expect(r.lutCount).toBe(total);
    expect(r.similarityRows).toBeGreaterThan(0);
    expect(r.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(r.builtTime).toMatch(ISO_TIME);
    expect(r.reason).toBe("quản trị");

    const after = await a.config();
    expect(after.index!.reason).toBe("quản trị");
    expect(after.index!.builtTime! >= oldBuilt, `${after.index!.builtTime} ≥ ${oldBuilt}`).toBe(true);
    expect(after.index!.lutCount).toBe(total);
    expect(after.index!.similarityRows).toBe(r.similarityRows);

    const fy = await shop(request).forYou({ anonId: randomUUID() });
    expect(fy.items.length).toBeGreaterThan(0);
    const rel = await ok<{ items: unknown[] }>(await request.get(url("lut/public/related"), { params: { slug: "noir" } }));
    expect(rel.items.length).toBeGreaterThan(0);
  });

  test("TC-13 stats validate: ngày sai, from > to, quá 366 ngày; mặc định 30 ngày tới hôm nay", async ({
    request
  }) => {
    const a = await adminApi(request);
    await fail(await a.statsRes({ from: "2026-13-01" }), 400, MSG.badDate, "BAD_REQUEST");
    await fail(await a.statsRes({ from: "2026-02-30", to: "2026-03-01" }), 400, MSG.badDate, "BAD_REQUEST");
    await fail(await a.statsRes({ from: "2026-11-12", to: "2026-11-01" }), 400, MSG.dateOrder, "BAD_REQUEST");
    await fail(await a.statsRes({ from: "2025-01-01", to: "2026-11-12" }), 400, MSG.dateMax, "BAD_REQUEST");

    const s = await a.stats();
    const today = todayVN();
    expect(s.to).toBe(today);
    expect(s.from).toBe(addDays(today, -29));
    for (const k of ["impressions", "clicked", "ctr", "downloaded", "downloadRate", "dismissals", "dismissRate"]) {
      expect(typeof s.summary[k as keyof StatsRow], k).toBe("number");
    }
    expect(Array.isArray(s.byVariant)).toBe(true);
    expect(Array.isArray(s.byPosition)).toBe(true);

    // Đúng 366 ngày vẫn hợp lệ
    const ok366 = await a.stats({ from: addDays(today, -365), to: today });
    expect(ok366.from).toBe(addDays(today, -365));
  });

  test("TC-14 stats đếm đúng: bấm theo cặp khác nhau, tải trong 30 phút, bỏ qua, theo vị trí", async ({
    request
  }) => {
    const a = await adminApi(request);
    const s = shop(request);
    const D = todayVN();
    const S0 = await a.stats({ from: D, to: D });

    // Vãng lai X: bấm vị trí 2 hai lần (cặp trùng → một lần bấm)
    const x = randomUUID();
    const l1 = await s.forYou({ anonId: x });
    for (let i = 0; i < 2; i++) {
      expect(await s.event({ anonId: x, type: "VIEW", lutId: l1.items[1].id, impressionId: l1.impressionId })).toBe(
        true
      );
    }

    // Khách C: bỏ qua LUT đầu, bấm rồi tải một LUT miễn phí
    const c = await newCustomer(request);
    const l2 = await s.forYou({}, c.token);
    expect(await s.dismiss({ lutId: l2.items[0].id, impressionId: l2.impressionId }, c.token)).toBe(true);
    const jIndex = l2.items.findIndex((i, k) => k >= 1 && i.isPremium === 0);
    expect(jIndex, "có LUT miễn phí trong L2[1..]").toBeGreaterThanOrEqual(1);
    const j = l2.items[jIndex];
    await s.event({ anonId: randomUUID(), type: "VIEW", lutId: j.id, impressionId: l2.impressionId }, c.token);
    await s.download(j.id, c.token);

    const S1 = await a.stats({ from: D, to: D });
    const d = (k: keyof StatsRow) => S1.summary[k] - S0.summary[k];
    expect(d("impressions")).toBeGreaterThanOrEqual(2);
    expect(d("clicked")).toBeGreaterThanOrEqual(2);
    expect(d("downloaded")).toBeGreaterThanOrEqual(1);
    expect(d("dismissals")).toBeGreaterThanOrEqual(1);
    const jPos = jIndex + 1;
    expect(posClicks(S1, 2) - posClicks(S0, 2)).toBeGreaterThanOrEqual(1);
    expect(posClicks(S1, jPos) - posClicks(S0, jPos)).toBeGreaterThanOrEqual(1);
    if (d("impressions") === 2) {
      expect(d("clicked"), "VIEW trùng của X không đếm thêm").toBe(2);
      expect(d("downloaded")).toBe(1);
      expect(d("dismissals")).toBe(1);
      expect(posClicks(S1, 2) - posClicks(S0, 2)).toBe(1 + (jPos === 2 ? 1 : 0));
    }

    const sm = S1.summary;
    expectRatio(sm.ctr, sm.clicked, sm.impressions, "ctr");
    expectRatio(sm.downloadRate, sm.downloaded, sm.impressions, "downloadRate");
    expectRatio(sm.dismissRate, sm.dismissals, sm.impressions, "dismissRate");
    expect(S1.byVariant.some((v) => v.variant === "cbf-full" && v.strategy === "POPULAR")).toBe(true);
    for (const v of S1.byVariant) {
      expect(v.impressions).toBeGreaterThan(0);
      expectRatio(v.ctr, v.clicked, v.impressions, `ctr ${v.variant}/${v.strategy}`);
    }
    const positions = S1.byPosition.map((p) => p.position);
    expect(positions).toEqual([...positions].sort((p, q) => p - q));
    for (const p of S1.byPosition) {
      expect(p.impressions).toBeGreaterThan(0);
      expectRatio(p.ctr, p.clicks, p.impressions, `ctr vị trí ${p.position}`);
    }
  });

  test("TC-15 try-profile khớp for-you, có đóng góp từng khối, không ghi impression", async ({ request }) => {
    const a = await adminApi(request);
    const c = await customerWithDownload(request, "Khách Thử Hồ Sơ");
    const D = todayVN();
    const S0 = await a.stats({ from: D, to: D });

    const t = await a.tryProfile({ userId: c.userId });
    expect(t.strategy).toBe("PROFILE");
    expect(t.customer).toEqual({ id: c.userId, name: c.name, email: c.email });
    expect(t.anonId).toBeUndefined();
    expect(t.premiumLimited).toBe(true);
    expect(t.premiumQuota).toBe(4);
    expect(t.items).toHaveLength(12);
    expect(t.items.map((i) => i.slug)).not.toContain("mua-thu-ha-noi");
    expect(premiumCount(t.items)).toBeLessThanOrEqual(4);
    for (const i of t.items) {
      expect(Object.keys(i.contributions ?? {}).sort(), i.slug).toEqual([...BLOCKS].sort());
      const sum = BLOCKS.reduce((s, b) => s + i.contributions![b], 0);
      expect(Math.abs(i.score! - sum), `${i.slug}: score ${i.score} vs Σ ${sum}`).toBeLessThanOrEqual(0.0006);
      expect(i.reason, i.slug).toBeTruthy();
    }
    expect(t.profile.strategy).toBe("PROFILE");
    expect(t.profile.signals.some((s) => s.type === "DOWNLOAD" && s.slug === "mua-thu-ha-noi")).toBe(true);
    expect(t.color.map((x) => x.key)).toEqual(COLOR_KEYS);
    for (const st of t.profile.topStyles) expect(t.categoryNames[st.key], `tên của ${st.key}`).toBeTruthy();
    // §5.5: ProfileTerm { key, weight } như lát 2.2 (giao diện từng đọc nhầm `value` → chip "NaN")
    expect(t.profile.topStyles.length).toBeGreaterThan(0);
    for (const term of [...t.profile.topStyles, ...t.profile.topCategories, ...t.profile.topTags]) {
      expect(Object.keys(term).sort(), `khoá của ${term.key}`).toEqual(["key", "weight"]);
      expect(typeof term.weight, `weight của ${term.key}`).toBe("number");
    }
    // §5.5 (bổ sung): categoryNames có tên cho style của mọi item (cột LUT §6.6 hiện tên phong cách)
    for (const it of t.items) expect(t.categoryNames[it.style], `tên phong cách ${it.style} của ${it.slug}`).toBeTruthy();

    const S1 = await a.stats({ from: D, to: D });
    if (singleWorker()) expect(S1.summary.impressions, "try-profile không ghi rec_impression").toBe(S0.summary.impressions);

    const fy = await shop(request).forYou({}, c.token);
    expect(fy.items.map((i) => i.id), "for-you của khách trùng thứ tự try-profile").toEqual(t.items.map((i) => i.id));
  });

  test("TC-16 try-profile ẩn danh (chữ hoa → chữ thường), POPULAR và các lỗi", async ({ request }) => {
    const a = await adminApi(request);
    const x = randomUUID();
    await viewCold(request, x);

    const tx = await a.tryProfile({ anonId: x.toUpperCase() });
    expect(tx.anonId).toBe(x.toLowerCase());
    expect(tx.customer).toBeUndefined();
    expect(tx.premiumLimited).toBe(true);
    expect(tx.profile.topStyles[0].key).toBe("lanh");
    expect(tx.categoryNames.lanh).toBe("Lạnh");
    expect(tx.items[0].style).toBe("lanh");

    const ty = await a.tryProfile({ anonId: randomUUID() });
    expect(ty.strategy).toBe("POPULAR");
    expect(ty.items).toHaveLength(12);
    for (const i of ty.items) {
      expect(i.score, i.slug).toBeUndefined();
      expect(i.contributions, i.slug).toBeUndefined();
      expect(ty.categoryNames[i.style], `tên phong cách ${i.style} (POPULAR)`).toBeTruthy();
    }
    expect(ty.color).toEqual([]);

    await fail(await a.tryRes({}), 400, MSG.noTarget, "BAD_REQUEST");
    await fail(await a.tryRes(), 400, MSG.noTarget, "BAD_REQUEST");
    await fail(await a.tryRes({ anonId: "abc" }), 400, MSG.badAnon, "BAD_REQUEST");
    await fail(await a.tryRes({ userId: 999999 }), 404, MSG.noCustomer, "DATA_NOT_FOUND");
    await fail(await a.tryRes({ userId: 999999, anonId: x }), 404, MSG.noCustomer, "DATA_NOT_FOUND");
  });

  test("TC-17 customers: theo email, theo tên không dấu, mặc định 10 mới nhất, limit tối đa 20", async ({
    request
  }) => {
    const a = await adminApi(request);
    const tag = rand();
    const c = await newCustomer(request, `Thử Hồ Sơ ${tag}`);

    const byEmail = await a.customers({ keyword: c.email });
    expect(byEmail).toEqual([{ id: c.userId, name: c.name, email: c.email }]);

    const byName = await a.customers({ keyword: `  ho so ${tag} ` });
    expect(byName.map((o) => o.id)).toContain(c.userId);

    const latest = await a.customers();
    expect(latest.length).toBeGreaterThan(0);
    expect(latest.length).toBeLessThanOrEqual(10);
    if (singleWorker()) expect(latest[0].id, "khách mới tạo đứng đầu").toBe(c.userId);

    expect((await a.customers({ limit: 50 })).length).toBeLessThanOrEqual(20);
    expect((await a.customers({ limit: 3 })).length).toBeLessThanOrEqual(3);
  });

  test("TC-18 role chỉ có VIEW: xem được, rebuild 403 UPDATE; thu hồi thì lại 403", async ({ request }) => {
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    const n = admin(request, noaccess.token);
    await setNoaccessRecommend(request, ["VIEW"]);
    try {
      await ok(await n.configRes());
      await ok(await n.statsRes());
      await ok(await n.tryRes({ anonId: randomUUID() }));
      await fail(await n.rebuildRes(), 403, MSG.forbiddenUpdate, "FORBIDDEN");
    } finally {
      await setNoaccessRecommend(request, []);
    }
    await fail(await n.configRes(), 403, MSG.forbiddenView, "FORBIDDEN");
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const card = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) });
const rowOf = (scope: Locator, text: string) => scope.locator("tbody tr").filter({ hasText: text });
const vnPct = (x: number) =>
  new Intl.NumberFormat("vi-VN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x);
const vnNum = (x: number) => new Intl.NumberFormat("vi-VN").format(x);
const TILES = ["Lượt hiển thị", "CTR", "Tỉ lệ tải", "Tỉ lệ bỏ qua"];
const tile = (page: Page, name: string) => page.locator(`[aria-label="${name}"]`);

function countRequests(page: Page, method: string, path: string) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === method && r.url().includes(`/api/${path}`)) reqs.push(r);
  });
  return reqs;
}

const isApi = (path: string) => (u: string) => u.includes(`/api/${path}`);

async function openGoiY(page: Page, tab?: string) {
  await page.goto(`/admin/goi-y${tab ? `?tab=${tab}` : ""}`);
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { level: 1, name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
}

/** Thẻ "Thử hồ sơ": chọn khách qua combobox, trả request + response try-profile. */
async function pickCustomer(page: Page, c: Customer) {
  await page.getByRole("combobox", { name: "Khách hàng" }).click();
  await page.getByPlaceholder("Tìm theo email hoặc tên…").fill(c.email);
  const option = page.getByRole("option", { name: `${c.name} · ${c.email}` });
  await expect(option).toBeVisible({ timeout: 10_000 });
  const resP = page.waitForResponse((r) => isApi("recommend/try-profile")(r.url()));
  await option.click();
  const res = await resP;
  return { req: res.request(), result: (await res.json()).result as TryProfile };
}

const tryTable = (page: Page) => page.getByRole("table", { name: "Gợi ý thử" });
const tryRows = (page: Page) => tryTable(page).locator("tbody tr");

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện — quản trị gợi ý", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-19 UI-06 thẻ \"Cấu hình\": trọng số khối, sự kiện, 19 tham số, chỉ mục", async ({ authedPage: page }) => {
    const configRes = page.waitForResponse((r) => isApi("recommend/config")(r.url()));
    await page.goto("/admin");
    await page.getByRole("link", { name: "Gợi ý", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/goi-y/);
    await expect(page.getByRole("heading", { level: 1, name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText("Cấu hình thuật toán, hiệu quả trên cửa hàng và công cụ thử hồ sơ khách hàng.", { exact: true })
    ).toBeVisible();
    // Từ lát `kiem-dinh-goi-y`: thêm thẻ "Tổng hợp" ngay sau "Đánh giá".
    const tabs = ["Cấu hình", "Đánh giá", "Tổng hợp", "Trực tuyến", "Thử hồ sơ"];
    await expect(page.getByRole("tab")).toHaveText(tabs);
    await expect(page.getByRole("tab", { name: "Cấu hình" })).toHaveAttribute("aria-selected", "true");
    const config = (await (await configRes).json()).result as Config;

    await expect(
      page.getByText(
        "Chỉ xem. Giá trị lấy từ application.yml (khoá recommend.*); muốn đổi thì sửa file và khởi động lại backend.",
        { exact: true }
      )
    ).toBeVisible();

    const idx = card(page, "Chỉ mục");
    await expect(idx).toContainText(new RegExp(`Số LUT trong chỉ mục\\s*${config.index!.lutCount}`));
    await expect(idx).toContainText("Số cặp tương tự");
    await expect(idx).toContainText("Dựng lúc");
    await expect(idx).toContainText(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/);
    await expect(idx).toContainText(new RegExp(`Lý do\\s*${config.index!.reason}`));
    await expect(idx).toContainText(new RegExp(`Thời gian dựng\\s*${config.index!.elapsedMs} ms`));

    const weights = card(page, "Trọng số khối");
    await expect(weights.locator("thead")).toContainText(/Khối\s*Cấu hình\s*Sau chuẩn hoá/);
    await expect(weights.locator("tbody tr")).toHaveCount(6);
    const tagRow = rowOf(weights, "Thẻ");
    await expect(tagRow.locator("td").nth(1)).toHaveText("0,30");
    await expect(tagRow.locator("td").nth(2)).toContainText("0,30");
    for (const [k, label] of ["Thẻ", "Màu", "Danh mục", "Phong cách", "Văn bản", "Tác giả"].entries()) {
      await expect(weights.locator("tbody tr").nth(k).locator("td").first()).toHaveText(label);
    }

    const events = card(page, "Trọng số sự kiện");
    await expect(events.locator("tbody tr")).toHaveCount(8);
    await expect(rowOf(events, "Không quan tâm (DISMISS)")).toContainText("-4");
    await expect(rowOf(events, "Tìm kiếm (SEARCH)")).toContainText("0,5");

    const params = card(page, "Tham số");
    await expect(params.locator("tbody tr")).toHaveCount(19);
    for (const [k, key] of PARAM_KEYS.entries()) {
      await expect(params.locator("tbody tr").nth(k)).toContainText(key);
    }
    const mmr = rowOf(params, "mmr-lambda");
    await expect(mmr).toContainText("λ của MMR (phù hợp ↔ đa dạng)");
    await expect(mmr.locator("td").last()).toHaveText("0,7");
    await expect(rowOf(params, "premium-max-ratio").locator("td").last()).toHaveText("0,34");
    await expect(rowOf(params, "rebuild-cron").locator("td").last()).toHaveText("0 0 3 * * *");
    await expect(params.getByText("Biến thể đang chạy: cbf-full")).toBeVisible();
    // §6.3 (bổ sung): ở màn rộng (≥ lg) bảng "Tham số" hiện đủ 3 cột, không phải cuộn ngang trong card
    if ((page.viewportSize()?.width ?? 0) >= 1280) {
      const overflow = await params.locator("table").evaluate((t) => {
        let n: HTMLElement | null = t.parentElement;
        while (n && n.scrollWidth <= n.clientWidth + 1 && !n.matches("[data-slot=card]")) n = n.parentElement;
        return n && !n.matches("[data-slot=card]") ? n.scrollWidth - n.clientWidth : 0;
      });
      expect(overflow, "bảng Tham số tràn ngang (px)").toBeLessThanOrEqual(1);
    }
    await docShot(page, "01-cau-hinh");
  });

  test("TC-20 \"Tính lại chỉ mục\": Huỷ không gửi; Tính lại gửi 1 lần, toast, thẻ Chỉ mục cập nhật", async ({
    authedPage: page
  }) => {
    test.setTimeout(60_000);
    const rebuilds = countRequests(page, "POST", "recommend/rebuild");
    const configs = countRequests(page, "GET", "recommend/config");
    await openGoiY(page);
    await expect(card(page, "Chỉ mục")).toContainText("Số LUT trong chỉ mục");

    const btn = page.getByRole("button", { name: "Tính lại chỉ mục", exact: true });
    await btn.click();
    const dlg = page.getByRole("alertdialog", { name: "Tính lại chỉ mục gợi ý?" });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText(
      "Hệ thống đo lại đặc trưng màu còn thiếu, dựng lại chỉ mục vector và bảng LUT tương tự. Việc này mất vài giây; khối gợi ý ở cửa hàng vẫn chạy bình thường trong lúc tính."
    );
    await docShot(page, "02-hop-thoai-tinh-lai");
    await dlg.getByRole("button", { name: "Huỷ" }).click();
    await expect(dlg).toBeHidden();
    expect(rebuilds, "Huỷ không gửi rebuild").toHaveLength(0);

    await btn.click();
    await expect(dlg).toBeVisible();
    const configsBefore = configs.length;
    const resP = page.waitForResponse((r) => isApi("recommend/rebuild")(r.url()));
    await dlg.getByRole("button", { name: "Tính lại", exact: true }).click();
    const rebuild = (await (await resP).json()).result as Rebuild;
    expect(rebuilds).toHaveLength(1);
    await expect(dlg).toBeHidden();
    await expect(toasts(page).filter({ hasText: /^Đã tính lại chỉ mục \(\d+ LUT, \d+ ms\)$/ })).toBeVisible();
    await expect(toasts(page).filter({ hasText: `Đã tính lại chỉ mục (${rebuild.lutCount} LUT,` })).toBeVisible();
    await expect.poll(() => configs.length, { message: "làm mới query config" }).toBeGreaterThan(configsBefore);
    await expect(card(page, "Chỉ mục")).toContainText(/Lý do\s*quản trị/);

    if (rebuild.featureFailed.length > 0) {
      const alert = page.getByRole("alert").filter({ hasText: "Không đo được đặc trưng màu của" });
      await expect(alert).toContainText(`Không đo được đặc trưng màu của ${rebuild.featureFailed.length} LUT`);
      const f = rebuild.featureFailed[0];
      await expect(alert).toContainText(`${f.title}: ${f.error}`);
      await docShot(page, "03-sau-tinh-lai");
      await alert.getByRole("button", { name: "Đóng" }).click();
      await expect(alert).toBeHidden();
    } else {
      await docShot(page, "03-sau-tinh-lai");
    }
  });

  // Lát 3.1 `danh-gia-goi-y` đã thay thẻ rỗng bằng bảng các lần chạy (nghiệm thu đầy đủ ở danh-gia-goi-y.spec.ts).
  // Ở đây chỉ giữ hồi quy: chuyển thẻ được, khi chưa có lần chạy nào thì hiện trạng thái rỗng.
  test("TC-21 thẻ \"Đánh giá\": chuyển thẻ, chưa có lần chạy thì hiện trạng thái rỗng", async ({ authedPage: page }) => {
    await page.route("**/api/recommend/eval/list*", (route) =>
      route.fulfill({ json: { code: 200, message: "OK", result: { total: 0, page: 1, items: [] } } })
    );
    const evals = countRequests(page, "GET", "recommend/eval/list");
    await openGoiY(page);
    await page.getByRole("tab", { name: "Đánh giá" }).click();
    await expect(page).toHaveURL(/tab=danh-gia/);
    await expect(page.getByText("Chưa có lần chạy đánh giá nào", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText(
        "Chạy trình đánh giá offline (profile eval) để có Precision, Recall, NDCG và độ đa dạng của từng thuật toán.",
        { exact: true }
      )
    ).toBeVisible();
    expect(evals.length).toBeGreaterThanOrEqual(1);
  });

  test("TC-22 thẻ \"Trực tuyến\": mặc định 30 ngày, 4 ô số, theo vị trí, theo biến thể, 7 ngày, validate", async ({
    authedPage: page,
    request
  }) => {
    await impressionWithClick(request);
    const statsReqs = countRequests(page, "GET", "recommend/stats");
    const today = todayVN();
    const resP = page.waitForResponse((r) => isApi("recommend/stats")(r.url()));
    await openGoiY(page, "truc-tuyen");
    const res = await resP;
    const q = new URL(res.url()).searchParams;
    expect(q.get("from")).toBe(addDays(today, -29));
    expect(q.get("to")).toBe(today);
    const s = (await res.json()).result as Stats;
    await expect(page.getByRole("tab", { name: "Trực tuyến" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "30 ngày" })).toBeVisible();

    for (const name of TILES) await expect(tile(page, name)).toBeVisible();
    await expect(tile(page, "Lượt hiển thị")).toContainText(vnNum(s.summary.impressions));
    await expect(tile(page, "Lượt hiển thị")).toContainText("Mỗi lần khối gợi ý ở /luts trả danh sách");
    await expect(tile(page, "CTR")).toContainText(vnPct(s.summary.ctr));
    await expect(tile(page, "CTR")).toContainText(`${vnNum(s.summary.clicked)} lượt hiển thị có bấm`);
    await expect(tile(page, "Tỉ lệ tải")).toContainText(vnPct(s.summary.downloadRate));
    await expect(tile(page, "Tỉ lệ tải")).toContainText(
      `${vnNum(s.summary.downloaded)} lượt có tải trong 30 phút sau khi bấm`
    );
    await expect(tile(page, "Tỉ lệ bỏ qua")).toContainText(vnPct(s.summary.dismissRate));
    await expect(tile(page, "Tỉ lệ bỏ qua")).toContainText(`${vnNum(s.summary.dismissals)} lần Không quan tâm`);

    const bars = page.locator('ul[aria-label="CTR theo vị trí"]');
    await expect(bars.locator("li").first()).toContainText("Vị trí 1");
    const p1 = s.byPosition[0];
    await expect(bars.locator("li").first()).toContainText(`${vnPct(p1.ctr)} (${p1.clicks}/${p1.impressions})`);
    await expect(bars.locator("li")).toHaveCount(s.byPosition.length);

    const variants = card(page, "Theo biến thể");
    await expect(variants.locator("thead")).toContainText(
      /Biến thể\s*Loại khối\s*Lượt hiển thị\s*CTR\s*Tỉ lệ tải\s*Tỉ lệ bỏ qua/
    );
    await expect(variants.locator("tbody tr").filter({ hasText: "cbf-full" }).filter({ hasText: "Phổ biến tuần này" }))
      .toHaveCount(1);
    await docShot(page, "04-truc-tuyen");

    const seven = page.waitForResponse((r) => isApi("recommend/stats")(r.url()));
    await page.getByRole("button", { name: "7 ngày" }).click();
    const q7 = new URL((await seven).url()).searchParams;
    expect(q7.get("from")).toBe(addDays(today, -6));
    expect(q7.get("to")).toBe(today);

    const before = statsReqs.length;
    await page.getByLabel("Từ ngày").fill(addDays(today, 1));
    await expect(page.getByText("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc", { exact: true })).toBeVisible();
    await page.waitForTimeout(800);
    expect(statsReqs.length, "ngày sai thì không gọi API").toBe(before);
  });

  test("TC-23 thẻ \"Trực tuyến\": khoảng rỗng, lỗi 5xx rồi \"Thử lại\"", async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    const empty = {
      code: 200,
      message: "OK",
      result: {
        from: "2026-10-14",
        to: "2026-11-12",
        summary: { impressions: 0, clicked: 0, ctr: 0, downloaded: 0, downloadRate: 0, dismissals: 0, dismissRate: 0 },
        byVariant: [],
        byPosition: []
      }
    };
    await page.route("**/api/recommend/stats*", (route) => route.fulfill({ json: empty }));
    await openGoiY(page, "truc-tuyen");
    await expect(page.getByText("Chưa có lượt hiển thị gợi ý nào trong khoảng này.", { exact: true })).toBeVisible();
    await expect(tile(page, "CTR")).toContainText("0,0%");
    await expect(tile(page, "Lượt hiển thị")).toContainText("0");
    await expect(page.locator('ul[aria-label="CTR theo vị trí"]')).toHaveCount(0);
    await docShot(page, "05-truc-tuyen-rong");
    await page.unroute("**/api/recommend/stats*");

    await page.route("**/api/recommend/stats*", (route) =>
      route.fulfill({ status: 500, json: { code: 500, errorCode: "INTERNAL_ERROR", message: "Lỗi máy chủ" } })
    );
    await page.reload();
    await expect(page.getByText("Không tải được dữ liệu", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.unroute("**/api/recommend/stats*");
    await page.getByRole("button", { name: "Thử lại" }).click();
    for (const name of TILES) await expect(tile(page, name)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Không tải được dữ liệu", { exact: true })).toHaveCount(0);
  });

  test("TC-24 \"Thử hồ sơ\" theo tài khoản: hồ sơ, 12 gợi ý có điểm, tín hiệu", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const c = await customerWithDownload(request, `Thử Hồ Sơ ${rand()}`);
    const tries = countRequests(page, "POST", "recommend/try-profile");
    await openGoiY(page, "thu-ho-so");
    await expect(page.getByRole("tab", { name: "Thử hồ sơ" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("radiogroup", { name: "Loại khách" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Tài khoản" })).toBeChecked();
    await expect(
      page.getByText("Chọn một khách hàng để xem hồ sơ và 12 gợi ý của họ.", { exact: true })
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Khách hàng" })).toContainText("Chọn khách hàng");

    const { req, result } = await pickCustomer(page, c);
    expect(tries).toHaveLength(1);
    expect(req.postDataJSON()).toEqual({ userId: c.userId });
    expect(result.strategy).toBe("PROFILE");

    const prof = page.getByRole("region", { name: "Hồ sơ" });
    await expect(prof).toContainText(c.name);
    await expect(prof.getByText("Theo hành vi", { exact: true })).toBeVisible();
    await expect(prof).toContainText("α (tỉ trọng khai báo)");
    await expect(prof).toContainText(/Giới hạn LUT Premium\s*Tối đa 4 LUT/);
    // chip "{tên} {weight}" (2 chữ số thập phân, vi-VN), không được ra "NaN"
    await expect(prof).toContainText(/Phong cách nổi bật\s*Ấm áp \d,\d{2}/);
    await expect(prof).toContainText(/Danh mục nổi bật\s*\S.* \d,\d{2}/);
    await expect(prof).toContainText(/Thẻ nổi bật\s*\S.* \d,\d{2}/);
    await expect(prof).not.toContainText("NaN");
    // §6.6: bảng 10 cột cuộn ngang trong khung, trang không tràn ngang (cả màn desktop 1280)
    await expect(tryRows(page)).toHaveCount(12);
    expect(await findHorizontalOverflow(page), "trang tràn ngang ở thẻ Thử hồ sơ").toEqual([]);
    await expect(prof).toContainText("Màu nổi bật");

    await expect(page.getByText("12 gợi ý", { exact: true })).toBeVisible();
    await expect(tryRows(page)).toHaveCount(12);
    await expect(tryTable(page).locator("thead")).toContainText(
      /#\s*LUT\s*Điểm\s*Thẻ\s*Màu\s*Danh mục\s*Phong cách\s*Văn bản\s*Tác giả\s*Câu giải thích/
    );
    // LUT đã tải không được gợi ý lại; tên của nó vẫn có thể nằm trong "Câu giải thích" nên chỉ xét link tiêu đề ở cột LUT
    await expect(tryTable(page).getByRole("link", { name: "Mùa Thu Hà Nội", exact: true })).toHaveCount(0);
    for (let k = 0; k < 12; k++) {
      const cells = tryRows(page).nth(k).locator("td");
      await expect(cells.nth(0)).toHaveText(String(k + 1));
      await expect(cells.nth(2)).toHaveText(/^-?\d,\d{4}$/);
      await expect(cells.nth(9)).not.toBeEmpty();
    }
    const first = result.items[0];
    await expect(tryRows(page).first().getByRole("link", { name: first.title })).toHaveAttribute(
      "href",
      new RegExp(`/luts/${first.slug}$`)
    );
    await expect(
      page.getByText("Tính trực tiếp từ dữ liệu hiện tại; không dùng cache hồ sơ và không ghi lượt hiển thị.", {
        exact: true
      })
    ).toBeVisible();

    await page.getByRole("button", { name: `Tín hiệu (${result.profile.signals.length})` }).click();
    await expect(
      prof.locator("tbody tr").filter({ hasText: "DOWNLOAD" }).filter({ hasText: "mua-thu-ha-noi" })
    ).toHaveCount(1);
    await docShot(page, "06-thu-ho-so");
  });

  test("TC-25 \"Thử hồ sơ\" mã ẩn danh: lỗi tại chỗ, khách vãng lai POPULAR", async ({ authedPage: page }) => {
    await openGoiY(page, "thu-ho-so");
    await page.getByRole("radio", { name: "Mã ẩn danh" }).click();
    const input = page.getByLabel("Mã ẩn danh (anonId)");
    await expect(input).toHaveAttribute("placeholder", "VD: 3f2b8c1e-9d4a-4f6b-8a2e-1c7d5e9f0a3b");
    const view = page.getByRole("button", { name: "Xem hồ sơ" });
    await expect(view).toBeDisabled();

    await input.fill("abc");
    const bad = page.waitForResponse((r) => isApi("recommend/try-profile")(r.url()));
    await view.click();
    expect((await bad).status()).toBe(400);
    await expect(page.getByText("Mã ẩn danh không hợp lệ", { exact: true })).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);

    const x = randomUUID();
    await input.fill(x);
    const good = page.waitForResponse((r) => isApi("recommend/try-profile")(r.url()));
    await view.click();
    expect((await good).status()).toBe(200);
    const prof = page.getByRole("region", { name: "Hồ sơ" });
    await expect(prof).toContainText("Khách vãng lai");
    await expect(prof).toContainText(x);
    await expect(prof.getByText("Chưa có tín hiệu (phổ biến)", { exact: true })).toBeVisible();
    await expect(prof.getByText("Chưa có dữ liệu màu", { exact: true })).toBeVisible();
    await expect(page.getByText("Mã ẩn danh không hợp lệ", { exact: true })).toHaveCount(0);
    await expect(tryRows(page)).toHaveCount(12);
    for (let k = 0; k < 12; k++) {
      const cells = tryRows(page).nth(k).locator("td");
      await expect(cells.nth(2)).toHaveText("—");
      await expect(cells.nth(3)).toHaveText("—");
    }
    await docShot(page, "07-ma-an-danh");
  });

  test("TC-26 không quyền: không có mục \"Gợi ý\", mở trang bị từ chối", async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signInAs(page, ACCOUNTS.noaccess);
      await page.goto("/admin");
      await expect(page.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("link", { name: "Gợi ý", exact: true })).toHaveCount(0);
      await page.goto("/admin/goi-y");
      await expect(page.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible({ timeout: 15_000 });
    } finally {
      await context.close();
    }
  });

  test("TC-27 role chỉ có VIEW: dùng được trang, không có nút \"Tính lại chỉ mục\"", async ({ browser, request }) => {
    await setNoaccessRecommend(request, ["VIEW"]);
    const context = await browser.newContext({ timezoneId: "Asia/Ho_Chi_Minh" });
    try {
      const page = await context.newPage();
      await signInAs(page, ACCOUNTS.noaccess);
      await page.goto("/admin");
      await expect(page.getByRole("link", { name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
      await openGoiY(page);
      await expect(page.getByRole("tab", { name: "Cấu hình" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("Biến thể đang chạy: cbf-full")).toBeVisible();
      await expect(page.getByRole("button", { name: "Tính lại chỉ mục" })).toHaveCount(0);
    } finally {
      await context.close();
      await setNoaccessRecommend(request, []);
    }
  });
});

test.describe("giao diện — điện thoại", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-28 điện thoại: không tràn ngang, bảng gợi ý cuộn trong khung, 4 ô số xếp 2 cột", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const c = await customerWithDownload(request, `Thử Hồ Sơ ĐT ${rand()}`);
    await openGoiY(page, "thu-ho-so");
    await pickCustomer(page, c);
    await expect(tryRows(page)).toHaveCount(12);
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const scrolls = await tryTable(page).evaluate((el) => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(n).overflowX)) return n.scrollWidth > n.clientWidth;
      }
      return false;
    });
    expect(scrolls, "bảng \"Gợi ý thử\" cuộn ngang trong khung riêng").toBe(true);
    await docShot(page, "08-dien-thoai-thu-ho-so");

    await page.goto("/admin/goi-y?tab=truc-tuyen");
    for (const name of TILES) await expect(tile(page, name)).toBeVisible({ timeout: 15_000 });
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const boxes = await Promise.all(TILES.map(async (n) => (await tile(page, n).boundingBox())!));
    expect(Math.abs(boxes[0].y - boxes[1].y), "ô 1 và 2 cùng hàng").toBeLessThan(2);
    expect(boxes[2].y, "ô 3 xuống hàng dưới").toBeGreaterThan(boxes[0].y + 10);
    expect(Math.abs(boxes[2].y - boxes[3].y), "ô 3 và 4 cùng hàng").toBeLessThan(2);
  });
});
