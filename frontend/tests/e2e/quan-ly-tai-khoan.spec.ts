import type { APIRequestContext, Browser, Locator, Page } from "@playwright/test";

import { ACCOUNTS, ADMIN, API_URL, accountTokens, docShot, expect, signInAs, test } from "./support/fixtures";
import { newEmail, openShop } from "./support/shop";

/**
 * Nghiệm thu plan/quan-ly-tai-khoan.md (resource USER, /admin/tai-khoan).
 * Khách mới tạo bằng account/register để khoá / đổi chức vụ không ảnh hưởng spec khác.
 * Không bao giờ khoá admin@downbeat.local.
 */

const PASSWORD = "Admin@123";
const url = (p: string) => `${API_URL}/${p}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

type Res = Awaited<ReturnType<APIRequestContext["get"]>>;
interface Envelope<T> {
  code: number;
  message: string;
  result: T;
  errorCode?: string;
}

async function ok<T>(res: Res): Promise<T> {
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as Envelope<T>;
  expect(body.code).toBe(200);
  return body.result;
}

async function fail(res: Res, status: number, message?: string, errorCode?: string) {
  expect(res.status(), await res.text()).toBe(status);
  const body = (await res.json()) as Envelope<unknown>;
  if (message) expect(body.message).toBe(message);
  if (errorCode) expect(body.errorCode).toBe(errorCode);
  return body;
}

const MSG = {
  viewForbidden: "Bạn không có quyền thực hiện thao tác này! Path: /user/, Action: VIEW",
  updateForbidden: "Bạn không có quyền thực hiện thao tác này! Path: /user/, Action: UPDATE",
  notFound: "Không tìm thấy tài khoản",
  roleRequired: "Vui lòng chọn chức vụ",
  roleNotFound: "Chức vụ không tồn tại",
  selfLock: "Không thể khoá tài khoản của chính bạn",
  selfRole: "Không thể đổi chức vụ của chính bạn",
  operatorTarget: "Chỉ tài khoản toàn quyền mới được thao tác trên tài khoản toàn quyền",
  operatorGrant: "Chỉ tài khoản toàn quyền mới được cấp chức vụ toàn quyền",
  accountLocked: "Tài khoản đã bị khoá",
  loginLocked: "Tài khoản bị khóa"
};

const FORBIDDEN_KEYS = ["password", "plainPassword", "token", "facebookId", "gplusId", "active"];

interface UserItem {
  id: number;
  name: string;
  email: string;
  phone?: string;
  roleId: number;
  roleName: string;
  isOperator: number;
  status: "ACTIVE" | "LOCKED";
  regisDate: string;
  planCode: string;
  planName: string;
  planExpiresAt?: string;
}
interface UserDetail extends UserItem {
  subscription: Record<string, unknown>;
  stats: { paidOrders: number; totalPaid: number; downloads: number; collections: number };
  preferences: string[];
  recentOrders: { code: string; status: string; amount: number }[];
  recentDownloads: { lutId: number; lutSlug: string; lutTitle: string; planCode: string }[];
}
interface Paged<T> {
  total: number;
  page: number;
  items: T[];
}
interface RoleOption {
  id: number;
  name: string;
  isOperator: number;
  isDefault: number;
}
interface Customer {
  token: string;
  refreshToken: string;
  userId: number;
  email: string;
  name: string;
}

// ─── dữ liệu ───

async function newCustomer(request: APIRequestContext, name = `Khách TK ${uid()}`): Promise<Customer> {
  const email = newEmail();
  const res = await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } });
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(res);
  return { ...t, email, name };
}

/** Khách có gói Pro (order/create + order/mock-pay) và đã tải 1 LUT (kodak-400). */
async function customerWithPro(request: APIRequestContext, name?: string) {
  const c = await newCustomer(request, name);
  const order = await ok<{ code: string; amount: number }>(
    await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" }, headers: bearer(c.token) })
  );
  await ok(await request.post(url(`order/mock-pay/${order.code}`), { headers: bearer(c.token) }));
  const lut = await ok<{ id: number; slug: string; title: string }>(
    await request.get(url("lut/public/get"), { params: { slug: "kodak-400" } })
  );
  await ok(await request.post(url("lut/download"), { data: { lutId: lut.id }, headers: bearer(c.token) }));
  return { ...c, order, lut };
}

let rolesCache: RoleOption[] | undefined;
async function roles(api: APIRequestContext) {
  if (!rolesCache) rolesCache = await ok<RoleOption[]>(await api.get("user/role-options"));
  return rolesCache;
}
const customerRole = async (api: APIRequestContext) => (await roles(api)).find((r) => r.isDefault === 1)!;
const operatorRole = async (api: APIRequestContext) => (await roles(api)).find((r) => r.isOperator === 1)!;

async function userResourceId(api: APIRequestContext) {
  const page = await ok<Paged<{ id: number; code: string }>>(
    await api.get("resource/list", { params: { keyword: "USER", limit: 50 } })
  );
  const found = page.items.find((r) => r.code === "USER");
  expect(found, "thiếu resource USER (Flyway V18 đã chạy chưa?)").toBeTruthy();
  return found!.id;
}

/** Chức vụ mới có quyền `actions` trên resource USER. */
async function staffRole(api: APIRequestContext, actions: string[]) {
  const role = await ok<RoleOption>(await api.post("role/update", { data: { name: `E2E TK ${uid()}` } }));
  if (actions.length) {
    const resourceId = await userResourceId(api);
    await ok(
      await api.post("permission/update", {
        data: [{ roleId: role.id, resourceId, actions: JSON.stringify(actions) }]
      })
    );
  }
  return role;
}

const changeRole = (api: APIRequestContext, id: number, roleId: number) =>
  api.post("user/change-role", { data: { id, roleId } });

/** Nhân viên = khách mới được admin gán chức vụ có quyền USER. Trả kèm API context đăng nhập bằng nhân viên. */
async function newStaff(api: APIRequestContext, request: APIRequestContext, actions: string[]) {
  const role = await staffRole(api, actions);
  const c = await newCustomer(request, `Nhân viên ${uid()}`);
  await ok(await changeRole(api, c.userId, role.id));
  return { ...c, role };
}

/** Trả mọi tài khoản đang dùng chức vụ về "Khách hàng" rồi xoá chức vụ. */
async function dropRole(api: APIRequestContext, roleId: number, userIds: number[]) {
  const customer = await customerRole(api);
  for (const id of userIds) await changeRole(api, id, customer.id);
  await api.post(`role/delete/${roleId}`);
}

const asUser = (request: APIRequestContext, token: string) => ({
  get: (p: string, params?: Record<string, string | number>) => request.get(url(p), { params, headers: bearer(token) }),
  post: (p: string, data?: unknown) => request.post(url(p), { data, headers: bearer(token) })
});

const listOf = (api: APIRequestContext, params: Record<string, string | number>) =>
  api.get("user/list", { params }).then((r) => ok<Paged<UserItem>>(r));

// ─── API ───

test.describe("API", () => {
  test("TC-01 list không token → 401", async ({ request }) => {
    await fail(await request.get(url("user/list")), 401);
  });

  test("TC-02 list không quyền → 403 (Action: VIEW)", async ({ apiAs }) => {
    const noaccess = await apiAs(ACCOUNTS.noaccess);
    await fail(await noaccess.get("user/list"), 403, MSG.viewForbidden, "FORBIDDEN");
    await fail(await noaccess.get("user/get", { params: { id: 1 } }), 403, MSG.viewForbidden);
  });

  test("TC-03 list của admin: phân trang, sắp mới nhất trước, không lộ khoá nhạy cảm", async ({ api, request }) => {
    // Các test khác chạy song song cũng tạo tài khoản, nên lọc theo tên chung của riêng test này
    const tag = `Sắp Xếp ${uid()}`;
    const a = await newCustomer(request, `${tag} A`);
    const b = await newCustomer(request, `${tag} B`);
    const page = await listOf(api, { page: 1, limit: 2, keyword: tag });
    expect(page.items).toHaveLength(2);
    expect(page.items[0].email).toBe(b.email);
    expect(page.items[1].email).toBe(a.email);
    expect(page.total).toBeGreaterThanOrEqual(2);
    expect(page.page).toBe(1);
    for (const item of page.items) {
      for (const k of FORBIDDEN_KEYS) expect(item, `không được có khoá ${k}`).not.toHaveProperty(k);
    }
    expect(page.items[0]).toMatchObject({
      id: b.userId,
      name: b.name,
      roleName: "Khách hàng",
      isOperator: 0,
      status: "ACTIVE",
      planCode: "free",
      planName: "Miễn phí"
    });
    expect(page.items[0].regisDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(page.items[0]).not.toHaveProperty("planExpiresAt");
  });

  test("TC-04 list lọc keyword theo email (không phân biệt hoa thường), tên, số điện thoại", async ({ api, request }) => {
    const a = await newCustomer(request, `Khách Duy Nhất ${uid()}`);
    const emailPart = a.email.split("@")[0].toUpperCase();
    const byEmail = await listOf(api, { keyword: emailPart });
    expect(byEmail.items.map((i) => i.email)).toEqual([a.email]);
    const byName = await listOf(api, { keyword: ` ${a.name.slice(-12)} ` });
    expect(byName.items.map((i) => i.id)).toEqual([a.userId]);
    const byPhone = await listOf(api, { keyword: "0900000000" });
    expect(byPhone.items.map((i) => i.email)).toContain(ADMIN.email);
  });

  test("TC-05 list lọc status, roleId, planCode", async ({ api, request }) => {
    const a = await newCustomer(request);
    const p = await customerWithPro(request);
    await ok(await api.post(`user/lock/${a.userId}`));
    try {
      expect((await listOf(api, { status: "LOCKED", keyword: a.email })).items).toHaveLength(1);
      expect((await listOf(api, { status: "locked", keyword: a.email })).items).toHaveLength(1);
      expect((await listOf(api, { status: "ACTIVE", keyword: a.email })).items).toHaveLength(0);
      const pro = await listOf(api, { planCode: "pro", keyword: p.email });
      expect(pro.items).toHaveLength(1);
      expect(pro.items[0]).toMatchObject({ planCode: "pro", planName: "Pro" });
      expect(pro.items[0].planExpiresAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect((await listOf(api, { planCode: "free", keyword: p.email })).items).toHaveLength(0);
      const op = await operatorRole(api);
      const ops = await listOf(api, { roleId: op.id, limit: 100 });
      expect(ops.items.length).toBeGreaterThan(0);
      for (const item of ops.items) expect(item.isOperator).toBe(1);
    } finally {
      await api.post(`user/unlock/${a.userId}`);
    }
  });

  test("TC-06 list tham số sai không báo lỗi", async ({ api }) => {
    const page = await listOf(api, { status: "abc", planCode: "xyz", page: 0, limit: 500 });
    expect(page.page).toBe(1);
    expect(page.items.length).toBeLessThanOrEqual(100);
    expect(page.items.length).toBeGreaterThan(10);
  });

  test("TC-07 get khách có gói Pro: gói, 4 số, đơn và lượt tải gần đây", async ({ api, request }) => {
    const p = await customerWithPro(request);
    const d = await ok<UserDetail>(await api.get("user/get", { params: { id: p.userId } }));
    for (const k of FORBIDDEN_KEYS) expect(d).not.toHaveProperty(k);
    expect(d).toMatchObject({ id: p.userId, email: p.email, planCode: "pro", planName: "Pro", status: "ACTIVE" });
    expect(d.subscription).toMatchObject({ planCode: "pro", planName: "Pro", cycle: "MONTH", autoRenew: 1 });
    expect(d.subscription.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.subscription.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.stats).toEqual({ paidOrders: 1, totalPaid: p.order.amount, downloads: 1, collections: 0 });
    expect(d.preferences).toEqual([]);
    expect(d.recentOrders).toHaveLength(1);
    expect(d.recentOrders[0]).toMatchObject({ code: p.order.code, status: "PAID", amount: p.order.amount });
    expect(d.recentOrders[0]).not.toHaveProperty("checkoutUrl");
    expect(d.recentDownloads).toHaveLength(1);
    expect(d.recentDownloads[0]).toMatchObject({ lutId: p.lut.id, lutSlug: "kodak-400", lutTitle: p.lut.title, planCode: "pro" });
  });

  test("TC-08 get khách mới: gói Miễn phí, số 0, danh sách rỗng", async ({ api, request }) => {
    const c = await newCustomer(request);
    const d = await ok<UserDetail>(await api.get("user/get", { params: { id: c.userId } }));
    expect(d.subscription).toEqual({ planCode: "free", planName: "Miễn phí" });
    expect(d.stats).toEqual({ paidOrders: 0, totalPaid: 0, downloads: 0, collections: 0 });
    expect(d.preferences).toEqual([]);
    expect(d.recentOrders).toEqual([]);
    expect(d.recentDownloads).toEqual([]);
  });

  test("TC-09 get không tồn tại / thiếu id → 404", async ({ api }) => {
    await fail(await api.get("user/get", { params: { id: 99999999 } }), 404, MSG.notFound, "DATA_NOT_FOUND");
    await fail(await api.get("user/get"), 404, MSG.notFound);
    await fail(await api.get("user/get", { params: { id: 0 } }), 404, MSG.notFound);
  });

  test("TC-10 role-options: đủ chức vụ, sắp id tăng", async ({ api }) => {
    const list = await ok<RoleOption[]>(await api.get("user/role-options"));
    expect(list).toContainEqual(expect.objectContaining({ name: "Quản trị", isOperator: 1 }));
    expect(list).toContainEqual(expect.objectContaining({ name: "Khách hàng", isDefault: 1 }));
    const ids = list.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((x, y) => x - y));
  });

  test("TC-11 role-options không quyền → 403", async ({ apiAs }) => {
    const noaccess = await apiAs(ACCOUNTS.noaccess);
    await fail(await noaccess.get("user/role-options"), 403, MSG.viewForbidden);
  });

  test("TC-12, TC-13, TC-14 khoá chặn ngay token cũ + refresh + đăng nhập; khoá lặp lại; mở khoá", async ({
    api,
    request
  }) => {
    const k = await newCustomer(request);
    // TC-12
    const locked = await ok<UserItem>(await api.post(`user/lock/${k.userId}`));
    expect(locked).toMatchObject({ id: k.userId, status: "LOCKED" });
    await fail(
      await request.get(url("account/me"), { headers: bearer(k.token) }),
      401,
      MSG.accountLocked,
      "ACCOUNT_LOCKED"
    );
    await fail(await request.post(url("auth/refresh"), { data: { refreshToken: k.refreshToken } }), 401);
    const login = () => request.post(url("user/authenticate"), { data: { email: k.email, plainPassword: PASSWORD } });
    await fail(await login(), 403, MSG.loginLocked);
    // TC-14
    expect(await ok<UserItem>(await api.post(`user/lock/${k.userId}`))).toMatchObject({ status: "LOCKED" });
    // TC-13
    const unlocked = await ok<UserItem>(await api.post(`user/unlock/${k.userId}`));
    expect(unlocked).toMatchObject({ id: k.userId, status: "ACTIVE" });
    const t = await ok<{ token: string }>(await login());
    await ok(await request.get(url("account/me"), { headers: bearer(t.token) }));
  });

  test("TC-15 không khoá / đổi chức vụ chính mình", async ({ api }) => {
    const { userId } = await accountTokens(ADMIN);
    const customer = await customerRole(api);
    await fail(await api.post(`user/lock/${userId}`), 400, MSG.selfLock, "BAD_REQUEST");
    await fail(await api.post(`user/unlock/${userId}`), 400, MSG.selfLock);
    await fail(await changeRole(api, userId, customer.id), 400, MSG.selfRole);
  });

  test("TC-16 nhân viên chỉ có VIEW: lock / change-role → 403, list 200", async ({ api, request }) => {
    const n1 = await newStaff(api, request, ["VIEW"]);
    const k = await newCustomer(request);
    try {
      const n = asUser(request, n1.token);
      await fail(await n.post(`user/lock/${k.userId}`), 403, MSG.updateForbidden);
      await fail(await n.post(`user/unlock/${k.userId}`), 403, MSG.updateForbidden);
      await fail(await n.post("user/change-role", { id: k.userId, roleId: n1.role.id }), 403, MSG.updateForbidden);
      await ok(await n.get("user/list"));
      await ok(await n.get("user/get", { id: k.userId }));
      await ok(await n.get("user/role-options"));
    } finally {
      await dropRole(api, n1.role.id, [n1.userId]);
    }
  });

  test("TC-17, TC-18, TC-19 nhân viên có UPDATE: không đụng tài khoản / chức vụ toàn quyền, khoá được khách", async ({
    api,
    request
  }) => {
    const n2 = await newStaff(api, request, ["VIEW", "UPDATE"]);
    const k = await newCustomer(request);
    const k2 = await newCustomer(request);
    const { userId: adminId } = await accountTokens(ADMIN);
    const customer = await customerRole(api);
    const op = await operatorRole(api);
    try {
      const n = asUser(request, n2.token);
      // TC-17
      await fail(await n.post(`user/lock/${adminId}`), 400, MSG.operatorTarget);
      await fail(await n.post("user/change-role", { id: adminId, roleId: customer.id }), 400, MSG.operatorTarget);
      const admin = await ok<UserDetail>(await api.get("user/get", { params: { id: adminId } }));
      expect(admin).toMatchObject({ status: "ACTIVE", roleName: "Quản trị", isOperator: 1 });
      // TC-18
      await fail(await n.post("user/change-role", { id: k.userId, roleId: op.id }), 400, MSG.operatorGrant);
      expect(await ok<UserDetail>(await api.get("user/get", { params: { id: k.userId } }))).toMatchObject({
        roleName: "Khách hàng"
      });
      // TC-19
      expect(await ok<UserItem>(await n.post(`user/lock/${k2.userId}`))).toMatchObject({ status: "LOCKED" });
      expect(await ok<UserItem>(await n.post(`user/unlock/${k2.userId}`))).toMatchObject({ status: "ACTIVE" });
    } finally {
      await dropRole(api, n2.role.id, [n2.userId]);
    }
  });

  test("TC-20 đổi chức vụ có hiệu lực ở request kế tiếp (cùng token)", async ({ api, request }) => {
    const r = await staffRole(api, ["VIEW"]);
    const k3 = await newCustomer(request);
    const customer = await customerRole(api);
    try {
      const k = asUser(request, k3.token);
      await fail(await k.get("user/list"), 403, MSG.viewForbidden);
      const changed = await ok<UserItem>(await changeRole(api, k3.userId, r.id));
      expect(changed).toMatchObject({ id: k3.userId, roleId: r.id, roleName: r.name, isOperator: 0 });
      await ok(await k.get("user/list"));
      expect(await ok<UserItem>(await changeRole(api, k3.userId, customer.id))).toMatchObject({
        roleName: "Khách hàng"
      });
      await fail(await k.get("user/list"), 403);
      // Đổi sang đúng chức vụ đang có: 200, không đổi gì
      expect(await ok<UserItem>(await changeRole(api, k3.userId, customer.id))).toMatchObject({
        roleId: customer.id
      });
    } finally {
      await dropRole(api, r.id, [k3.userId]);
    }
  });

  test("TC-21 change-role validate", async ({ api, request }) => {
    const k = await newCustomer(request);
    const customer = await customerRole(api);
    await fail(await api.post("user/change-role", { data: { id: k.userId } }), 400, MSG.roleRequired, "BAD_REQUEST");
    await fail(await api.post("user/change-role", { data: { id: k.userId, roleId: 0 } }), 400, MSG.roleRequired);
    await fail(await changeRole(api, k.userId, 99999), 400, MSG.roleNotFound);
    await fail(await changeRole(api, 99999999, customer.id), 404, MSG.notFound, "DATA_NOT_FOUND");
  });

  test("TC-22 lock / unlock id không tồn tại → 404", async ({ api }) => {
    await fail(await api.post("user/lock/99999999"), 404, MSG.notFound, "DATA_NOT_FOUND");
    await fail(await api.post("user/unlock/99999999"), 404, MSG.notFound);
  });

  test("TC-23 không quyền thắng validate", async ({ apiAs }) => {
    const noaccess = await apiAs(ACCOUNTS.noaccess);
    await fail(await noaccess.post("user/lock/99999999"), 403, MSG.updateForbidden);
    await fail(await noaccess.post("user/unlock/99999999"), 403, MSG.updateForbidden);
    await fail(await noaccess.post("user/change-role", { data: {} }), 403, MSG.updateForbidden);
  });
});

// ─── giao diện ───

const LIST_PATH = "/admin/tai-khoan";
const SEARCH_PLACEHOLDER = "Tìm theo tên, email hoặc số điện thoại";
const dataRows = (page: Page) => page.getByRole("row").filter({ has: page.getByRole("cell") });
const rowOf = (page: Page, text: string) => dataRows(page).filter({ hasText: text });
const actionsOf = (page: Page, name: string) => page.getByRole("button", { name: `Thao tác với ${name}` });

async function openList(page: Page) {
  await page.goto(LIST_PATH);
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { name: "Tài khoản", exact: true })).toBeVisible({ timeout: 15_000 });
}

async function search(page: Page, keyword: string) {
  const input = page.getByLabel("Tìm kiếm");
  if (!(await input.isVisible())) await page.getByRole("button", { name: "Bộ lọc" }).click();
  await expect(input).toHaveAttribute("placeholder", SEARCH_PLACEHOLDER);
  await input.fill(keyword);
}

async function pick(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function staffPage(browser: Browser, account: { email: string; password: string }) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, account);
  return { context, page };
}

const region = (scope: Page | Locator, name: string) => scope.getByRole("region", { name, exact: true });

test.describe("Giao diện", () => {
  test("TC-24 thanh bên và quyền vào trang", async ({ authedPage: page, browser }) => {
    await page.goto("/admin");
    const link = page.getByRole("link", { name: "Tài khoản", exact: true });
    await expect(link).toBeVisible({ timeout: 15_000 });
    await link.click();
    await expect(page).toHaveURL(/\/admin\/tai-khoan$/);
    await expect(page.getByRole("heading", { name: "Tài khoản", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Xem khách hàng và nhân viên, gói đang dùng, khoá tài khoản hoặc đổi chức vụ.")).toBeVisible();
    for (const col of ["Số điện thoại", "Chức vụ", "Gói", "Ngày đăng ký", "Trạng thái"]) {
      await expect(page.getByRole("columnheader", { name: col, exact: true })).toBeVisible();
    }
    await docShot(page, "01-danh-sach");

    const { context, page: other } = await staffPage(browser, ACCOUNTS.noaccess);
    try {
      await other.goto(LIST_PATH);
      await expect(other.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible({ timeout: 15_000 });
      await expect(other.getByRole("link", { name: "Tài khoản", exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("TC-25 tìm và lọc trên bảng", async ({ authedPage: page, request }) => {
    const a = await newCustomer(request, `Khách Tìm ${uid()}`);
    await openList(page);
    await search(page, a.email);
    await expect(dataRows(page)).toHaveCount(1);
    const row = rowOf(page, a.name);
    await expect(row).toContainText(a.email);
    await expect(row).toContainText("Miễn phí");
    await expect(row).toContainText("Đang hoạt động");
    await expect(row).toContainText("Khách hàng");
    await docShot(page, "02-tim-kiem");

    await pick(page, "Trạng thái", "Đã khoá");
    await expect(page.getByText("Không tìm thấy tài khoản nào phù hợp.")).toBeVisible();
  });

  test("TC-26 dòng của chính mình chỉ có Xem chi tiết", async ({ authedPage: page }) => {
    await openList(page);
    await search(page, ADMIN.email);
    const row = rowOf(page, ADMIN.email);
    await expect(row).toHaveCount(1);
    await expect(row.getByText("Bạn", { exact: true })).toBeVisible();
    await expect(row.getByText("Toàn quyền", { exact: true })).toBeVisible();
    await actionsOf(page, "Administrator").click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveCount(1);
    await expect(menu.getByRole("menuitem", { name: "Xem chi tiết" })).toBeVisible();
  });

  test("TC-27 khoá rồi mở khoá trên bảng", async ({ authedPage: page, request, api }) => {
    const a = await newCustomer(request, `Khách Khoá ${uid()}`);
    try {
      await openList(page);
      await search(page, a.email);
      await expect(dataRows(page)).toHaveCount(1);
      await actionsOf(page, a.name).click();
      await page.getByRole("menuitem", { name: "Khoá tài khoản" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Khoá tài khoản?" });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(
        `${a.name} (${a.email}) sẽ bị đăng xuất khỏi mọi thiết bị và không đăng nhập được cho tới khi được mở khoá. Gói và đơn hàng vẫn giữ nguyên.`
      );
      await docShot(page, "03-hop-thoai-khoa");
      await dialog.getByRole("button", { name: "Khoá tài khoản" }).click();
      await expect(page.getByText(`Đã khoá tài khoản ${a.name}`)).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect(rowOf(page, a.name)).toContainText("Đã khoá");
      await docShot(page, "04-da-khoa");

      await actionsOf(page, a.name).click();
      await page.getByRole("menuitem", { name: "Mở khoá" }).click();
      await expect(page.getByText(`Đã mở khoá tài khoản ${a.name}`)).toBeVisible();
      await expect(rowOf(page, a.name)).toContainText("Đang hoạt động");
    } finally {
      await api.post(`user/unlock/${a.userId}`);
    }
  });

  test("TC-28 khách bị khoá tự bị đăng xuất, đăng nhập lại thấy thông báo", async ({ browser, request, api }) => {
    const k = await newCustomer(request, `Khách Bị Khoá ${uid()}`);
    const context = await browser.newContext();
    const page = await context.newPage();
    const main = page.locator("#shop-main");
    try {
      await openShop(page, "/goi-cua-toi", { tokens: k, ready: "#shop-main h1" });
      await expect(main.getByRole("heading", { level: 1, name: "Gói của tôi" })).toBeVisible();

      await ok(await api.post(`user/lock/${k.userId}`));
      await page.reload();
      await expect(main.getByRole("heading", { level: 1, name: "Đăng nhập để xem gói của bạn" })).toBeVisible({
        timeout: 15_000
      });
      await expect(page.getByRole("button", { name: `Tài khoản ${k.name}` })).toHaveCount(0);

      await main.getByRole("button", { name: "Đăng nhập", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Đăng nhập" });
      await dialog.getByLabel("Email").fill(k.email);
      await dialog.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
      await dialog.getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await expect(page.getByText(MSG.loginLocked).first()).toBeVisible();
      await docShot(page, "05-khach-bi-khoa");
    } finally {
      await context.close();
      await api.post(`user/unlock/${k.userId}`);
    }
  });

  test("TC-29 đổi chức vụ", async ({ authedPage: page, request, api }) => {
    const r = await staffRole(api, []);
    const a = await newCustomer(request, `Khách Đổi CV ${uid()}`);
    try {
      await openList(page);
      await search(page, a.email);
      await expect(dataRows(page)).toHaveCount(1);
      await actionsOf(page, a.name).click();
      await page.getByRole("menuitem", { name: "Đổi chức vụ" }).click();
      const dialog = page.getByRole("dialog", { name: "Đổi chức vụ" });
      await expect(dialog).toContainText(`Tài khoản: ${a.name} (${a.email})`);
      const save = dialog.getByRole("button", { name: "Lưu" });
      await expect(save).toBeDisabled();
      await expect(dialog.getByRole("combobox", { name: "Chức vụ" })).toHaveText("Khách hàng");
      await dialog.getByRole("combobox", { name: "Chức vụ" }).click();
      await expect(page.getByRole("option", { name: "Quản trị (toàn quyền)" })).toBeVisible();
      await page.getByRole("option", { name: "Quản trị (toàn quyền)" }).click();
      await expect(dialog.getByText("Chức vụ toàn quyền có mọi quyền quản trị, kể cả khoá tài khoản khác.")).toBeVisible();
      await dialog.getByRole("combobox", { name: "Chức vụ" }).click();
      await page.getByRole("option", { name: r.name, exact: true }).click();
      await docShot(page, "06-doi-chuc-vu");
      await expect(save).toBeEnabled();
      await save.click();
      await expect(page.getByText(`Đã đổi chức vụ của ${a.name} thành ${r.name}`)).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect(rowOf(page, a.name)).toContainText(r.name);
    } finally {
      await dropRole(api, r.id, [a.userId]);
    }
  });

  test("TC-30 trang chi tiết khách có gói", async ({ authedPage: page, request }) => {
    const p = await customerWithPro(request, `Khách Pro ${uid()}`);
    await openList(page);
    await search(page, p.email);
    await expect(dataRows(page)).toHaveCount(1);
    await rowOf(page, p.name).getByText(p.email).click();
    await expect(page).toHaveURL(new RegExp(`/admin/tai-khoan/${p.userId}$`));
    await expect(page.getByRole("heading", { level: 1, name: p.name })).toBeVisible({ timeout: 15_000 });
    await expect(region(page, "Đơn đã thanh toán")).toContainText("1");
    await expect(region(page, "Lượt tải")).toContainText("1");
    await expect(region(page, "Bộ sưu tập")).toContainText("0");
    const info = region(page, "Thông tin");
    await expect(info).toContainText(p.email);
    await expect(info).toContainText("Khách hàng");
    const plan = region(page, "Gói hiện tại");
    await expect(plan).toContainText("Gói Pro");
    await expect(plan).toContainText("Chu kỳ: Theo tháng");
    await expect(plan).toContainText("Nhắc gia hạn: Bật");
    await expect(region(page, "Sở thích màu")).toContainText("Chưa khai báo.");
    const orders = page.getByRole("table", { name: "Đơn hàng gần đây" });
    const orderRows = orders.getByRole("row").filter({ has: page.getByRole("cell") });
    await expect(orderRows).toHaveCount(1);
    await expect(orderRows.first()).toContainText(p.order.code);
    await expect(orderRows.first()).toContainText("Đã thanh toán");
    await expect(region(page, "Lượt tải gần đây")).toContainText(p.lut.title);
    await expect(region(page, "Lượt tải gần đây")).toContainText("Gói Pro");
    await expect(page.getByRole("button", { name: "Khoá tài khoản" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Đổi chức vụ" })).toBeVisible();
    await docShot(page, "07-chi-tiet");
  });

  test("TC-31 trang chi tiết khách mới và 404", async ({ authedPage: page, request }) => {
    const c = await newCustomer(request, `Khách Mới ${uid()}`);
    await page.goto(`${LIST_PATH}/${c.userId}`);
    await expect(page.getByRole("heading", { level: 1, name: c.name })).toBeVisible({ timeout: 15_000 });
    await expect(region(page, "Gói hiện tại")).toContainText("Gói Miễn phí");
    await expect(region(page, "Gói hiện tại")).toContainText("Chưa có gói trả phí còn hạn.");
    await expect(region(page, "Sở thích màu")).toContainText("Chưa khai báo.");
    await expect(page.getByText("Chưa có đơn hàng.")).toBeVisible();
    await expect(page.getByText("Chưa tải LUT nào.")).toBeVisible();
    await expect(region(page, "Thông tin")).toContainText("—");

    await page.goto(`${LIST_PATH}/99999999`);
    await expect(page.getByText("Không tìm thấy tài khoản", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Tài khoản này không tồn tại hoặc đã bị xoá.")).toBeVisible();
    await docShot(page, "08-khong-tim-thay");
    await page.getByRole("button", { name: "Quay lại danh sách" }).click();
    await expect(page).toHaveURL(/\/admin\/tai-khoan$/);
  });

  test("TC-32 nhân viên chỉ xem: không có nút khoá / đổi chức vụ", async ({ browser, api, request }) => {
    const n1 = await newStaff(api, request, ["VIEW"]);
    const k = await newCustomer(request, `Khách Xem ${uid()}`);
    const { context, page } = await staffPage(browser, { email: n1.email, password: PASSWORD });
    try {
      await openList(page);
      await search(page, k.email);
      await expect(dataRows(page)).toHaveCount(1);
      const actions = actionsOf(page, k.name);
      if ((await actions.count()) > 0) {
        await actions.click();
        await expect(page.getByRole("menuitem", { name: "Khoá tài khoản" })).toHaveCount(0);
        await expect(page.getByRole("menuitem", { name: "Đổi chức vụ" })).toHaveCount(0);
        await page.keyboard.press("Escape");
      }
      await page.goto(`${LIST_PATH}/${k.userId}`);
      await expect(page.getByRole("heading", { level: 1, name: k.name })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: "Khoá tài khoản" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Đổi chức vụ" })).toHaveCount(0);
    } finally {
      await context.close();
      await dropRole(api, n1.role.id, [n1.userId]);
    }
  });
});
