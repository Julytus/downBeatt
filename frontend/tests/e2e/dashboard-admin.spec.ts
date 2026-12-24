import type { APIRequestContext, APIResponse, Locator, Page, Request, Response } from "@playwright/test";
import { ACCOUNTS, accountTokens, API_URL, docShot, expect, signInAs, test } from "./support/fixtures";
import { newEmail } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/dashboard-admin.md (TC-07 → TC-22; TC-01 → TC-06 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/dashboard-admin.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/dashboard-admin.spec.ts --headed --workers=1
 *
 * DB local dùng chung với spec khác, nên TC-12 so CHÊNH LỆCH trước / sau trong cùng ngày: `--workers=1` kiểm
 * đúng bằng, chạy song song chỉ kiểm `≥`. Test trong file chạy tuần tự (mode "default" thay cho "serial" của
 * plan §9 để một test đỏ không làm bỏ qua các test sau). Test đổi quyền role "Không quyền" (id 2) trả quyền lại
 * trong `finally`. Đơn Pro tạo bằng order/create (payOS thật, không mất tiền) rồi order/mock-pay (profile local).
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";
const NOACCESS_ROLE_ID = 2;
const PRO_MONTH_PRICE = 99000;
/** F = LUT thường, P = LUT Premium (seed V3_1). */
const F_SLUG = "mua-thu-ha-noi";
const P_SLUG = "xanh-dem";

const MSG = {
  forbidden: "Bạn không có quyền thực hiện thao tác này! Path: /dashboard/, Action: VIEW",
  badDate: "Ngày không hợp lệ",
  dateOrder: "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc",
  dateMax: "Khoảng thời gian tối đa 366 ngày"
};

interface Customer {
  token: string;
  refreshToken: string;
  userId: number;
  email: string;
  name: string;
}
interface Totals {
  from?: string;
  to?: string;
  revenue: number;
  paidOrders: number;
  newCustomers: number;
  downloads: number;
  premiumDownloads: number;
  premiumRatio: number;
}
interface Point {
  period: string;
  revenue: number;
  paidOrders: number;
  newCustomers: number;
  downloads: number;
}
interface PlanRevenue {
  planCode: string;
  planName: string;
  revenue: number;
  paidOrders: number;
}
interface PlanCustomers {
  planCode: string;
  planName: string;
  customers: number;
}
interface TopLut {
  id: number;
  slug: string;
  title: string;
  coverUrl: string;
  isPremium: number;
  status: string;
  creatorName: string;
  downloads: number;
}
interface Summary {
  from: string;
  to: string;
  groupBy: "DAY" | "MONTH";
  summary: Totals;
  previous: Totals;
  series: Point[];
  revenueByPlan: PlanRevenue[];
  activePlans: { totalCustomers: number; items: PlanCustomers[] };
  topLuts: TopLut[];
}
interface LutDetail {
  id: number;
  slug: string;
  title: string;
  coverUrl: string;
  isPremium: number;
  creatorName: string;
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

async function newCustomer(request: APIRequestContext, name = "Khách Bảng Số Liệu"): Promise<Customer> {
  const email = newEmail();
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(
    await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } })
  );
  return { ...t, email, name };
}

/** Khách mua gói Pro tháng (order/create gọi payOS thật) rồi mock-pay → đơn PAID hôm nay. */
async function buyPro(request: APIRequestContext, c: Customer) {
  const o = await ok<{ code: string }>(
    await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" }, headers: bearer(c.token) })
  );
  await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(c.token) }));
}

async function download(request: APIRequestContext, c: Customer, lutId: number) {
  await ok(await request.post(url("lut/download"), { data: { lutId }, headers: bearer(c.token) }));
}

const luts = new Map<string, LutDetail>();
async function lutBySlug(request: APIRequestContext, slug: string) {
  if (!luts.has(slug)) luts.set(slug, await ok<LutDetail>(await request.get(url("lut/public/get"), { params: { slug } })));
  return luts.get(slug)!;
}

/** Khách mới có đơn Pro PAID hôm nay và đã tải F, P (để mọi card có dữ liệu). */
async function seedActivity(request: APIRequestContext) {
  const c = await newCustomer(request);
  await buyPro(request, c);
  await download(request, c, (await lutBySlug(request, F_SLUG)).id);
  await download(request, c, (await lutBySlug(request, P_SLUG)).id);
  return c;
}

/** Ngày theo giờ VN, dạng yyyy-MM-dd. */
const todayVN = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Các tháng yyyy-MM từ tháng của `from` tới tháng của `to`. */
function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    out.push(ym);
    if (ym === end) return out;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
}
/** 2026-11-12 → 12/11/2026; 2026-11 → 11/2026. */
const dmy = (d: string) => d.split("-").reverse().join("/");

