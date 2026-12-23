import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { ACCOUNTS, API_URL, AUTH_KEY, docShot, expect, test } from "./support/fixtures";
import { newEmail, openShop, SHOP_USERS, skipPreferenceStep } from "./support/shop";

/**
 * Nghiệm thu plan/tai-khoan-khach.md (TC-01 → TC-13, TC-20 → TC-30; TC-14 → TC-19 là JUnit).
 * Cần backend :9500 đã áp V5 + seed V5_1.
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/tai-khoan-khach.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/tai-khoan-khach.spec.ts --headed --workers=1
 *
 * Cả file chạy tuần tự trong một worker: TC-30 tạm đổi cờ role mặc định, trong lúc đó mọi lượt đăng ký khác bị 403.
 * Mỗi lần chạy để lại vài tài khoản e2e-*@downbeat.local (plan §11 câu 8).
 */
test.describe.configure({ mode: "default" });

const PASSWORD = "matkhau123";
const CUSTOMER_ROLE = "Khách hàng";

type Tokens = { token: string; refreshToken: string; userId: number };
type Role = { id: number; name: string; isDefault: number; isOperator: number };

const url = (path: string) => `${API_URL}/${path}`;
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

const register = (request: APIRequestContext, data: Record<string, unknown>, headers?: Record<string, string>) =>
  request.post(url("account/register"), { data, headers });

async function registerOk(request: APIRequestContext, name = "Khách E2E", email = newEmail()) {
  const tokens = await ok<Tokens>(await register(request, { name, email, plainPassword: PASSWORD }));
  return { ...tokens, email, name };
}

const me = (request: APIRequestContext, token: string) => request.get(url("account/me"), { headers: bearer(token) });

const login = (request: APIRequestContext, email: string, plainPassword: string) =>
  request.post(url("user/authenticate"), { data: { email, plainPassword } });

async function roles(api: APIRequestContext) {
  return (await ok<{ items: Role[] }>(await api.get("role/list", { params: { limit: 200 } }))).items;
}

/** Nạp token vào auth-storage trước lần tải đầu (chỉ một lần, để test đăng xuất / tải lại không bị nạp lại). */
async function loadTokens(page: Page, tokens: Tokens) {
  const state = { accessToken: tokens.token, refreshToken: tokens.refreshToken, userId: tokens.userId, remember: true };
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem("e2e-tokens")) return;
      sessionStorage.setItem("e2e-tokens", "1");
      localStorage.setItem(key, value);
    },
    [AUTH_KEY, JSON.stringify({ state, version: 0 })] as const
  );
}

async function readAuth(page: Page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw).state as { accessToken?: string | null; refreshToken?: string | null }) : null;
  }, AUTH_KEY);
}

/** Header cửa hàng: ở /luts nằm trong <main> ngoài cùng nên không có landmark "banner" → chọn theo thẻ <header>. */
const shopHeader = (page: Page) => page.locator("header").first();
const accountButton = (page: Page, name: string) => page.getByRole("button", { name: `Tài khoản ${name}` });
const guestLogin = (page: Page) => shopHeader(page).getByRole("button", { name: "Đăng nhập", exact: true });

