import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { API_URL, AUTH_KEY, docShot, expect, test } from "./support/fixtures";
import { sql } from "./support/db";
import { newEmail, openShop } from "./support/shop";

/**
 * Nghiệm thu plan/goi-thanh-toan.md (TC-16 → TC-44; TC-01 → TC-15 là JUnit).
 * Cần backend :9500 đã áp V7, profile local (có order/mock-pay), khoá payOS thật trong backend/.env.
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/goi-thanh-toan.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/goi-thanh-toan.spec.ts --headed --workers=1
 *
 * Webhook: spec đọc PAYOS_CHECKSUM_KEY từ backend/.env (chỉ phía Node) và tự ký bằng crypto của Node,
 * một bản cài đặt độc lập với Java → kiểm chéo cách ký của backend (plan §9).
 * order/create gọi payOS thật (tạo link không mất tiền); mỗi lần chạy để lại vài khách e2e-*@downbeat.local.
 */

const PASSWORD = "matkhau123";
const PRO = { code: "pro", name: "Pro", month: 99000, yearMonthly: 79000 };
const STUDIO = { code: "studio", name: "Studio", month: 249000, yearMonthly: 199000 };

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

function readEnv(key: string): string {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../backend/.env");
  const line = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(`${key}=`));
  const value = line?.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") ?? "";
  expect(value, `${key} chưa có trong backend/.env`).not.toBe("");
  return value;
}

/** Giá trị theo luật ký payOS: null / "null" / "undefined" → rỗng; mảng / object → JSON có khoá con sắp xếp. */
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, sortDeep((v as Record<string, unknown>)[k])])
    );
  }
  return v;
}
function signValue(v: unknown): string {
  if (v === null || v === undefined || v === "null" || v === "undefined") return "";
  if (typeof v === "object") return JSON.stringify(sortDeep(v));
  return String(v);
}
function signData(data: Record<string, unknown>, key: string): string {
  const raw = Object.keys(data)
    .sort()
    .map((k) => `${k}=${signValue(data[k])}`)
    .join("&");
  return crypto.createHmac("sha256", key).update(raw).digest("hex");
}

let checksumKey: string | undefined;
const checksum = () => (checksumKey ??= readEnv("PAYOS_CHECKSUM_KEY"));

type WebhookOpts = { code?: string; success?: boolean; dataCode?: string; reference?: string };

function webhookBody(orderCode: number, amount: number, opts: WebhookOpts = {}) {
  const data: Record<string, unknown> = {
    orderCode,
    amount,
    description: "DownBeat",
    accountNumber: "12345678",
    reference: opts.reference ?? `FT${orderCode}`,
    transactionDateTime: "2026-11-10 10:15:30",
    currency: "VND",
    paymentLinkId: "e2e-link",
    code: opts.dataCode ?? "00",
    desc: "success",
    counterAccountBankId: "",
    counterAccountBankName: "",
    counterAccountName: null,
    counterAccountNumber: null,
    virtualAccountName: "",
    virtualAccountNumber: ""
  };
  return {
    code: opts.code ?? "00",
    desc: opts.code && opts.code !== "00" ? "failed" : "success",
    success: opts.success ?? true,
    data,
    signature: signData(data, checksum())
  };
}

const postWebhook = (request: APIRequestContext, body: unknown) =>
  request.post(url("payment/payos/webhook"), { data: body });

const payosCode = (code: string) => Number(code.substring(2));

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
/** "2027-11-10" → "10/11/2027" (plan §6: toLocaleDateString("vi-VN")) */
const vnDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

// ─── khách hàng, đơn ───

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
  planExpiresAt?: string;
};
type Created = { code: string; amount: number; checkoutUrl: string };

/** Đọc kết quả order/create của trình duyệt. FE chuyển sang payOS ngay khi có kết quả, nên phải đọc body
 *  trong route (trang đã chuyển đi thì response.json() của Playwright không còn đọc được). */