/** Tỉ lệ = round4(num / den), mẫu 0 → 0 (chừa sai số làm tròn HALF_UP ↔ Math.round). */
function expectRatio(actual: number, num: number, den: number, label: string) {
  const expected = den === 0 ? 0 : num / den;
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${num}/${den}`).toBeLessThanOrEqual(0.00006);
}

const COLS = ["revenue", "paidOrders", "newCustomers", "downloads"] as const;
const SIX = ["revenue", "paidOrders", "newCustomers", "downloads", "premiumDownloads", "premiumRatio"] as const;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Bất biến chung của một response summary (§5.1). */
function checkInvariants(s: Summary) {
  for (const col of COLS) {
    expect(sum(s.series.map((p) => p[col])), `tổng series.${col} = summary.${col}`).toBe(s.summary[col]);
  }
  for (const t of [s.summary, s.previous]) expectRatio(t.premiumRatio, t.premiumDownloads, t.downloads, "premiumRatio");
  const periods = s.series.map((p) => p.period);
  expect([...periods].sort(), "series tăng dần").toEqual(periods);
  expect(new Set(periods).size, "series không trùng kỳ").toBe(periods.length);
  expect(s.revenueByPlan.map((p) => [p.planCode, p.planName])).toEqual([
    ["pro", "Pro"],
    ["studio", "Studio"]
  ]);
  expect(sum(s.revenueByPlan.map((p) => p.revenue))).toBe(s.summary.revenue);
  expect(sum(s.revenueByPlan.map((p) => p.paidOrders))).toBe(s.summary.paidOrders);
  expect(s.activePlans.items.map((p) => p.planCode)).toEqual(["free", "pro", "studio"]);
  expect(sum(s.activePlans.items.map((p) => p.customers))).toBe(s.activePlans.totalCustomers);
  expect(s.topLuts.length).toBeLessThanOrEqual(10);
  for (let i = 1; i < s.topLuts.length; i++) {
    const a = s.topLuts[i - 1];
    const b = s.topLuts[i];
    expect(a.downloads >= b.downloads, `topLuts giảm dần (${a.downloads} → ${b.downloads})`).toBe(true);
    if (a.downloads === b.downloads) expect(a.id, "hoà thì id tăng dần").toBeLessThan(b.id);
  }
}

function dashboard(request: APIRequestContext, token: string | null) {
  const headers = token ? bearer(token) : {};
  const res = (params: Record<string, string> = {}) => request.get(url("dashboard/summary"), { params, headers });
  return { res, summary: async (params: Record<string, string> = {}) => ok<Summary>(await res(params)) };
}

async function adminDashboard(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  return dashboard(request, token);
}

async function dashboardResourceId(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const page = await ok<{ items: { id: number; code: string; uri: string; actions: string }[] }>(
    await request.get(url("resource/list"), { params: { keyword: "DASHBOARD", limit: 50 }, headers: bearer(token) })
  );
  const found = page.items.find((r) => r.code === "DASHBOARD");
  expect(found, "thiếu resource DASHBOARD (Flyway V17 đã chạy chưa?)").toBeTruthy();
  expect(found!.uri).toBe("/dashboard/");
  expect(JSON.parse(found!.actions)).toEqual(["VIEW"]);
  return found!.id;
}

async function setNoaccessDashboard(request: APIRequestContext, actions: string[]) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const resourceId = await dashboardResourceId(request);
  await ok(
    await request.post(url("permission/update"), {
      data: [{ roleId: NOACCESS_ROLE_ID, resourceId, actions: JSON.stringify(actions) }],
      headers: bearer(token)
    })
  );
}

const singleWorker = () => test.info().config.workers === 1;
/** Chênh lệch: chạy một worker thì đúng bằng, song song thì ≥. */
function expectDelta(actual: number, expected: number, label: string) {
  if (singleWorker()) expect(actual, label).toBe(expected);
  else expect(actual, label).toBeGreaterThanOrEqual(expected);
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-07 phân quyền: không token 401, khách và noaccess 403 (403 thắng 400)", async ({ request }) => {
    const anon = await dashboard(request, null).res();
    expect(anon.status(), await anon.text()).toBe(401);

    const customer = await newCustomer(request);
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    for (const token of [customer.token, noaccess.token]) {
      await fail(await dashboard(request, token).res(), 403, MSG.forbidden, "FORBIDDEN");
    }
    await fail(await dashboard(request, noaccess.token).res({ from: "abc" }), 403, MSG.forbidden, "FORBIDDEN");
  });

  test("TC-08 validate ngày: 400 đúng message, 366 ngày vẫn hợp lệ", async ({ request }) => {
    const a = await adminDashboard(request);
    const D = todayVN();
    await fail(await a.res({ from: "2026-13-01" }), 400, MSG.badDate, "BAD_REQUEST");
    await fail(await a.res({ from: "2026-02-30", to: "2026-03-01" }), 400, MSG.badDate, "BAD_REQUEST");
    await fail(await a.res({ to: "abc" }), 400, MSG.badDate, "BAD_REQUEST");
    await fail(await a.res({ from: D, to: addDays(D, -1) }), 400, MSG.dateOrder, "BAD_REQUEST");
    await fail(await a.res({ from: addDays(D, -366), to: D }), 400, MSG.dateMax, "BAD_REQUEST");
    const s = await a.summary({ from: addDays(D, -365), to: D });
    expect(s.groupBy).toBe("MONTH");
  });

  test("TC-09 mặc định 30 ngày, kỳ trước, bất biến của mọi khối", async ({ request }) => {
    const a = await adminDashboard(request);
    const D = todayVN();
    const s = await a.summary();
    expect(s.to).toBe(D);
    expect(s.from).toBe(addDays(D, -29));
    expect(s.groupBy).toBe("DAY");
    expect(s.previous.to).toBe(addDays(D, -30));
    expect(s.previous.from).toBe(addDays(D, -59));
    expect(s.summary.from, "summary không có from").toBeUndefined();
    expect(s.summary.to, "summary không có to").toBeUndefined();
    for (const k of SIX) expect(typeof s.summary[k], `summary.${k}`).toBe("number");
    for (const k of SIX) expect(typeof s.previous[k], `previous.${k}`).toBe("number");
    expect(s.series.map((p) => p.period)).toEqual(Array.from({ length: 30 }, (_, i) => addDays(D, i - 29)));
    checkInvariants(s);
    for (const t of s.topLuts) {
      for (const k of ["id", "slug", "title", "coverUrl", "isPremium", "status", "creatorName", "downloads"] as const) {
        expect(t[k], `topLuts.${k}`).not.toBeUndefined();
      }
    }
  });

  test("TC-10 groupBy: tự chọn theo số ngày, ép tay, giá trị lạ", async ({ request }) => {
    const a = await adminDashboard(request);
    const D = todayVN();

    const s92 = await a.summary({ from: addDays(D, -91), to: D });
    expect(s92.groupBy).toBe("DAY");
    expect(s92.series).toHaveLength(92);
    expect(s92.series[0].period).toBe(addDays(D, -91));
    expect(s92.series[91].period).toBe(D);
    checkInvariants(s92);

    const s93 = await a.summary({ from: addDays(D, -92), to: D });
    expect(s93.groupBy).toBe("MONTH");
    expect(s93.series.map((p) => p.period)).toEqual(monthsBetween(addDays(D, -92), D));
    checkInvariants(s93);

    const sDay = await a.summary({ from: addDays(D, -365), to: D, groupBy: "day" });
    expect(sDay.groupBy).toBe("DAY");
    expect(sDay.series).toHaveLength(366);

    const sOne = await a.summary({ from: D, to: D, groupBy: "MONTH" });
    expect(sOne.groupBy).toBe("MONTH");
    expect(sOne.series).toHaveLength(1);
    expect(sOne.series[0].period).toBe(D.slice(0, 7));
    for (const col of COLS) expect(sOne.series[0][col]).toBe(sOne.summary[col]);

    const sWeek = await a.summary({ from: addDays(D, -6), to: D, groupBy: "WEEK" });
    expect(sWeek.groupBy).toBe("DAY");
    expect(sWeek.series).toHaveLength(7);
  });

  test("TC-11 kỳ trước khớp truy vấn riêng của chính khoảng đó", async ({ request }) => {
    const a = await adminDashboard(request);
    const D = todayVN();
    const A = await a.summary({ from: addDays(D, -6), to: D });
    const B = await a.summary({ from: addDays(D, -13), to: addDays(D, -7) });
    expect(A.previous.from).toBe(addDays(D, -13));
    expect(A.previous.to).toBe(addDays(D, -7));
    for (const k of SIX) expect(A.previous[k], `previous.${k}`).toBe(B.summary[k]);
    expect(B.previous.from).toBe(addDays(D, -20));
    expect(B.previous.to).toBe(addDays(D, -14));
  });

  test("TC-12 số liệu đổi theo đăng ký, thanh toán, tải thật", async ({ request }) => {
    test.setTimeout(60_000);
    const a = await adminDashboard(request);
    const D = todayVN();
    const F = await lutBySlug(request, F_SLUG);
    const P = await lutBySlug(request, P_SLUG);
    const S0 = await a.summary({ from: D, to: D });

    const top0 = S0.topLuts[0];
    const fromTop = !!top0 && top0.status === "PUBLISHED";
    const X = fromTop ? { id: top0.id, slug: top0.slug, isPremium: top0.isPremium } : F;

    const C = await newCustomer(request);
    await buyPro(request, C);
    const targets = [
      { id: X.id, isPremium: X.isPremium },
      { id: P.id, isPremium: 1 },
      { id: F.id, isPremium: 0 }
    ];
    for (const t of targets) await download(request, C, t.id);
    const S1 = await a.summary({ from: D, to: D });

    expectDelta(S1.summary.newCustomers - S0.summary.newCustomers, 1, "newCustomers");
    expectDelta(S1.summary.revenue - S0.summary.revenue, PRO_MONTH_PRICE, "revenue");
    expectDelta(S1.summary.paidOrders - S0.summary.paidOrders, 1, "paidOrders");
    expectDelta(S1.summary.downloads - S0.summary.downloads, 3, "downloads");
    expectDelta(
      S1.summary.premiumDownloads - S0.summary.premiumDownloads,
      targets.filter((t) => t.isPremium === 1).length,
      "premiumDownloads"
    );

    const plan = (s: Summary, code: string) => s.revenueByPlan.find((p) => p.planCode === code)!;
    expectDelta(plan(S1, "pro").revenue - plan(S0, "pro").revenue, PRO_MONTH_PRICE, "revenueByPlan pro");
    expectDelta(plan(S1, "pro").paidOrders - plan(S0, "pro").paidOrders, 1, "revenueByPlan pro đơn");
    const active = (s: Summary, code: string) => s.activePlans.items.find((p) => p.planCode === code)!.customers;
    expectDelta(S1.activePlans.totalCustomers - S0.activePlans.totalCustomers, 1, "totalCustomers");
    expectDelta(active(S1, "pro") - active(S0, "pro"), 1, "activePlans pro");
    if (singleWorker()) {
      expect(plan(S1, "studio"), "studio không đổi").toEqual(plan(S0, "studio"));
      expect(active(S1, "free"), "free không đổi").toBe(active(S0, "free"));
    }

    const timesX = targets.filter((t) => t.id === X.id).length;
    if (fromTop && singleWorker()) {
      expect(S1.topLuts[0].id).toBe(X.id);
      expect(S1.topLuts[0].downloads).toBe(top0.downloads + timesX);
    }
    if (S0.topLuts.length === 0 && singleWorker()) {
      expect(S1.topLuts.map((t) => [t.id, t.downloads])).toEqual([
        [F.id, 2],
        [P.id, 1]
      ]);
    }
    if (S0.topLuts.length < 10) {
      const row = S1.topLuts.find((t) => t.id === X.id);
      expect(row, "X có trong topLuts").toBeTruthy();
      const old = S0.topLuts.find((t) => t.id === X.id)?.downloads ?? 0;
      expectDelta(row!.downloads - old, timesX, "topLuts X downloads");
    }
    const rowX = S1.topLuts.find((t) => t.id === X.id);
    if (rowX) {
      const detail = await lutBySlug(request, rowX.slug);
      expect(rowX.slug).toBe(X.slug);
      expect(rowX.title).toBe(detail.title);
      expect(rowX.creatorName).toBe(detail.creatorName);
      expect(rowX.coverUrl).toBe(detail.coverUrl);
      expect(rowX.isPremium).toBe(detail.isPremium);
      expect(rowX.status).toBe("PUBLISHED");
    }

    expect(S1.series).toHaveLength(1);
    expect(S1.series[0].period).toBe(D);
    for (const col of COLS) expect(S1.series[0][col]).toBe(S1.summary[col]);
  });

  test("TC-13 role chỉ có VIEW DASHBOARD: xem được; thu hồi thì lại 403", async ({ request }) => {
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    const n = dashboard(request, noaccess.token);
    await setNoaccessDashboard(request, ["VIEW"]);
    try {
      const s = await n.summary();
      for (const k of ["from", "to", "groupBy", "summary", "previous", "series", "revenueByPlan", "activePlans", "topLuts"]) {
        expect(s, `có khối ${k}`).toHaveProperty(k);
      }
      expect(s.series).toHaveLength(30);
      checkInvariants(s);
    } finally {
      await setNoaccessDashboard(request, []);
    }
    await fail(await n.res(), 403, MSG.forbidden, "FORBIDDEN");
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const vnNum = (x: number) => new Intl.NumberFormat("vi-VN").format(x);
const vnPct = (x: number) =>
  new Intl.NumberFormat("vi-VN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(x);
const vnPctSigned = (x: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero"
  }).format(x);
const formatVnd = (x: number) => `${vnNum(x)}đ`;

/** Dòng so sánh dưới mỗi ô số (§6.3). */
function compareText(cur: number, prev: number) {
  if (prev === 0) return "Kỳ trước: 0";
  if (cur === prev) return "Bằng kỳ trước";
  return `${vnPctSigned((cur - prev) / prev)} so với kỳ trước`;
}

const TILES = [
  { title: "Doanh thu", key: "revenue", value: (x: number) => formatVnd(x) },
  { title: "Đơn đã thanh toán", key: "paidOrders", value: vnNum },
  { title: "Khách mới", key: "newCustomers", value: vnNum },
  { title: "Lượt tải", key: "downloads", value: vnNum }
] as const;

const tile = (page: Page, title: string) => page.locator(`[data-slot="card"][aria-label="${title}"]`);
const section = (page: Page, title: string) => page.locator(`section[aria-label="${title}"]`);
const isSummary = (u: string) => u.includes("/api/dashboard/summary");
const waitSummary = (page: Page) =>
  page.waitForResponse((r) => isSummary(r.url()) && r.request().method() === "GET");
const paramsOf = (r: Response | Request) => new URL(r.url()).searchParams;

function trackSummary(page: Page) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET" && isSummary(r.url())) reqs.push(r);
  });
  return reqs;
}

async function openAdmin(page: Page) {
  await page.goto("/admin");
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { level: 1, name: /Xin chào/ })).toBeVisible({ timeout: 15_000 });
}

/** Mở /admin, trả response summary đầu tiên. */
async function openDashboard(page: Page) {
  const resP = waitSummary(page);
  await openAdmin(page);
  const res = await resP;
  const s = (await res.json()).result as Summary;
  await expect(tile(page, "Doanh thu")).toBeVisible();
  return { res, s };
}

const tableRows = (table: Locator) => table.locator("tbody tr, tfoot tr");
const firstCell = (row: Locator) => row.locator("td, th").first();

function emptySummary(D: string): Summary {
  const zero = { revenue: 0, paidOrders: 0, newCustomers: 0, downloads: 0, premiumDownloads: 0, premiumRatio: 0 };
  return {
    from: addDays(D, -29),
    to: D,
    groupBy: "DAY",
    summary: zero,
    previous: { from: addDays(D, -59), to: addDays(D, -30), ...zero },
    series: Array.from({ length: 30 }, (_, i) => ({
      period: addDays(D, i - 29),
      revenue: 0,
      paidOrders: 0,
      newCustomers: 0,
      downloads: 0
    })),
    revenueByPlan: [
      { planCode: "pro", planName: "Pro", revenue: 0, paidOrders: 0 },
      { planCode: "studio", planName: "Studio", revenue: 0, paidOrders: 0 }
    ],
    activePlans: {
      totalCustomers: 0,
      items: [
        { planCode: "free", planName: "Miễn phí", customers: 0 },
        { planCode: "pro", planName: "Pro", customers: 0 },
        { planCode: "studio", planName: "Studio", customers: 0 }
      ]
    },
    topLuts: []
  };
}

// ───────────────────────── Giao diện ─────────────────────────

test.describe("Giao diện", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    try {
      await seedActivity(request);
    } finally {
      await request.dispose();
    }
  });

  test("TC-14 tổng quan mặc định: 1 request 30 ngày, 4 ô số, so sánh kỳ trước, biểu đồ doanh thu", async ({
    authedPage: page
  }) => {
    const reqs = trackSummary(page);
    const D = todayVN();
    const { res, s } = await openDashboard(page);
    const q = paramsOf(res);
    expect(q.get("from")).toBe(addDays(D, -29));
    expect(q.get("to")).toBe(D);
    expect(q.get("groupBy")).toBe("DAY");

    await expect(page.getByText("Tổng quan kinh doanh của cửa hàng theo khoảng ngày đã chọn.")).toBeVisible();
    for (const t of TILES) {
      const cur = s.summary[t.key];
      const prev = s.previous[t.key];
      await expect(tile(page, t.title)).toContainText(t.value(cur));
      await expect(tile(page, t.title)).toContainText(compareText(cur, prev));
    }
    await expect(
      page.getByText(`So sánh với kỳ trước: ${dmy(s.previous.from!)} – ${dmy(s.previous.to!)}`)
    ).toBeVisible();
    await expect(
      section(page, "Diễn biến").getByRole("img", { name: "Biểu đồ Doanh thu theo ngày", exact: true })
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(reqs.length, "đúng 1 request summary khi mở trang").toBe(1);
    await docShot(page, "01-tong-quan");
  });

  test("TC-15 \"Diễn biến\": đổi chỉ số không gọi API, bảng số liệu, gom theo tháng", async ({
    authedPage: page
  }) => {
    const reqs = trackSummary(page);
    const D = todayVN();
    const { s } = await openDashboard(page);
    const trend = section(page, "Diễn biến");
    await page.waitForLoadState("networkidle");

    const before = reqs.length;
    await trend.getByRole("tablist", { name: "Chỉ số" }).getByRole("tab", { name: "Lượt tải", exact: true }).click();
    await expect(trend.getByRole("img", { name: "Biểu đồ Lượt tải theo ngày", exact: true })).toBeVisible();
    await page.waitForTimeout(800);
    expect(reqs.length, "đổi chỉ số không gọi API").toBe(before);

    await trend.getByRole("button", { name: "Xem bảng số liệu" }).click();
    const table = page.getByRole("table", { name: "Bảng số liệu theo kỳ" });
    await expect(table).toBeVisible();
    await expect(trend.getByRole("button", { name: "Ẩn bảng số liệu" })).toBeVisible();
    const rows = tableRows(table);
    await expect(rows).toHaveCount(31);
    await expect(firstCell(rows.nth(0))).toHaveText(dmy(addDays(D, -29)));
    await expect(firstCell(rows.nth(29))).toHaveText(dmy(D));
    const total = rows.nth(30);
    await expect(firstCell(total)).toHaveText("Tổng");
    for (const t of TILES) await expect(total).toContainText(t.value(s.summary[t.key]));
    await docShot(page, "02-bang-so-lieu");

    const monthP = waitSummary(page);
    const beforeMonth = reqs.length;
    await trend.getByRole("tablist", { name: "Gom theo" }).getByRole("tab", { name: "Tháng", exact: true }).click();
    const monthRes = await monthP;
    const q = paramsOf(monthRes);
    expect(q.get("groupBy")).toBe("MONTH");
    expect(q.get("from")).toBe(addDays(D, -29));
    expect(q.get("to")).toBe(D);
    const months = monthsBetween(addDays(D, -29), D);
    await expect(tableRows(table)).toHaveCount(months.length + 1);
    await expect(firstCell(tableRows(table).nth(0))).toHaveText(dmy(months[0]));
    await expect(firstCell(tableRows(table).nth(0))).toHaveText(/^\d{2}\/\d{4}$/);
    await expect(trend.getByRole("img", { name: "Biểu đồ Lượt tải theo tháng", exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(reqs.length - beforeMonth, "đúng 1 request groupBy=MONTH").toBe(1);
    await docShot(page, "03-theo-thang");
  });

  test("TC-16 bộ lọc ngày: nút nhanh, sửa tay, validate không gọi API", async ({ authedPage: page }) => {
    const reqs = trackSummary(page);
    const D = todayVN();
    await openDashboard(page);
    const QUICK = ["7 ngày", "30 ngày", "90 ngày", "12 tháng"];
    const quick = (name: string) => page.getByRole("button", { name, exact: true });
    const expectPressed = async (name: string | null) => {
      for (const b of QUICK) await expect(quick(b)).toHaveAttribute("aria-pressed", b === name ? "true" : "false");
    };
    await expectPressed("30 ngày");

    const steps: { click: () => Promise<void>; from: string; groupBy: string; pressed: string | null }[] = [
      { click: () => quick("7 ngày").click(), from: addDays(D, -6), groupBy: "DAY", pressed: "7 ngày" },
      { click: () => quick("90 ngày").click(), from: addDays(D, -89), groupBy: "DAY", pressed: "90 ngày" },
      { click: () => quick("12 tháng").click(), from: addDays(D, -364), groupBy: "MONTH", pressed: "12 tháng" },
      {
        click: () => page.getByLabel("Từ ngày").fill(addDays(D, -99)),
        from: addDays(D, -99),
        groupBy: "MONTH",
        pressed: null
      }
    ];
    for (const step of steps) {
      const resP = waitSummary(page);
      await step.click();
      const q = paramsOf(await resP);
      expect(q.get("from")).toBe(step.from);
      expect(q.get("to")).toBe(D);
      expect(q.get("groupBy")).toBe(step.groupBy);
      await expectPressed(step.pressed);
      if (step.pressed === "12 tháng") {
        await expect(tile(page, "Doanh thu")).toBeVisible();
        await docShot(page, "04-12-thang");
      }
    }
    await page.waitForLoadState("networkidle");

    const before = reqs.length;
    await page.getByLabel("Từ ngày").fill(addDays(D, 1));
    await expect(page.getByText(MSG.dateOrder, { exact: true })).toBeVisible();
    await page.waitForTimeout(800);
    expect(reqs.length, "from > to thì không gọi API").toBe(before);
    await expect(tile(page, "Doanh thu")).toBeVisible();
    await docShot(page, "05-loi-ngay");

    await page.getByLabel("Đến ngày").fill("");
    await expect(page.getByText("Chọn ngày", { exact: true })).toBeVisible();
    await page.waitForTimeout(800);
    expect(reqs.length, "ô rỗng thì không gọi API").toBe(before);
  });

  test("TC-17 các card phụ và bảng top khớp response", async ({ authedPage: page }) => {
    const { s } = await openDashboard(page);

    const plans = section(page, "Gói đang dùng");
    await expect(plans).toContainText("Tính tại thời điểm xem, không theo khoảng ngày.");
    const total = s.activePlans.totalCustomers;
    await expect(plans).toContainText(`Tổng ${vnNum(total)} khách hàng`);
    const planItems = page.locator('ul[aria-label="Gói đang dùng"] > li');
    await expect(planItems).toHaveCount(3);
    const names = ["Miễn phí", "Pro", "Studio"];
    for (let i = 0; i < 3; i++) {
      const it = s.activePlans.items[i];
      await expect(planItems.nth(i)).toContainText(names[i]);
      await expect(planItems.nth(i)).toContainText(vnNum(it.customers));
      await expect(planItems.nth(i)).toContainText(`(${vnPct(total === 0 ? 0 : it.customers / total)})`);
    }

    const revenue = section(page, "Doanh thu theo gói");
    await expect(revenue).toContainText("Đơn đã thanh toán trong khoảng ngày.");
    const revItems = page.locator('ul[aria-label="Doanh thu theo gói"] > li');
    await expect(revItems).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const p = s.revenueByPlan[i];
      await expect(revItems.nth(i)).toContainText(["Pro", "Studio"][i]);
      await expect(revItems.nth(i)).toContainText(formatVnd(p.revenue));
      await expect(revItems.nth(i)).toContainText(`${vnNum(p.paidOrders)} đơn`);
    }

    const premium = section(page, "Lượt tải Premium");
    await expect(premium).toContainText("Tỉ lệ lượt tải là LUT Premium trong khoảng ngày.");
    await expect(premium).toContainText(vnPct(s.summary.premiumRatio));
    await expect(premium).toContainText(
      `${vnNum(s.summary.premiumDownloads)} / ${vnNum(s.summary.downloads)} lượt tải là LUT Premium`
    );
    await expect(premium).toContainText(`Premium: ${vnNum(s.summary.premiumDownloads)}`);
    await expect(premium).toContainText(`Thường: ${vnNum(s.summary.downloads - s.summary.premiumDownloads)}`);

    const top = section(page, "Top 10 LUT tải nhiều");
    await expect(top).toContainText("Xếp theo số lượt tải trong khoảng ngày.");
    const table = page.getByRole("table", { name: "Top LUT tải nhiều" });
    await expect(table.locator("thead")).toContainText(/#\s*LUT\s*Tác giả\s*Loại\s*Lượt tải/);
    const rows = table.locator("tbody tr");
    expect(s.topLuts.length).toBeGreaterThan(0);
    await expect(rows).toHaveCount(s.topLuts.length);
    for (let i = 0; i < s.topLuts.length; i++) {
      const t = s.topLuts[i];
      const cells = rows.nth(i).locator("td");
      await expect(cells.nth(0)).toHaveText(String(i + 1));
      await expect(cells.nth(1)).toContainText(t.title);
      await expect(cells.nth(1).getByRole("link", { name: t.title })).toHaveAttribute("href", `/admin/luts/${t.id}`);
      if (t.status === "HIDDEN") await expect(cells.nth(1)).toContainText("Đã ẩn");
      await expect(cells.nth(2)).toContainText(t.creatorName);
      if (t.isPremium === 1) await expect(cells.nth(3).locator('[data-slot="badge"]')).toHaveText("Premium");
      else await expect(cells.nth(3)).toHaveText("Thường");
      await expect(cells.nth(4)).toHaveText(vnNum(t.downloads));
    }
    await top.scrollIntoViewIfNeeded();
    await docShot(page, "06-top-lut");
  });

  test("TC-18 trạng thái rỗng: câu rỗng từng card, 0đ, \"Kỳ trước: 0\"", async ({ authedPage: page }) => {
    const D = todayVN();
    await page.route("**/api/dashboard/summary*", (route) =>
      route.fulfill({ json: { code: 200, message: "OK", result: emptySummary(D) } })
    );
    await openDashboard(page);
    await expect(section(page, "Diễn biến")).toContainText("Chưa có dữ liệu trong khoảng này.");
    await expect(section(page, "Gói đang dùng")).toContainText("Chưa có khách hàng nào.");
    await expect(section(page, "Doanh thu theo gói")).toContainText("Chưa có đơn thanh toán nào trong khoảng này.");
    await expect(section(page, "Lượt tải Premium")).toContainText("Chưa có lượt tải nào trong khoảng này.");
    await expect(section(page, "Top 10 LUT tải nhiều")).toContainText("Chưa có lượt tải nào trong khoảng này.");
    await expect(tile(page, "Doanh thu")).toContainText("0đ");
    for (const t of TILES) await expect(tile(page, t.title)).toContainText("Kỳ trước: 0");
    await docShot(page, "07-rong");
  });

  test("TC-19 lỗi 5xx: \"Không tải được số liệu\", bộ lọc vẫn hiện, \"Thử lại\"", async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    const pattern = "**/api/dashboard/summary*";
    await page.route(pattern, (route) =>
      route.fulfill({
        status: 500,
        json: { path: "/api/dashboard/summary", code: 500, errorCode: "INTERNAL_SERVER_ERROR", message: "Lỗi máy chủ" }
      })
    );
    await openAdmin(page);
    // Query mặc định thử lại vài lần trước khi báo lỗi
    await expect(page.getByText("Không tải được số liệu", { exact: true })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
    await expect(page.getByLabel("Từ ngày")).toBeVisible();
    await docShot(page, "08-loi-tai");

    await page.unroute(pattern);
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(tile(page, "Doanh thu")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Không tải được số liệu", { exact: true })).toHaveCount(0);
  });

  test("TC-20 không có quyền: noaccess và khách thấy trang chào, không gọi summary", async ({ browser, request }) => {
    const customer = await newCustomer(request);
    const accounts = [ACCOUNTS.noaccess, { email: customer.email, password: PASSWORD }];
    for (const [i, account] of accounts.entries()) {
      const context = await browser.newContext({ timezoneId: "Asia/Ho_Chi_Minh" });
      try {
        const page = await context.newPage();
        const reqs = trackSummary(page);
        await signInAs(page, account);
        await openAdmin(page);
        await expect(page.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible();
        await expect(page.locator('[data-slot="card-title"]').filter({ hasText: /^Tài khoản$/ })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(500);
        await expect(tile(page, "Doanh thu")).toHaveCount(0);
        expect(reqs.length, `${account.email}: không gọi dashboard/summary`).toBe(0);
        if (i === 0) await docShot(page, "09-khong-quyen");
      } finally {
        await context.close();
      }
    }
  });

  test("TC-21 role chỉ VIEW DASHBOARD: thấy số liệu, tên LUT không phải link", async ({ browser, request }) => {
    await setNoaccessDashboard(request, ["VIEW"]);
    const context = await browser.newContext({ timezoneId: "Asia/Ho_Chi_Minh" });
    try {
      const page = await context.newPage();
      await signInAs(page, ACCOUNTS.noaccess);
      await openDashboard(page);
      for (const t of TILES) await expect(tile(page, t.title)).toBeVisible();
      const table = page.getByRole("table", { name: "Top LUT tải nhiều" });
      await expect(table).toBeVisible();
      await expect(table.locator("tbody tr").first()).toBeVisible();
      await expect(table.locator("tbody a")).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Bảng số liệu|Kinh doanh/ })).toHaveCount(0);
    } finally {
      await context.close();
      await setNoaccessDashboard(request, []);
    }
  });

  test("TC-22 điện thoại 390×844: không tràn ngang, ô số 2 cột, bảng cuộn trong khung", async ({
    authedPage: page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDashboard(page);
    await page.waitForLoadState("networkidle");
    expect(await findHorizontalOverflow(page)).toEqual([]);

    const box = async (title: string) => (await tile(page, title).boundingBox())!;
    const [rev, orders, fresh] = [await box("Doanh thu"), await box("Đơn đã thanh toán"), await box("Khách mới")];
    expect(Math.abs(rev.y - orders.y), "Doanh thu và Đơn đã thanh toán cùng hàng").toBeLessThan(2);
    expect(fresh.y, "Khách mới ở hàng dưới").toBeGreaterThan(rev.y + rev.height - 2);

    await section(page, "Diễn biến").getByRole("button", { name: "Xem bảng số liệu" }).click();
    await expect(page.getByRole("table", { name: "Bảng số liệu theo kỳ" })).toBeVisible();
    expect(await findHorizontalOverflow(page)).toEqual([]);

    const scroller = await page.getByRole("table", { name: "Top LUT tải nhiều" }).evaluate((t) => {
      for (let el = t.parentElement; el && el !== document.body; el = el.parentElement) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll") return { found: true, sw: el.scrollWidth, cw: el.clientWidth };
      }
      return { found: false, sw: 0, cw: 0 };
    });
    expect(scroller.found, "bảng top nằm trong khung cuộn ngang").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await docShot(page, "10-dien-thoai");
  });
});