async function fillRegister(dialog: ReturnType<Page["getByRole"]>, name: string, email: string, password = PASSWORD) {
  await dialog.getByLabel("Họ tên").fill(name);
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await dialog.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-01 migration V5: role Khách hàng là role mặc định duy nhất", async ({ api }) => {
    const list = await roles(api);
    expect(list.find((r) => r.name === CUSTOMER_ROLE)).toMatchObject({ isDefault: 1, isOperator: 0 });
    expect(list.filter((r) => r.isDefault === 1).map((r) => r.name)).toEqual([CUSTOMER_ROLE]);
    expect(list.find((r) => r.name === "Không quyền")?.isDefault).toBe(0);
  });

  test("TC-02 đăng ký thành công trả token như đăng nhập", async ({ request }) => {
    const res = await register(request, { name: "Khách E2E", email: newEmail(), plainPassword: PASSWORD });
    const t = await ok<Tokens>(res);
    expect(t.token.split(".")).toHaveLength(3);
    expect(t.refreshToken).toBeTruthy();
    expect(t.userId).toBeGreaterThan(0);
  });

  test("TC-03 account/me của tài khoản mới chỉ có id, name, email, plan", async ({ request }) => {
    const u = await registerOk(request);
    const result = await ok<Record<string, unknown>>(await me(request, u.token));
    expect(result).toEqual({ id: u.userId, name: "Khách E2E", email: u.email, plan: "free" });
    expect(Object.keys(result).sort()).toEqual(["email", "id", "name", "plan"]);
  });

  test("TC-04 chuẩn hoá họ tên và email", async ({ request }) => {
    const lower = newEmail();
    const raw = `  ${lower.replace("e2e-", "E2E-").replace("downbeat.local", "DownBeat.Local")}  `;
    const t = await ok<Tokens>(await register(request, { name: "  Khách Chuẩn Hoá  ", email: raw, plainPassword: PASSWORD }));
    const result = await ok<{ name: string; email: string }>(await me(request, t.token));
    expect(result).toMatchObject({ name: "Khách Chuẩn Hoá", email: lower });
    await ok(await login(request, lower, PASSWORD));
    await ok(await login(request, lower.toUpperCase(), PASSWORD));
  });

  test("TC-05 email đã đăng ký (kể cả viết hoa, kể cả email quản trị)", async ({ request }) => {
    const u = await registerOk(request);
    for (const email of [u.email, u.email.toUpperCase(), ACCOUNTS.admin.email]) {
      await fail(
        await register(request, { name: "Trùng", email, plainPassword: PASSWORD }),
        400,
        "Email đã được đăng ký",
        "EMAIL_EXISTS"
      );
    }
  });

  test("TC-06 kiểm dữ liệu đăng ký, lỗi thì không tạo tài khoản", async ({ request }) => {
    const email = newEmail();
    const base = { name: "Khách Kiểm", email, plainPassword: PASSWORD };
    await fail(await register(request, { ...base, name: "   " }), 400, "Vui lòng nhập họ tên", "BAD_REQUEST");
    await fail(await register(request, { ...base, email: "khong-phai-email" }), 400, "Email không hợp lệ", "BAD_REQUEST");
    await fail(await register(request, { name: base.name, plainPassword: PASSWORD }), 400, "Email không hợp lệ", "BAD_REQUEST");
    const weak = "Mật khẩu phải có từ 8 đến 72 ký tự";
    await fail(await register(request, { ...base, plainPassword: "1234567" }), 400, weak, "WEAK_PASSWORD");
    await fail(await register(request, { ...base, plainPassword: "a".repeat(73) }), 400, weak, "WEAK_PASSWORD");
    await fail(await register(request, { name: base.name, email }), 400, weak, "WEAK_PASSWORD");
    await ok(await register(request, base)); // (a)→(f) không tạo tài khoản nào với email này
  });

  test("TC-07 bỏ qua field do server quản", async ({ request }) => {
    const t = await ok<Tokens>(
      await register(request, {
        name: "Khách Lách",
        email: newEmail(),
        plainPassword: PASSWORD,
        roleId: 1,
        isOperator: 1,
        active: 0,
        hasPassword: 0,
        phone: "0911111111"
      })
    );
    const info = await ok<Record<string, unknown>>(await request.get(url("user/info"), { headers: bearer(t.token) }));
    expect(info).toMatchObject({ roleName: CUSTOMER_ROLE, isOperator: 0, active: 1 });
    expect(info).not.toHaveProperty("phone");
    await fail(
      await request.get(url("role/list"), { headers: bearer(t.token) }),
      403,
      "Bạn không có quyền thực hiện thao tác này! Path: /role/, Action: VIEW",
      "FORBIDDEN"
    );
  });

  test("TC-08 khách hàng bị chặn ở API quản trị", async ({ request }) => {
    const { token } = await registerOk(request);
    const h = { headers: bearer(token) };
    const blocked = [
      await request.get(url("role/list"), h),
      await request.get(url("resource/list"), h),
      await request.get(url("module/list"), h),
      await request.get(url("permission/role"), { ...h, params: { roleId: 1 } }),
      await request.post(url("role/update"), { ...h, data: { name: "x" } })
    ];
    for (const res of blocked) {
      expect(res.status(), res.url()).toBe(403);
      expect((await res.json()).errorCode).toBe("FORBIDDEN");
    }
    expect((await blocked[0].json()).message).toBe("Bạn không có quyền thực hiện thao tác này! Path: /role/, Action: VIEW");
    expect(await ok<unknown[]>(await request.get(url("permission/resource"), h))).toEqual([]);
  });

  test("TC-09 POST /file/upload đã gỡ", async ({ request }) => {
    const { token } = await registerOk(request);
    const admin = await ok<Tokens>(await login(request, ACCOUNTS.admin.email, ACCOUNTS.admin.password));
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
      "base64"
    );
    for (const t of [token, admin.token]) {
      await fail(
        await request.post(url("file/upload"), {
          headers: bearer(t),
          multipart: { file: { name: "a.png", mimeType: "image/png", buffer: png } }
        }),
        404,
        "Không tìm thấy API"
      );
    }
  });

  test("TC-10 đăng ký công khai bỏ qua token hỏng", async ({ request }) => {
    await ok(
      await register(request, { name: "Khách Token", email: newEmail(), plainPassword: PASSWORD }, bearer("abc.def.ghi"))
    );
  });

  test("TC-11 account/me khi chưa đăng nhập hoặc token hỏng", async ({ request }) => {
    const none = await fail(await request.get(url("account/me")), 401, "Chưa đăng nhập");
    expect(none).not.toHaveProperty("errorCode");
    await fail(await me(request, "abc.def.ghi"), 401, "Token không hợp lệ hoặc sai chữ ký");
  });

  test("TC-12 account/me của tài khoản seed và quản trị", async ({ request }) => {
    const free = await ok<Tokens>(await login(request, ACCOUNTS.free.email, ACCOUNTS.free.password));
    expect(await ok(await me(request, free.token))).toMatchObject({
      name: "Khách Miễn Phí",
      email: "free@downbeat.local",
      plan: "free"
    });
    const admin = await ok<Tokens>(await login(request, ACCOUNTS.admin.email, ACCOUNTS.admin.password));
    expect(await ok(await me(request, admin.token))).toMatchObject({ name: "Administrator", plan: "free" });
  });

  test("TC-13 đăng nhập sai, làm mới, đăng xuất", async ({ request }) => {
    const u = await registerOk(request);
    await fail(
      await login(request, u.email, "saimatkhau1"),
      400,
      "Tài khoản hoặc mật khẩu không đúng.",
      "INVALID_AUTHENTICATION_INFO"
    );
    const r2 = await ok<Tokens>(await request.post(url("auth/refresh"), { data: { refreshToken: u.refreshToken } }));
    expect(r2.token).toBeTruthy();
    expect(r2.refreshToken).not.toBe(u.refreshToken);
    expect(await ok(await request.post(url("auth/logout"), { data: { refreshToken: r2.refreshToken } }))).toBe(
      "Đăng xuất thành công"
    );
    await fail(
      await request.post(url("auth/refresh"), { data: { refreshToken: r2.refreshToken } }),
      401,
      "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
      "REFRESH_TOKEN_INVALID"
    );
  });

  test("TC-30 không mở đăng ký khi không có role mặc định hợp lệ", async ({ api, request }) => {
    const find = async (name: string) => (await roles(api)).find((r) => r.name === name)!;
    const attempt = () => register(request, { name: "Khách Đóng", email: newEmail(), plainPassword: PASSWORD });
    const disabled = async () => fail(await attempt(), 403, "Hệ thống không mở đăng ký", "REGISTRATION_DISABLED");
    try {
      // (a) bỏ cờ mặc định của "Khách hàng"
      await ok(await api.post("role/update", { data: { ...(await find(CUSTOMER_ROLE)), isDefault: 0 } }));
      await disabled();
      // (b) đặt nhầm role toàn quyền làm mặc định
      await ok(await api.post("role/update", { data: { ...(await find("Quản trị")), isDefault: 1 } }));
      await disabled();
    } finally {
      await ok(await api.post("role/update", { data: { ...(await find(CUSTOMER_ROLE)), isDefault: 1 } }));
      const admin = await find("Quản trị");
      if (admin.isDefault === 1) await ok(await api.post("role/update", { data: { ...admin, isDefault: 0 } }));
    }
    // (c) trả lại cờ → đăng ký được, gán đúng role Khách hàng
    const t = await ok<Tokens>(await attempt());
    const info = await ok<{ roleName: string }>(await request.get(url("user/info"), { headers: bearer(t.token) }));
    expect(info.roleName).toBe(CUSTOMER_ROLE);
    expect((await roles(api)).filter((r) => r.isDefault === 1).map((r) => r.name)).toEqual([CUSTOMER_ROLE]);
  });
});

