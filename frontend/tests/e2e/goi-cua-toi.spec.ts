import type { APIRequestContext, APIResponse, Locator, Page } from "@playwright/test";
import { API_URL, docShot, expect, test } from "./support/fixtures";
import { newEmail, openShop } from "./support/shop";

/**
 * Nghiệm thu plan/goi-cua-toi.md (TC-01 → TC-17 api, TC-24 → TC-35 e2e; TC-18 → TC-23 là JUnit).
 * Cần backend :9500 profile local (có order/mock-pay), khoá payOS thật trong backend/.env.
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/goi-cua-toi.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/goi-cua-toi.spec.ts --headed --workers=1
 * order/create gọi payOS thật (tạo link không mất tiền); đơn PENDING tạo ra được huỷ lại cuối test.
 */

const PASSWORD = "matkhau123";

// ───────────────────────── tiện ích ─────────────────────────

const url = (p: string) => `${API_URL}/${p}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  return (await res.json()).result as T;
}

async function fail(res: APIResponse, status: number, message: string, errorCode?: string) {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(status);
  const body = await res.json();
  expect(body.message).toBe(message);
  if (errorCode) expect(body.errorCode).toBe(errorCode);
  return body;
}

// ─── ngày (giờ máy chủ Asia/Ho_Chi_Minh; cộng tháng như LocalDate.plusMonths) ───

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
}
function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = total % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ty, tm, Math.min(d, last))).toISOString().slice(0, 10);
}
function addDays(iso: string, n: number): string {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
/** "2027-11-10" → "10/11/2027" */
const vnDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

// ─── khách hàng, đơn, gói ───

type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };
type Order = {
  code: string;
  planCode: string;
  planName: string;
  cycle: "MONTH" | "YEAR";
  amount: number;
  status: "PENDING" | "PAID" | "CANCELLED" | "EXPIRED";
  checkoutUrl?: string;
  sourceLutId?: number;
  sourceLutSlug?: string;
  sourceLutTitle?: string;
  createdTime: string;
  paidTime?: string;
};
type OrderPage = { total: number; page: number; items: Order[] };
type Created = { code: string; amount: number; checkoutUrl: string };
type Sub = {
  planCode: string;
  planName: string;
  cycle?: "MONTH" | "YEAR";
  startDate?: string;
  endDate?: string;
  autoRenew?: number;
};
type Me = { id: number; name: string; email: string; plan: string; planExpiresAt?: string; planAutoRenew?: number };

async function newCustomer(request: APIRequestContext, name = "Khách E2E"): Promise<Customer> {
  const email = newEmail();
  const res = await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } });
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(res);
  return { ...t, email, name };
}

const createOrder = async (request: APIRequestContext, c: Customer, data: Record<string, unknown>) =>
  ok<Created>(await request.post(url("order/create"), { data, headers: bearer(c.token) }));
const cancelOrder = (request: APIRequestContext, c: Customer, code: string) =>
  request.post(url(`order/cancel/${code}`), { headers: bearer(c.token) });
const mockPay = async (request: APIRequestContext, c: Customer, code: string) =>
  ok<Order>(await request.post(url(`order/mock-pay/${code}`), { headers: bearer(c.token) }));
const me = async (request: APIRequestContext, c: Customer) =>
  ok<Me>(await request.get(url("account/me"), { headers: bearer(c.token) }));

const myListRes = (request: APIRequestContext, c: Customer, params?: Record<string, number>) =>
  request.get(url("order/my-list"), { params, headers: bearer(c.token) });
const myList = async (request: APIRequestContext, c: Customer, params?: Record<string, number>) =>
  ok<OrderPage>(await myListRes(request, c, params));
const subMyRes = (request: APIRequestContext, c: Customer) =>
  request.get(url("subscription/my"), { headers: bearer(c.token) });
const subMy = async (request: APIRequestContext, c: Customer) => ok<Sub>(await subMyRes(request, c));
const cancelSubRes = (request: APIRequestContext, c: Customer) =>
  request.post(url("subscription/cancel"), { data: {}, headers: bearer(c.token) });

/** Khách mới đã có gói (tạo đơn qua payOS thật rồi mock-pay). Trả kèm mã đơn đã trả. */
async function customerWithPlan(request: APIRequestContext, planCode: string, cycle: "MONTH" | "YEAR", name?: string) {
  const c = await newCustomer(request, name);
  const o = await createOrder(request, c, { planCode, cycle });
  await mockPay(request, c, o.code);
  return { c, paidCode: o.code };
}

/** TC-03: khách Pro YEAR (đơn A PAID) rồi tạo thêm đơn B Studio MONTH (PENDING). */
async function twoOrders(request: APIRequestContext, name?: string) {
  const { c, paidCode } = await customerWithPlan(request, "pro", "YEAR", name);
  const pending = await createOrder(request, c, { planCode: "studio", cycle: "MONTH" });
  return { c, a: paidCode, b: pending.code };
}

let kodakId: number | undefined;
async function kodak400Id(request: APIRequestContext) {
  if (kodakId === undefined) {
    const lut = await ok<{ id: number }>(await request.get(url("lut/public/get"), { params: { slug: "kodak-400" } }));
    kodakId = lut.id;
  }
  return kodakId;
}

const FORBIDDEN_ORDER_KEYS = ["id", "userId", "planId", "payosOrderCode", "webhookPayload", "planExpiresAt"];
const FORBIDDEN_SUB_KEYS = ["id", "userId", "planId", "orderId", "status", "activeUserId", "createdTime", "updatedTime"];

// ─── giao diện ───

const PAGE_PATH = "/goi-cua-toi";
const main = (page: Page) => page.locator("#shop-main");
const accountButton = (page: Page, name: string) => page.getByRole("button", { name: `Tài khoản ${name}` });
const currentPlan = (page: Page) => page.getByRole("region", { name: "Gói hiện tại" });
const history = (page: Page) => page.getByRole("region", { name: "Lịch sử đơn hàng" });
/** Dòng dữ liệu của bảng lịch sử (bỏ dòng tiêu đề). */
const dataRows = (page: Page) => history(page).getByRole("row").filter({ has: page.getByRole("cell") });
const cancelDialog = (page: Page) => page.getByRole("alertdialog", { name: "Huỷ gói Pro?" });

async function openMyPlan(page: Page, c?: Customer) {
  await openShop(page, PAGE_PATH, { ...(c ? { tokens: c } : {}), ready: "#shop-main h1" });
}

async function fillLogin(dialog: Locator, c: Customer) {
  await dialog.getByLabel("Email").fill(c.email);
  await dialog.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

/** Ghi đè một phần `result` của response thật. */
async function patchResult(page: Page, pattern: string, patch: () => Record<string, unknown>) {
  await page.route(pattern, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body.result, patch());
    await route.fulfill({ response: res, json: body });
  });
}

function fakeOrder(i: number): Order {
  return {
    code: `DB2611${String(i).padStart(6, "0")}`,
    planCode: "pro",
    planName: "Pro",
    cycle: "MONTH",
    amount: 99000,
    status: "CANCELLED",
    createdTime: `2026-11-${String(1 + (i % 13)).padStart(2, "0")}T09:00:00`
  };
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-01 my-list không token → 401", async ({ request }) => {
    await fail(await request.get(url("order/my-list")), 401, "Chưa đăng nhập");
  });

  test("TC-02 my-list khách mới rỗng", async ({ request }) => {
    const c = await newCustomer(request);
    const r = await myList(request, c);
    expect(r).toMatchObject({ total: 0, page: 1, items: [] });
  });

  test("TC-03 my-list thứ tự mới nhất trước, checkoutUrl chỉ ở đơn PENDING, không lộ khoá nội bộ", async ({
    request
  }) => {
    const { c, a, b } = await twoOrders(request);
    try {
      const r = await myList(request, c);
      expect(r.total).toBe(2);
      expect(r.page).toBe(1);
      expect(r.items.map((o) => o.code)).toEqual([b, a]);
      const [pending, paid] = r.items;
      expect(pending).toMatchObject({ code: b, planCode: "studio", planName: "Studio", cycle: "MONTH", status: "PENDING" });
      expect(pending.checkoutUrl).toMatch(/^https:\/\//);
      expect(pending).not.toHaveProperty("paidTime");
      expect(paid).toMatchObject({ code: a, planCode: "pro", planName: "Pro", cycle: "YEAR", amount: 948000, status: "PAID" });
      expect(paid.paidTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
      expect(paid).not.toHaveProperty("checkoutUrl");
      for (const o of r.items) {
        for (const k of ["planCode", "planName", "cycle", "amount", "createdTime"]) expect(o).toHaveProperty(k);
        expect(o.createdTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
        for (const k of FORBIDDEN_ORDER_KEYS) expect(o).not.toHaveProperty(k);
      }
    } finally {
      await cancelOrder(request, c, b);
    }
  });

  test("TC-04 my-list chỉ đơn của chính mình", async ({ request }) => {
    const x = await newCustomer(request, "Khách X");
    const y = await newCustomer(request, "Khách Y");
    const ox = await createOrder(request, x, { planCode: "pro", cycle: "MONTH" });
    const oy = await createOrder(request, y, { planCode: "pro", cycle: "MONTH" });
    try {
      const r = await myList(request, y);
      expect(r.total).toBe(1);
      expect(r.items.map((o) => o.code)).toEqual([oy.code]);
      expect(r.items.map((o) => o.code)).not.toContain(ox.code);
    } finally {
      await cancelOrder(request, x, ox.code);
      await cancelOrder(request, y, oy.code);
    }
  });

  test("TC-05 my-list phân trang và chuẩn hoá tham số", async ({ request }) => {
    const { c, a, b } = await twoOrders(request);
    try {
      const p2 = await myList(request, c, { page: 2, limit: 1 });
      expect(p2.page).toBe(2);
      expect(p2.total).toBe(2);
      expect(p2.items.map((o) => o.code)).toEqual([a]);

      const norm = await myList(request, c, { page: 0, limit: 500 });
      expect(norm.page).toBe(1);
      expect(norm.total).toBe(2);
      expect(norm.items).toHaveLength(2);
    } finally {
      await cancelOrder(request, c, b);
    }
  });

  test("TC-06 my-list đơn huỷ không có checkoutUrl / paidTime", async ({ request }) => {
    const c = await newCustomer(request);
    const o = await createOrder(request, c, { planCode: "pro", cycle: "MONTH" });
    await ok(await cancelOrder(request, c, o.code));
    const r = await myList(request, c);
    expect(r.total).toBe(1);
    expect(r.items[0]).toMatchObject({ code: o.code, status: "CANCELLED" });
    expect(r.items[0]).not.toHaveProperty("checkoutUrl");
    expect(r.items[0]).not.toHaveProperty("paidTime");
  });

  test("TC-07 subscription/my không token → 401", async ({ request }) => {
    await fail(await request.get(url("subscription/my")), 401, "Chưa đăng nhập");
  });

  test("TC-08 subscription/my gói Miễn phí", async ({ request }) => {
    const c = await newCustomer(request);
    expect(await subMy(request, c)).toEqual({ planCode: "free", planName: "Miễn phí" });
  });

  test("TC-09 subscription/my gói Pro theo năm", async ({ request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR");
    const s = await subMy(request, c);
    const today = todayIso();
    expect(s).toEqual({
      planCode: "pro",
      planName: "Pro",
      cycle: "YEAR",
      startDate: today,
      endDate: addMonths(today, 12),
      autoRenew: 1
    });
    expect((await me(request, c)).planExpiresAt).toBe(s.endDate);
    for (const k of FORBIDDEN_SUB_KEYS) expect(s).not.toHaveProperty(k);
  });

  test("TC-10 account/me có planAutoRenew khi có gói", async ({ request }) => {
    const free = await newCustomer(request);
    const freeMe = await me(request, free);
    expect(freeMe.plan).toBe("free");
    expect(freeMe).not.toHaveProperty("planAutoRenew");

    const { c } = await customerWithPlan(request, "pro", "MONTH");
    const proMe = await me(request, c);
    expect(proMe.plan).toBe("pro");
    expect(proMe.planAutoRenew).toBe(1);
  });

  test("TC-11 huỷ gói không token → 401", async ({ request }) => {
    await fail(await request.post(url("subscription/cancel"), { data: {} }), 401, "Chưa đăng nhập");
  });

  test("TC-12 huỷ gói khi đang Miễn phí → NO_ACTIVE_PLAN", async ({ request }) => {
    const c = await newCustomer(request);
    await fail(await cancelSubRes(request, c), 400, "Bạn chưa có gói trả phí nào để huỷ", "NO_ACTIVE_PLAN");
  });

  test("TC-13, TC-14 huỷ gói tắt tự gia hạn, giữ ngày; huỷ lặp lại trả như cũ", async ({ request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR");
    const before = await subMy(request, c);
    const beforeMe = await me(request, c);

    const first = await ok<Sub>(await cancelSubRes(request, c));
    expect(first).toEqual({ ...before, autoRenew: 0 });
    for (const k of FORBIDDEN_SUB_KEYS) expect(first).not.toHaveProperty(k);

    const after = await me(request, c);
    expect(after.plan).toBe("pro");
    expect(after.planExpiresAt).toBe(beforeMe.planExpiresAt);
    expect(after.planAutoRenew).toBe(0);
    expect(await subMy(request, c)).toEqual({ ...before, autoRenew: 0 });

    // TC-14
    const second = await ok<Sub>(await cancelSubRes(request, c));
    expect(second).toEqual(first);
  });

  test("TC-15 đã huỷ gói vẫn tải được LUT Premium", async ({ request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH");
    await ok(await cancelSubRes(request, c));
    const lutId = await kodak400Id(request);
    const r = await ok<{ url: string }>(
      await request.post(url("lut/download"), { data: { lutId }, headers: bearer(c.token) })
    );
    expect(r.url).toBeTruthy();
  });

  test("TC-16 gia hạn sau khi huỷ bật lại tự gia hạn", async ({ request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR");
    const cancelled = await ok<Sub>(await cancelSubRes(request, c));
    const o = await createOrder(request, c, { planCode: "pro", cycle: "MONTH" });
    await mockPay(request, c, o.code);
    const s = await subMy(request, c);
    expect(s).toMatchObject({ planCode: "pro", autoRenew: 1, endDate: addMonths(cancelled.endDate!, 1) });
    expect((await me(request, c)).planAutoRenew).toBe(1);
  });

  test("TC-17 nâng cấp lên Studio sau khi huỷ", async ({ request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH");
    await ok(await cancelSubRes(request, c));
    const o = await createOrder(request, c, { planCode: "studio", cycle: "MONTH" });
    await mockPay(request, c, o.code);
    expect(await subMy(request, c)).toMatchObject({ planCode: "studio", planName: "Studio", autoRenew: 1 });
    expect((await me(request, c)).planAutoRenew).toBe(1);
  });
});

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện", () => {
  test("TC-24 menu tài khoản → trang Gói của tôi", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR", "Khách Gói Của Tôi");
    // Ảnh banner /luts lấy từ picsum.photos (host ngoài) có lúc treo → networkidle không đạt; chặn để test không phụ thuộc mạng ngoài
    await page.route("https://picsum.photos/**", (r) => r.abort());
    await openShop(page, "/luts", { tokens: c });
    await accountButton(page, c.name).click();
    await page.getByRole("menuitem", { name: "Gói của tôi" }).click();
    await expect(page).toHaveURL(/\/goi-cua-toi/);
    await expect(main(page).getByRole("heading", { level: 1, name: "Gói của tôi" })).toBeVisible();
    await expect(main(page).getByText("Quản lý gói đang dùng và xem lại các đơn đã mua.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Gói hiện tại" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Lịch sử đơn hàng" })).toBeVisible();
    await expect(page).toHaveTitle("Gói của tôi | DownBeat");
  });

  test("TC-25 chưa đăng nhập: lời mời đăng nhập, đăng nhập xong ở lại trang", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Đăng Nhập");
    let apiCalls = 0;
    page.on("request", (r) => {
      if (/\/api\/(order\/my-list|subscription\/my)/.test(r.url())) apiCalls++;
    });
    await openMyPlan(page);
    await expect(main(page).getByRole("heading", { level: 1, name: "Đăng nhập để xem gói của bạn" })).toBeVisible();
    await expect(main(page).getByText("Gói đang dùng và lịch sử mua gói gắn với tài khoản của bạn.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Tạo tài khoản" })).toBeVisible();
    expect(apiCalls).toBe(0);
    await docShot(page, "01-moi-dang-nhap");

    await main(page).getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await fillLogin(page.getByRole("dialog", { name: "Đăng nhập" }), c);
    await expect(main(page).getByRole("heading", { level: 1, name: "Gói của tôi" })).toBeVisible();
    await expect(page).toHaveURL(/\/goi-cua-toi/);
  });

  test("TC-26 khách Miễn phí", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openMyPlan(page, c);
    const card = currentPlan(page);
    await expect(card.getByText("Gói Miễn phí")).toBeVisible();
    await expect(
      card.getByText("Bạn đang tải được mọi LUT miễn phí. Nâng cấp để tải toàn bộ LUT Premium.")
    ).toBeVisible();
    await expect(card.getByRole("button", { name: "Huỷ gói" })).toHaveCount(0);
    await expect(history(page).getByText("Bạn chưa có đơn hàng nào.")).toBeVisible();
    await docShot(page, "02-goi-mien-phi");
    await card.getByRole("link", { name: "Xem bảng giá" }).or(card.getByRole("button", { name: "Xem bảng giá" })).click();
    await expect(page).toHaveURL(/\/pricing/);
  });

  test("TC-27 thẻ gói Pro theo năm", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR", "Khách Pro Năm");
    const today = todayIso();
    const end = addMonths(today, 12);
    await openMyPlan(page, c);
    const card = currentPlan(page);
    await expect(card.getByText("Gói Pro", { exact: true })).toBeVisible();
    await expect(card.getByText("Đang dùng", { exact: true })).toBeVisible();
    await expect(card).toContainText("Chu kỳ");
    await expect(card).toContainText("Theo năm");
    await expect(card).toContainText("Bắt đầu");
    await expect(card.getByText(vnDate(today), { exact: true })).toBeVisible();
    await expect(card).toContainText("Hết hạn");
    await expect(card.getByText(vnDate(end), { exact: true })).toBeVisible();
    await expect(card).toContainText("Còn lại");
    await expect(card.getByText(`${daysBetween(today, end)} ngày`, { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Gia hạn gói Pro" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Nâng cấp lên Studio" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Huỷ gói" })).toBeVisible();
    await docShot(page, "03-goi-pro");
  });

  test("TC-28 lịch sử đơn hàng", async ({ page, request }) => {
    const { c, a, b } = await twoOrders(request, "Khách Lịch Sử");
    try {
      await openMyPlan(page, c);
      const rows = dataRows(page);
      await expect(rows).toHaveCount(2);
      const first = rows.nth(0);
      await expect(first).toContainText(b);
      await expect(first.getByText("Chờ thanh toán")).toBeVisible();
      await expect(first.getByRole("link", { name: "Tiếp tục thanh toán" })).toHaveAttribute("href", /^https:\/\//);

      const second = rows.nth(1);
      await expect(second).toContainText("Pro · Theo năm");
      await expect(second).toContainText("948.000đ");
      await expect(second.getByText("Đã thanh toán")).toBeVisible();
      await expect(second.getByRole("link", { name: "Tiếp tục thanh toán" })).toHaveCount(0);
      // Ngày tạo + ngày thanh toán đều dạng dd/MM/yyyy HH:mm, không có "—"
      await expect(second.getByText(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)).toHaveCount(2);
      await expect(second).not.toContainText("—");
      await docShot(page, "04-lich-su-don-hang");

      await second.getByRole("link", { name: a }).click();
      await expect(page).toHaveURL(new RegExp(`/thanh-toan/ket-qua/${a}`));
      await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();
    } finally {
      await cancelOrder(request, c, b);
    }
  });

  test("TC-29 huỷ gói — bấm Giữ gói", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH", "Khách Giữ Gói");
    let cancelCalls = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/subscription/cancel")) cancelCalls++;
    });
    await openMyPlan(page, c);
    const card = currentPlan(page);
    await card.getByRole("button", { name: "Huỷ gói" }).click();
    const d = cancelDialog(page);
    await expect(d).toBeVisible();
    await d.getByRole("button", { name: "Giữ gói" }).click();
    await expect(d).toBeHidden();
    await expect(card.getByText("Đang dùng", { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Huỷ gói" })).toBeVisible();
    expect(cancelCalls).toBe(0);
  });

  test("TC-30 huỷ gói thành công", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR", "Khách Huỷ Gói");
    const end = vnDate(addMonths(todayIso(), 12));
    await openMyPlan(page, c);
    const card = currentPlan(page);
    await card.getByRole("button", { name: "Huỷ gói" }).click();
    const d = cancelDialog(page);
    await expect(d).toContainText(
      `Bạn vẫn dùng gói Pro đến hết ngày ${end}. Sau ngày này tài khoản trở về gói Miễn phí. Số tiền đã thanh toán không được hoàn lại.`
    );
    await expect(d).toContainText(`đến hết ngày ${end}`);
    await expect(d).toContainText("không được hoàn lại");
    await docShot(page, "05-hop-thoai-huy-goi");
    await d.getByRole("button", { name: "Huỷ gói" }).click();

    await expect(page.getByText(`Đã huỷ gói Pro. Bạn vẫn dùng được đến ${end}.`)).toBeVisible();
    await expect(d).toBeHidden();
    await expect(card.getByText("Đã huỷ", { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Huỷ gói" })).toHaveCount(0);
    const notice = `Gói Pro vẫn dùng được đến hết ngày ${end}. Sau đó tài khoản trở về gói Miễn phí.`;
    await expect(card.getByText(notice)).toBeVisible();
    await expect(card.getByRole("button", { name: "Gia hạn gói Pro" })).toBeVisible();
    await docShot(page, "06-da-huy-goi");

    await accountButton(page, c.name).click();
    const menu = page.getByRole("menu");
    await expect(menu).toContainText(`Dùng đến ${end}`);
    await expect(menu).toContainText("Đã huỷ gia hạn");
    await expect(menu).not.toContainText(`Hết hạn ${end}`);
    await docShot(page, "07-menu-da-huy");
    await page.keyboard.press("Escape");

    await page.reload();
    await expect(currentPlan(page).getByText("Đã huỷ", { exact: true })).toBeVisible();
    await expect(currentPlan(page).getByText(notice)).toBeVisible();
  });

  test("TC-31 gia hạn / nâng cấp từ trang mở hộp thoại mua gói", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "YEAR", "Khách Gia Hạn");
    await openMyPlan(page, c);
    const card = currentPlan(page);
    await card.getByRole("button", { name: "Gia hạn gói Pro" }).click();
    const renew = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(renew).toBeVisible();
    await expect(renew.getByText("Theo năm (12 tháng)")).toBeVisible();
    await docShot(page, "08-gia-han-tu-trang");
    await page.keyboard.press("Escape");
    await expect(renew).toBeHidden();

    await card.getByRole("button", { name: "Nâng cấp lên Studio" }).click();
    await expect(page.getByRole("dialog", { name: "Mua gói Studio" })).toBeVisible();
  });

  test("TC-32 nhắc gia hạn ẩn khi đã huỷ gói", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH", "Khách Sắp Hết");
    const soon = addDays(todayIso(), 2);
    let autoRenew = 1;
    await patchResult(page, "**/api/account/me", () => ({ planExpiresAt: soon, planAutoRenew: autoRenew }));
    await patchResult(page, "**/api/subscription/my", () => ({ endDate: soon, autoRenew }));
    const reminder = "Gói Pro hết hạn sau 2 ngày. Gia hạn để không gián đoạn việc tải LUT Premium.";
    const pricingReminder = `Gói Pro của bạn hết hạn ngày ${vnDate(soon)}. Gia hạn để không gián đoạn việc tải LUT Premium.`;

    // Lần 1: autoRenew = 1 → có nhắc
    await openMyPlan(page, c);
    await expect(currentPlan(page).getByRole("status").filter({ hasText: reminder })).toBeVisible();
    await docShot(page, "09-nhac-gia-han");
    await accountButton(page, c.name).click();
    let menu = page.getByRole("menu");
    await expect(menu).toContainText("Còn 2 ngày");
    await expect(menu.getByRole("menuitem", { name: "Gia hạn gói" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/pricing");
    await expect(page.locator("#plan-pro")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: pricingReminder })).toBeVisible();

    // Lần 2: autoRenew = 0 → không nhắc
    autoRenew = 0;
    await page.goto(PAGE_PATH);
    const card = currentPlan(page);
    await expect(card.getByText("Đã huỷ", { exact: true })).toBeVisible();
    await expect(page.getByText(reminder)).toHaveCount(0);
    await accountButton(page, c.name).click();
    menu = page.getByRole("menu");
    await expect(menu).toContainText("Đã huỷ gia hạn");
    await expect(menu).not.toContainText("Còn 2 ngày");
    await expect(menu.getByRole("menuitem", { name: "Gia hạn gói" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/pricing");
    await expect(page.locator("#plan-pro")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(pricingReminder)).toHaveCount(0);
  });

  test("TC-33 phân trang lịch sử, trang lưu trên URL", async ({ page, request }) => {
    const c = await newCustomer(request);
    const all = Array.from({ length: 11 }, (_, i) => fakeOrder(i + 1));
    await page.route("**/api/order/my-list**", async (route) => {
      const p = Number(new URL(route.request().url()).searchParams.get("page") ?? "1");
      const items = p === 2 ? all.slice(10) : all.slice(0, 10);
      await route.fulfill({ json: { code: 200, message: "OK", result: { total: 11, page: p, items } } });
    });
    await openMyPlan(page, c);
    const h = history(page);
    await expect(dataRows(page)).toHaveCount(10);
    await expect(h.getByText("Trang 1 / 2")).toBeVisible();
    await expect(h.getByRole("button", { name: "Trang trước" })).toBeDisabled();
    await docShot(page, "10-phan-trang");

    await h.getByRole("button", { name: "Trang sau" }).click();
    await expect(dataRows(page)).toHaveCount(1);
    await expect(h.getByText("Trang 2 / 2")).toBeVisible();
    await expect(page).toHaveURL(/[?&]trang=2/);
    await expect(h.getByRole("button", { name: "Trang sau" })).toBeDisabled();

    await page.reload();
    await expect(dataRows(page)).toHaveCount(1);
    await expect(history(page).getByText("Trang 2 / 2")).toBeVisible();

    await history(page).getByRole("button", { name: "Trang trước" }).click();
    await expect(dataRows(page)).toHaveCount(10);
    await expect(history(page).getByText("Trang 1 / 2")).toBeVisible();
  });

  test("TC-34 lỗi tải lịch sử không làm hỏng khối gói", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH", "Khách Lỗi Tải");
    await page.route("**/api/order/my-list**", (route) =>
      route.fulfill({
        status: 500,
        json: { path: "/api/order/my-list", code: 500, errorCode: "INTERNAL_ERROR", message: "Lỗi hệ thống" }
      })
    );
    await openMyPlan(page, c);
    const h = history(page);
    await expect(h.getByText("Không tải được lịch sử đơn hàng")).toBeVisible({ timeout: 15_000 });
    await expect(h.getByRole("button", { name: "Thử lại" })).toBeVisible();
    await expect(currentPlan(page).getByText("Gói Pro", { exact: true })).toBeVisible();
    await expect(currentPlan(page).getByRole("button", { name: "Huỷ gói" })).toBeVisible();
    await docShot(page, "11-loi-tai-lich-su");
  });

  test("TC-35 lỗi huỷ gói hiện nguyên văn, hộp thoại giữ nguyên", async ({ page, request }) => {
    const { c } = await customerWithPlan(request, "pro", "MONTH", "Khách Lỗi Huỷ");
    await page.route("**/api/subscription/cancel", (route) =>
      route.fulfill({
        status: 400,
        json: {
          path: "/api/subscription/cancel",
          code: 400,
          errorCode: "NO_ACTIVE_PLAN",
          message: "Bạn chưa có gói trả phí nào để huỷ"
        }
      })
    );
    await openMyPlan(page, c);
    await currentPlan(page).getByRole("button", { name: "Huỷ gói" }).click();
    const d = cancelDialog(page);
    await d.getByRole("button", { name: "Huỷ gói" }).click();
    await expect(page.getByText("Bạn chưa có gói trả phí nào để huỷ")).toBeVisible();
    await expect(d).toBeVisible();
  });
});