function captureCreate(page: Page): Promise<Created> {
  return new Promise((resolve, reject) => {
    void page.route(
      "**/api/order/create",
      async (route) => {
        try {
          const res = await route.fetch();
          const body = await res.json();
          await route.fulfill({ response: res, json: body });
          resolve(body.result as Created);
        } catch (err) {
          reject(err);
        }
      },
      { times: 1 }
    );
  });
}
type Me = { id: number; name: string; email: string; plan: string; planExpiresAt?: string };

async function newCustomer(request: APIRequestContext, name = "Khách E2E"): Promise<Customer> {
  const email = newEmail();
  const res = await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } });
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(res);
  return { ...t, email, name };
}

const createOrder = (request: APIRequestContext, c: Customer, data: Record<string, unknown>) =>
  request.post(url("order/create"), { data, headers: bearer(c.token) });
const getOrder = (request: APIRequestContext, c: Customer, code: string) =>
  request.get(url("order/get"), { params: { code }, headers: bearer(c.token) });
const cancelOrder = (request: APIRequestContext, c: Customer, code: string) =>
  request.post(url(`order/cancel/${code}`), { headers: bearer(c.token) });
const mockPay = (request: APIRequestContext, c: Customer, code: string) =>
  request.post(url(`order/mock-pay/${code}`), { headers: bearer(c.token) });
const me = async (request: APIRequestContext, c: Customer) =>
  ok<Me>(await request.get(url("account/me"), { headers: bearer(c.token) }));

async function createOk(request: APIRequestContext, c: Customer, data: Record<string, unknown>) {
  return ok<Created>(await createOrder(request, c, data));
}

/** Khách mới đã có gói (tạo đơn qua payOS thật rồi mock-pay). */
async function customerWithPlan(request: APIRequestContext, planCode: string, cycle: "MONTH" | "YEAR", name?: string) {
  const c = await newCustomer(request, name);
  const o = await createOk(request, c, { planCode, cycle });
  await ok<Order>(await mockPay(request, c, o.code));
  return c;
}

let kodakId: number | undefined;
async function kodak400Id(request: APIRequestContext) {
  if (kodakId === undefined) {
    const lut = await ok<{ id: number }>(await request.get(url("lut/public/get"), { params: { slug: "kodak-400" } }));
    kodakId = lut.id;
  }
  return kodakId;
}

// ─── giao diện ───

async function loadTokens(page: Page, c: Customer) {
  const state = { accessToken: c.token, refreshToken: c.refreshToken, userId: c.userId, remember: true };
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem("e2e-tokens")) return;
      sessionStorage.setItem("e2e-tokens", "1");
      localStorage.setItem(key, value);
    },
    [AUTH_KEY, JSON.stringify({ state, version: 0 })] as const
  );
}