// ───────────────────────── Giao diện cửa hàng ─────────────────────────

test.describe("Cửa hàng", () => {
  test("TC-20 đăng ký từ header", async ({ page }) => {
    await openShop(page, "/luts");
    await shopHeader(page).getByRole("button", { name: "Đăng ký", exact: true }).click();
    const d = page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" });
    await expect(d).toBeVisible();

    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(d.getByText("Vui lòng nhập họ tên")).toBeVisible();
    await expect(d.getByText("Vui lòng nhập email")).toBeVisible();
    await expect(d.getByText("Mật khẩu tối thiểu 8 ký tự")).toBeVisible();
    await expect(d.getByText("Bạn cần đồng ý điều khoản để tiếp tục")).toBeVisible();
    await docShot(page, "01-dang-ky-loi-kiem-tra");

    await d.getByLabel("Mật khẩu", { exact: true }).fill(`a1${"a".repeat(71)}`);
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(d.getByText("Mật khẩu tối đa 72 ký tự")).toBeVisible();

    await fillRegister(d, "Khách E2E", newEmail());
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(page.getByText("Đã tạo tài khoản, chào mừng Khách E2E")).toBeVisible();
    await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    await expect(d).toBeHidden();
    await expect(accountButton(page, "Khách E2E")).toBeVisible();
    await expect(shopHeader(page).getByRole("button", { name: "Đăng ký", exact: true })).toHaveCount(0);
    await docShot(page, "02-da-dang-ky");

    expect((await readAuth(page))?.accessToken).toBeTruthy();
    expect(await page.evaluate(() => localStorage.getItem("downbeat-shop-session"))).toBeNull();
  });

  test("TC-21 giữ phiên sau khi tải lại, không nháy nút khách", async ({ page, request }) => {
    const u = await registerOk(request);
    await loadTokens(page, u);
    await page.route("**/api/account/me", async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto("/luts");
    const loading = page.getByRole("status", { name: "Đang tải tài khoản" });
    await expect(loading).toBeVisible();
    await expect(guestLogin(page)).toHaveCount(0);
    await docShot(page, "03-dang-tai-tai-khoan");
    await expect(accountButton(page, "Khách E2E")).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test("TC-22 email đã đăng ký → đăng nhập bằng email đó", async ({ page }) => {
    await openShop(page, "/luts");
    await shopHeader(page).getByRole("button", { name: "Đăng ký", exact: true }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" });
    await fillRegister(reg, "Ai Đó", ACCOUNTS.free.email);
    await reg.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(reg.getByRole("alert")).toContainText("Email đã được đăng ký");
    await expect(reg).toBeVisible();
    await docShot(page, "04-email-da-dang-ky");

    await reg.getByRole("button", { name: "Đăng nhập bằng email này" }).click();
    const d = page.getByRole("dialog", { name: "Đăng nhập" });
    await expect(d).toBeVisible();
    await expect(d.getByLabel("Email")).toHaveValue(ACCOUNTS.free.email);
    const pwd = d.getByLabel("Mật khẩu", { exact: true });
    await expect(pwd).toBeFocused();
    await pwd.pressSequentially(ACCOUNTS.free.password);
    await pwd.press("Enter");
    await expect(page.getByText("Xin chào, Khách Miễn Phí")).toBeVisible();
    await expect(accountButton(page, "Khách Miễn Phí")).toBeVisible();
  });

  // Plan ghi free@downbeat.local; dùng tài khoản mới để lượt sai mật khẩu không dồn vào tài khoản seed (khoá 10 lần / 15 phút).
  test("TC-23 đăng nhập sai rồi đúng", async ({ page, request }) => {
    const u = await registerOk(request, "Khách Đăng Nhập");
    await openShop(page, "/luts");
    await guestLogin(page).click();
    const d = page.getByRole("dialog", { name: "Đăng nhập" });
    await d.getByLabel("Email").fill(u.email);
    await d.getByLabel("Mật khẩu", { exact: true }).fill("saimatkhau1");
    await d.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(d.getByRole("alert")).toHaveText("Tài khoản hoặc mật khẩu không đúng.");
    await expect(d).toBeVisible();
    await docShot(page, "05-dang-nhap-sai");

    await d.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
    await d.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page.getByText("Xin chào, Khách Đăng Nhập")).toBeVisible();
    await expect(d).toBeHidden();
  });

  test("TC-24 menu tài khoản và đăng xuất", async ({ page, request }) => {
    await openShop(page, "/luts", { user: "free" });
    const header = shopHeader(page);
    await expect(header.getByRole("link", { name: "Nâng cấp", exact: true })).toBeVisible();
    await accountButton(page, SHOP_USERS.free.name).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByText("Khách Miễn Phí", { exact: true })).toBeVisible();
    await expect(menu.getByText("free@downbeat.local", { exact: true })).toBeVisible();
    await expect(menu).toContainText("Gói Miễn phí");
    await expect(menu.getByRole("menuitem", { name: "Nâng cấp lên Pro" })).toBeVisible();
    await expect(menu).not.toContainText("Hết hạn");
    await docShot(page, "06-menu-tai-khoan");

    const refreshToken = (await readAuth(page))?.refreshToken;
    expect(refreshToken).toBeTruthy();
    await menu.getByRole("menuitem", { name: "Đăng xuất" }).click();
    await expect(page.getByText("Đã đăng xuất")).toBeVisible();
    await expect(guestLogin(page)).toBeVisible();
    await expect(page).toHaveURL(/\/luts$/);

    await page.reload();
    await expect(guestLogin(page)).toBeVisible();
    // Gọi logout không chờ → đợi backend thu hồi refresh token
    await expect
      .poll(async () => (await request.post(url("auth/refresh"), { data: { refreshToken } })).status())
      .toBe(401);
  });

  test("TC-25 bấm tải khi chưa đăng nhập → đăng ký → tải tiếp", async ({ page }) => {
    await openShop(page, "/luts/noir");
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const d = page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" });
    await expect(d).toBeVisible();
    await expect(d.getByText("Noir", { exact: true })).toBeVisible();
    await fillRegister(d, "Khách Tải Noir", newEmail());
    await docShot(page, "07-dang-ky-de-tai");

    const download = page.waitForEvent("download");
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    expect((await download).suggestedFilename()).toBe("Noir-LUT-DownBeat.zip");
    await expect(d).toBeHidden();
    const done = page.getByRole("dialog", { name: "Đã tải xong" });
    await expect(done).toBeVisible();
    await done.getByRole("button", { name: "Đóng", exact: true }).last().click();
    await expect(accountButton(page, "Khách Tải Noir")).toBeVisible();
  });

  test("TC-26 gói Miễn phí bấm tải LUT Premium", async ({ page }) => {
    await openShop(page, "/luts/kodak-400", { user: "free", ready: "h1" });
    await expect(accountButton(page, SHOP_USERS.free.name)).toBeVisible();
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await page.getByRole("button", { name: "Tải LUT Premium" }).click();
    await expect(page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" })).toBeVisible();
    await page.waitForTimeout(500);
    expect(downloaded).toBe(false);
  });

  test("TC-27 khách hàng mở trang quản trị", async ({ page, request }) => {
    const u = await registerOk(request);
    await loadTokens(page, u);
    await page.goto("/admin");
    await expect(page.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Hệ thống", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Phân quyền", exact: true })).toHaveCount(0);
    await page.goto("/admin/chuc-vu");
    await expect(page.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible({ timeout: 15_000 });
  });

  test("TC-28 phiên hỏng ở cửa hàng không chuyển sang /login", async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => {
        if (sessionStorage.getItem("e2e-bad")) return;
        sessionStorage.setItem("e2e-bad", "1");
        localStorage.setItem(key, value);
      },
      [
        AUTH_KEY,
        JSON.stringify({
          state: { accessToken: "abc.def.ghi", refreshToken: "khong-hop-le", userId: 1, remember: true },
          version: 0
        })
      ] as const
    );
    await page.goto("/luts");
    await expect(guestLogin(page)).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/luts$/);
    await expect.poll(async () => (await readAuth(page))?.accessToken ?? null).toBeNull();
  });

  // Thanh toán giả lập đã thay bằng payOS thật ở lát goi-thanh-toan (xem goi-thanh-toan.spec.ts TC-36):
  // ở đây chỉ còn kiểm đăng ký từ bảng giá thì mở tiếp hộp thoại mua gói.
  test("TC-29 đăng ký từ bảng giá mở tiếp hộp thoại mua gói", async ({ page }) => {
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    await page.getByRole("button", { name: "Chọn gói Pro" }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để mua gói Pro" });
    await expect(reg).toBeVisible();
    await fillRegister(reg, "Khách Mua Gói", newEmail());
    await reg.getByRole("button", { name: "Tạo tài khoản" }).click();

    const pay = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(pay.getByText("Thanh toán qua payOS")).toBeVisible();
    await expect(pay).not.toContainText("Gói chỉ giữ đến khi tải lại trang.");
    await expect(pay.getByRole("button", { name: /^Thanh toán/ })).toBeEnabled();
  });
});