const resultPath = (code: string, query = "") => `/thanh-toan/ket-qua/${code}${query}`;
const accountButton = (page: Page, name: string) => page.getByRole("button", { name: `Tài khoản ${name}` });
const planCard = (page: Page, name: string) => page.getByRole("article", { name });

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-16 bảng giá công khai", async ({ request }) => {
    const plans = await ok<Record<string, unknown>[]>(await request.get(url("plan/public/list")));
    expect(plans.map((p) => p.code)).toEqual(["free", "pro", "studio"]);
    const [free, pro, studio] = plans;
    expect(free).toMatchObject({ name: "Miễn phí", monthlyPrice: 0, yearlyMonthlyPrice: 0, canDownloadPremium: 0, isHighlight: 0 });
    expect(pro).toMatchObject({
      name: "Pro",
      audience: "Nhà sáng tạo & freelancer",
      monthlyPrice: 99000,
      yearlyMonthlyPrice: 79000,
      canDownloadPremium: 1,
      maxMembers: 1,
      isHighlight: 1,
      features: ["Mọi LUT miễn phí", "Toàn bộ LUT Premium", "LUT mới mỗi tuần", "Bộ sưu tập không giới hạn"],
      license: ["Cá nhân & freelancer", "Dự án cho khách hàng", "Quảng cáo trên mạng xã hội"]
    });
    expect(studio).toMatchObject({ name: "Studio", monthlyPrice: 249000, yearlyMonthlyPrice: 199000, maxMembers: 5, isHighlight: 0 });
    expect(Array.isArray(studio.features)).toBe(true);
    for (const p of plans) {
      for (const k of ["id", "active", "sortOrder", "createdTime", "updatedTime"]) expect(p).not.toHaveProperty(k);
    }
  });

  test("TC-17 order/* không token → 401", async ({ request }) => {
    const code = "DB2611100001";
    const responses = [
      await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" } }),
      await request.get(url("order/get"), { params: { code } }),
      await request.post(url(`order/cancel/${code}`)),
      await request.post(url(`order/mock-pay/${code}`))
    ];
    for (const res of responses) expect(res.status(), res.url()).toBe(401);
  });

  test("TC-18 tạo đơn qua payOS thật", async ({ request }) => {
    const c = await newCustomer(request);
    const lutId = await kodak400Id(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "YEAR", sourceLutId: lutId });
    expect(created.code).toMatch(/^DB\d{10}$/);
    expect(created.code.slice(2, 8)).toBe(todayIso().slice(2).replaceAll("-", ""));
    expect(created.amount).toBe(948000);
    expect(created.checkoutUrl).toMatch(/^https:\/\/pay\.payos\.vn\//);

    const order = await ok<Order>(await getOrder(request, c, created.code));
    expect(order).toMatchObject({
      code: created.code,
      planCode: "pro",
      planName: "Pro",
      cycle: "YEAR",
      amount: 948000,
      status: "PENDING",
      checkoutUrl: created.checkoutUrl,
      sourceLutId: lutId,
      sourceLutSlug: "kodak-400",
      sourceLutTitle: "Kodak 400"
    });
    expect(order.createdTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    for (const k of ["paidTime", "planExpiresAt", "webhookPayload", "payosReference", "payosOrderCode", "userId", "id"]) {
      expect(order).not.toHaveProperty(k);
    }
    await ok(await cancelOrder(request, c, created.code)); // dọn link payOS
  });

  test("TC-19 backend không nhận số tiền từ trình duyệt", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH", amount: 1000, status: "PAID" });
    expect(created.amount).toBe(99000);
    const order = await ok<Order>(await getOrder(request, c, created.code));
    expect(order).toMatchObject({ amount: 99000, status: "PENDING" });
    await ok(await cancelOrder(request, c, created.code));
  });

  test("TC-20 validate tạo đơn", async ({ request }) => {
    const c = await newCustomer(request);
    await fail(await createOrder(request, c, { planCode: "free", cycle: "MONTH" }), 400, "Gói không hợp lệ", "BAD_REQUEST");
    await fail(await createOrder(request, c, { planCode: "vip", cycle: "MONTH" }), 400, "Gói không hợp lệ", "BAD_REQUEST");
    await fail(await createOrder(request, c, { planCode: "pro", cycle: "WEEK" }), 400, "Chu kỳ không hợp lệ", "BAD_REQUEST");
  });

  test("TC-21 sourceLutId không có thì lưu NULL", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH", sourceLutId: 999999 });
    const order = await ok<Order>(await getOrder(request, c, created.code));
    for (const k of ["sourceLutId", "sourceLutSlug", "sourceLutTitle"]) expect(order).not.toHaveProperty(k);
    await ok(await cancelOrder(request, c, created.code));
  });

  test("TC-22 đơn của người khác / không có → 404", async ({ request }) => {
    const a = await newCustomer(request, "Khách A");
    const b = await newCustomer(request, "Khách B");
    const created = await createOk(request, a, { planCode: "pro", cycle: "MONTH" });
    const msg = "Không tìm thấy đơn hàng";
    await fail(await getOrder(request, b, created.code), 404, msg, "DATA_NOT_FOUND");
    await fail(await cancelOrder(request, b, created.code), 404, msg, "DATA_NOT_FOUND");
    await fail(await mockPay(request, b, created.code), 404, msg, "DATA_NOT_FOUND");
    await fail(await getOrder(request, a, "DB0000000000"), 404, msg, "DATA_NOT_FOUND");
    // đơn của A không bị B động vào
    expect((await ok<Order>(await getOrder(request, a, created.code))).status).toBe("PENDING");
    await ok(await cancelOrder(request, a, created.code));
  });

  test("TC-23, TC-24 webhook hợp lệ kích hoạt gói; gửi lặp không cộng thêm", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "YEAR" });
    const body = webhookBody(payosCode(created.code), 948000);
    const res = await postWebhook(request, body);
    expect(res.status(), await res.text()).toBe(200);
    expect((await res.json()).code).toBe(200);

    const expires = addMonths(todayIso(), 12);
    const order = await ok<Order>(await getOrder(request, c, created.code));
    expect(order.status).toBe("PAID");
    expect(order.paidTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(order.planExpiresAt).toBe(expires);
    expect(await me(request, c)).toMatchObject({ plan: "pro", planExpiresAt: expires });

    // TC-24
    for (let i = 0; i < 2; i++) expect((await postWebhook(request, body)).status()).toBe(200);
    expect(await me(request, c)).toMatchObject({ plan: "pro", planExpiresAt: expires });
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("PAID");
  });

  test("TC-25 webhook sai chữ ký → 400, không đổi gì", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    const good = webhookBody(payosCode(created.code), 99000);
    const flip = good.signature.startsWith("0") ? `1${good.signature.slice(1)}` : `0${good.signature.slice(1)}`;
    const bodies = [
      { ...good, signature: flip },
      { ...good, data: { ...good.data, amount: 99001 } },
      { code: good.code, desc: good.desc, success: good.success, data: good.data }
    ];
    for (const body of bodies) {
      await fail(await postWebhook(request, body), 400, "Chữ ký không hợp lệ", "INVALID_SIGNATURE");
    }
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("PENDING");
    expect((await me(request, c)).plan).toBe("free");
    await ok(await cancelOrder(request, c, created.code));
  });

  test("TC-26 webhook ký đúng nhưng lệch số tiền", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    expect((await postWebhook(request, webhookBody(payosCode(created.code), 1000))).status()).toBe(200);
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("PENDING");
    expect((await me(request, c)).plan).toBe("free");
    await ok(await cancelOrder(request, c, created.code));
  });

  test("TC-27 webhook thử của payOS (orderCode 123)", async ({ request }) => {
    const res = await postWebhook(request, webhookBody(123, 3000));
    expect(res.status(), await res.text()).toBe(200);
  });

  test("TC-28 webhook báo không thành công", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    const res = await postWebhook(request, webhookBody(payosCode(created.code), 99000, { code: "01", success: false }));
    expect(res.status()).toBe(200);
    const res2 = await postWebhook(request, webhookBody(payosCode(created.code), 99000, { dataCode: "01" }));
    expect(res2.status()).toBe(200);
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("PENDING");
    expect((await me(request, c)).plan).toBe("free");
    await ok(await cancelOrder(request, c, created.code));
  });

  test("TC-29 huỷ đơn; huỷ lại; webhook tới sau khi huỷ", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    const cancelled = await ok<Order>(await cancelOrder(request, c, created.code));
    expect(cancelled).toMatchObject({ code: created.code, status: "CANCELLED", planName: "Pro", amount: 99000 });
    await fail(await cancelOrder(request, c, created.code), 400, "Đơn hàng đã được xử lý", "ORDER_INVALID_STATUS");
    expect((await postWebhook(request, webhookBody(payosCode(created.code), 99000))).status()).toBe(200);
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("CANCELLED");
    expect((await me(request, c)).plan).toBe("free");
  });

  test("TC-30 mock-pay", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "studio", cycle: "MONTH" });
    expect(created.amount).toBe(249000);
    const expires = addMonths(todayIso(), 1);
    const paid = await ok<Order>(await mockPay(request, c, created.code));
    expect(paid).toMatchObject({ code: created.code, status: "PAID", planCode: "studio", planExpiresAt: expires });
    expect(await me(request, c)).toMatchObject({ plan: "studio", planExpiresAt: expires });
    await fail(await mockPay(request, c, created.code), 400, "Đơn hàng đã được xử lý", "ORDER_INVALID_STATUS");
  });

  test("TC-31 gia hạn cùng gói cộng nối tiếp", async ({ request }) => {
    const c = await customerWithPlan(request, "pro", "MONTH");
    const first = (await me(request, c)).planExpiresAt!;
    expect(first).toBe(addMonths(todayIso(), 1));
    const renew = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    await ok(await mockPay(request, c, renew.code));
    expect(await me(request, c)).toMatchObject({ plan: "pro", planExpiresAt: addMonths(first, 1) });
  });

  test("TC-32, TC-33 nâng cấp Pro → Studio có quy đổi; không hạ được về Pro", async ({ request }) => {
    const c = await customerWithPlan(request, "pro", "YEAR");
    const today = todayIso();
    const e = (await me(request, c)).planExpiresAt!;
    expect(e).toBe(addMonths(today, 12));
    const up = await createOk(request, c, { planCode: "studio", cycle: "MONTH" });
    expect(up.amount).toBe(249000);
    await ok(await mockPay(request, c, up.code));
    const credit = Math.floor((daysBetween(today, e) * PRO.yearMonthly) / STUDIO.month);
    expect(await me(request, c)).toMatchObject({ plan: "studio", planExpiresAt: addDays(addMonths(today, 1), credit) });

    // TC-33
    await fail(
      await createOrder(request, c, { planCode: "pro", cycle: "YEAR" }),
      400,
      "Bạn đang dùng gói Studio, cao hơn gói Pro",
      "PLAN_ACTIVE"
    );
  });

  test("TC-34 account/me khách Miễn phí", async ({ request }) => {
    const c = await newCustomer(request);
    const result = await me(request, c);
    expect(result.plan).toBe("free");
    expect(result).not.toHaveProperty("planExpiresAt");
  });

  test("TC-45 tiền tới sau khi đơn đã EXPIRED: nhận 200, không kích hoạt gói", async ({ request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    sql(`UPDATE payment_order SET status='EXPIRED' WHERE payos_order_code=${payosCode(created.code)} AND user_id=${c.userId}`);
    expect((await postWebhook(request, webhookBody(payosCode(created.code), 99000))).status()).toBe(200);
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("EXPIRED");
    expect((await me(request, c)).plan).toBe("free");
  });
});

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện", () => {
  test("TC-35 bảng giá đọc API, đổi chu kỳ", async ({ page }) => {
    const plans = page.waitForResponse((r) => r.url().includes("/api/plan/public/list") && r.ok());
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    await plans;
    const pro = planCard(page, "Pro");
    await page.getByRole("button", { name: "Theo tháng" }).click();
    await expect(pro).toContainText("99.000đ");
    await expect(pro).toContainText("/tháng");
    await page.getByRole("button", { name: /^Theo năm/ }).click();
    await expect(pro).toContainText("79.000đ");
    await expect(pro.getByText("Thanh toán 948.000đ mỗi năm")).toBeVisible();
    await expect(pro.getByRole("button", { name: "Chọn gói Pro" })).toBeVisible();
    await docShot(page, "01-bang-gia");
  });

  test("TC-36 mua Pro theo năm tới payOS rồi về trang kết quả", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Mua Pro");
    await openShop(page, "/pricing", { ready: "#plan-pro", tokens: c });
    await page.getByRole("button", { name: /^Theo năm/ }).click();
    await planCard(page, "Pro").getByRole("button", { name: "Chọn gói Pro" }).click();
    const d = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(d).toBeVisible();
    await expect(d.getByText("Kiểm tra lại đơn hàng trước khi thanh toán.")).toBeVisible();
    await expect(d.getByText("Theo năm (12 tháng)")).toBeVisible();
    await expect(d.getByText("79.000đ/tháng")).toBeVisible();
    await expect(d.getByText("948.000đ", { exact: true })).toBeVisible();
    await expect(d.getByText("Thanh toán qua payOS")).toBeVisible();
    await expect(d.getByText("Bạn sẽ được chuyển sang trang payOS để quét mã VietQR.", { exact: false })).toBeVisible();
    await expect(d).not.toContainText("Bản demo");
    await docShot(page, "02-hop-thoai-mua-goi");

    const createdResp = captureCreate(page);
    await d.getByRole("button", { name: "Thanh toán 948.000đ" }).click();
    const created = await createdResp;
    await page.waitForURL(/pay\.payos\.vn/, { timeout: 20_000 });
    await docShot(page, "03-trang-payos");

    expect((await postWebhook(request, webhookBody(payosCode(created.code), 948000))).status()).toBe(200);
    await page.goto(resultPath(created.code, `?code=00&id=e2e&cancel=false&status=PAID&orderCode=${payosCode(created.code)}`));
    await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();
    await expect(page.getByText(`Gói Pro đã được kích hoạt, dùng đến ${vnDate(addMonths(todayIso(), 12))}.`)).toBeVisible();
    await expect(page.getByText(created.code)).toBeVisible();
    await expect(page.getByRole("link", { name: "Vào kho LUT" })).toHaveAttribute("href", "/luts");
    expect(await page.title()).toBe("Kết quả thanh toán | DownBeat");
    await docShot(page, "04-thanh-toan-thanh-cong");

    await page.goto("/luts");
    await accountButton(page, c.name).click();
    await expect(page.getByRole("menu")).toContainText("Gói Pro");
  });

  test("TC-37 trang kết quả tự cập nhật khi webhook tới", async ({ page, request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    await loadTokens(page, c);
    await page.goto(resultPath(created.code));
    await expect(page.getByRole("heading", { name: "Đang chờ xác nhận thanh toán" })).toBeVisible();
    await expect(page.getByText("Trang tự cập nhật, bạn không cần tải lại.", { exact: false })).toBeVisible();
    await docShot(page, "05-dang-cho-xac-nhan");
    expect((await postWebhook(request, webhookBody(payosCode(created.code), 99000))).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible({ timeout: 4_000 });
  });

  test("TC-38 khách bấm huỷ trên payOS", async ({ page, request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    await loadTokens(page, c);
    await page.goto(resultPath(created.code, `?code=00&id=e2e&cancel=true&status=CANCELLED&orderCode=${payosCode(created.code)}`));
    await expect(page.getByRole("heading", { name: "Đơn đã huỷ" })).toBeVisible();
    await expect(page.getByText("Bạn chưa bị trừ tiền. Có thể chọn lại gói bất cứ lúc nào.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Xem bảng giá" })).toBeVisible();
    await docShot(page, "06-don-da-huy");
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("CANCELLED");
  });

  test("TC-39 quá 60 giây chưa có kết quả, huỷ đơn", async ({ page, request }) => {
    const c = await newCustomer(request);
    const created = await createOk(request, c, { planCode: "pro", cycle: "MONTH" });
    await page.clock.install();
    await loadTokens(page, c);
    await page.goto(resultPath(created.code));
    await expect(page.getByRole("heading", { name: "Đang chờ xác nhận thanh toán" })).toBeVisible();
    await page.clock.runFor(61_000);
    await expect(page.getByRole("heading", { name: "Chưa nhận được thanh toán" })).toBeVisible();
    await expect(page.getByText("Nếu bạn đã chuyển khoản, gói sẽ được kích hoạt ngay khi payOS xác nhận.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Kiểm tra lại" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Tiếp tục thanh toán" })).toHaveAttribute("href", created.checkoutUrl);
    await docShot(page, "07-chua-nhan-thanh-toan");

    await page.getByRole("button", { name: "Huỷ đơn" }).click();
    const confirm = page.getByRole("alertdialog", { name: `Huỷ đơn ${created.code}?` });
    await expect(confirm.getByText("Link thanh toán sẽ không dùng được nữa.")).toBeVisible();
    await confirm.getByRole("button", { name: "Huỷ đơn" }).click();
    await expect(page.getByRole("heading", { name: "Đơn đã huỷ" })).toBeVisible();
    expect((await ok<Order>(await getOrder(request, c, created.code))).status).toBe("CANCELLED");
  });

  test("TC-40 nâng cấp từ LUT Premium nhớ sourceLutId", async ({ page, request }) => {
    const lutId = await kodak400Id(request);
    const c = await newCustomer(request, "Khách Kodak");
    await openShop(page, "/luts/kodak-400", { ready: "h1", tokens: c });
    await expect(accountButton(page, c.name)).toBeVisible();
    await page.getByRole("button", { name: "Tải LUT Premium" }).click();
    const up = page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" });
    await expect(up).toContainText("79.000đ");
    await expect(up.getByRole("link", { name: "Xem bảng giá" })).toBeVisible();
    await expect(up.getByRole("button", { name: "Để sau" })).toBeVisible();
    await docShot(page, "08-nang-cap-tu-lut");
    await up.getByRole("button", { name: "Mua gói Pro" }).click();

    const d = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(d.getByRole("group", { name: "Chu kỳ thanh toán" })).toBeVisible();
    const req = page.waitForRequest((r) => r.url().includes("/api/order/create") && r.method() === "POST");
    const resp = captureCreate(page);
    await d.getByRole("button", { name: "Thanh toán 948.000đ" }).click();
    expect((await req).postDataJSON()).toMatchObject({ planCode: "pro", cycle: "YEAR", sourceLutId: lutId });
    const created = await resp;
    await page.waitForURL(/pay\.payos\.vn/, { timeout: 20_000 });

    expect((await postWebhook(request, webhookBody(payosCode(created.code), 948000))).status()).toBe(200);
    await page.goto(resultPath(created.code));
    await expect(page.getByRole("heading", { name: "Thanh toán thành công" })).toBeVisible();
    const back = page.getByRole("link", { name: "Quay lại LUT Kodak 400" });
    await expect(back).toHaveAttribute("href", "/luts/kodak-400");
    await docShot(page, "09-quay-lai-lut");
    await back.click();
    await expect(page).toHaveURL(/\/luts\/kodak-400$/);
  });

  test("TC-41 khách Pro / Studio xem bảng giá", async ({ page, request, browser }) => {
    const pro = await customerWithPlan(request, "pro", "YEAR", "Khách Pro");
    await openShop(page, "/pricing", { ready: "#plan-pro", tokens: pro });
    const proCard = planCard(page, "Pro");
    await expect(proCard.getByText("Gói hiện tại")).toBeVisible();
    await expect(proCard.getByRole("button", { name: "Gia hạn gói Pro" })).toBeVisible();
    await expect(planCard(page, "Studio").getByRole("button", { name: "Nâng cấp lên Studio" })).toBeVisible();
    await expect(planCard(page, "Miễn phí").getByRole("link", { name: "Vào kho LUT" })).toBeVisible();
    await docShot(page, "10-bang-gia-khach-pro");

    await proCard.getByRole("button", { name: "Gia hạn gói Pro" }).click();
    const renew = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(
      renew.getByText(`Gia hạn thêm một kỳ, nối tiếp ngày ${vnDate(addMonths(todayIso(), 12))}.`)
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await accountButton(page, pro.name).click();
    const menu = page.getByRole("menu");
    await expect(menu).toContainText("Gói Pro");
    await expect(menu).toContainText(`Hết hạn ${vnDate(addMonths(todayIso(), 12))}`);
    await expect(menu.getByRole("menuitem", { name: "Nâng cấp lên Studio" })).toBeVisible();
    await page.keyboard.press("Escape");

    const studio = await customerWithPlan(request, "studio", "MONTH", "Khách Studio");
    const ctx2 = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const page2 = await ctx2.newPage();
    try {
      await openShop(page2, "/pricing", { ready: "#plan-pro", tokens: studio });
      await expect(planCard(page2, "Studio").getByText("Gói hiện tại")).toBeVisible();
      await expect(planCard(page2, "Studio").getByRole("button", { name: "Gia hạn gói Studio" })).toBeVisible();
      await expect(planCard(page2, "Pro").getByRole("button", { name: "Đã có trong gói Studio" })).toBeDisabled();
    } finally {
      await ctx2.close();
    }
  });

  test("TC-42 nhắc gia hạn khi còn ≤ 3 ngày", async ({ page, request }) => {
    const c = await customerWithPlan(request, "pro", "MONTH", "Khách Sắp Hết");
    const soon = addDays(todayIso(), 2);
    await page.route("**/api/account/me", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.result.planExpiresAt = soon;
      await route.fulfill({ response: res, json: body });
    });
    await openShop(page, "/pricing", { ready: "#plan-pro", tokens: c });
    await expect(
      page.getByRole("status").filter({
        hasText: `Gói Pro của bạn hết hạn ngày ${vnDate(soon)}. Gia hạn để không gián đoạn việc tải LUT Premium.`
      })
    ).toBeVisible();
    await expect(planCard(page, "Pro").getByRole("button", { name: "Gia hạn gói Pro" })).toBeVisible();
    await accountButton(page, c.name).click();
    const menu = page.getByRole("menu");
    await expect(menu).toContainText("Còn 2 ngày");
    await expect(menu.getByRole("menuitem", { name: "Gia hạn gói" })).toBeVisible();
    await docShot(page, "11-nhac-gia-han");
  });

  test("TC-43 payOS lỗi khi tạo đơn", async ({ page, request }) => {
    const c = await newCustomer(request);
    await page.route("**/api/order/create", (route) =>
      route.fulfill({
        status: 502,
        json: {
          path: "/api/order/create",
          code: 502,
          errorCode: "PAYMENT_GATEWAY_ERROR",
          message: "Không kết nối được cổng thanh toán, vui lòng thử lại"
        }
      })
    );
    await openShop(page, "/pricing", { ready: "#plan-pro", tokens: c });
    await page.getByRole("button", { name: /^Theo năm/ }).click();
    await planCard(page, "Pro").getByRole("button", { name: "Chọn gói Pro" }).click();
    const d = page.getByRole("dialog", { name: "Mua gói Pro" });
    await d.getByRole("button", { name: "Thanh toán 948.000đ" }).click();
    await expect(page.getByText("Không kết nối được cổng thanh toán, vui lòng thử lại")).toBeVisible();
    await expect(d).toBeVisible();
    await expect(page).toHaveURL(/\/pricing$/);
    await docShot(page, "12-loi-cong-thanh-toan");
  });

  test("TC-44 trang kết quả: đơn người khác / chưa đăng nhập", async ({ page, request, browser }) => {
    const a = await newCustomer(request, "Khách A");
    const b = await newCustomer(request, "Khách B");
    const created = await createOk(request, a, { planCode: "pro", cycle: "MONTH" });

    await loadTokens(page, b);
    await page.goto(resultPath(created.code));
    await expect(page.getByRole("heading", { name: "Không tìm thấy đơn hàng" })).toBeVisible();
    await expect(page.getByText("Mã đơn không đúng hoặc thuộc tài khoản khác.")).toBeVisible();

    const ctx2 = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const page2 = await ctx2.newPage();
    try {
      await page2.goto(resultPath(created.code));
      await expect(page2.getByRole("heading", { name: "Đăng nhập để xem đơn hàng" })).toBeVisible();
      await expect(page2.getByText("Đơn hàng gắn với tài khoản đã mua.")).toBeVisible();
      // Header cũng có nút "Đăng nhập" (khách chưa đăng nhập) — chỉ xét nút trong khung kết quả
      await expect(page2.locator("#shop-main").getByRole("button", { name: "Đăng nhập" })).toBeVisible();
      await docShot(page2, "13-chua-dang-nhap");
    } finally {
      await ctx2.close();
    }
    await ok(await cancelOrder(request, a, created.code));
  });
});
