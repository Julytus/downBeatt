import { AUTH_KEY, expect, loginViaUi, test } from "./support/fixtures";

test("chưa đăng nhập: vào /admin bị chuyển về /login", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
});

test("sai thông tin: báo lỗi chung, không lộ tài khoản có tồn tại hay không", async ({ page }) => {
  // Email ngẫu nhiên: không làm tăng bộ đếm khoá đăng nhập của tài khoản thật
  await loginViaUi(page, { email: `e2e-${Date.now()}@example.com`, password: "wrong-password" });
  await expect(page.getByText("Tài khoản hoặc mật khẩu không đúng.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("đăng nhập → trang quản trị → đăng xuất", async ({ page }) => {
  await loginViaUi(page);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: /Xin chào/ })).toBeVisible();

  const stored = await page.evaluate((key) => localStorage.getItem(key), AUTH_KEY);
  expect(JSON.parse(stored ?? "{}").state?.refreshToken).toBeTruthy();

  await page.goto("/logout");
  await expect(page).toHaveURL(/\/login$/);
  const afterLogout = await page.evaluate((key) => localStorage.getItem(key), AUTH_KEY);
  expect(JSON.parse(afterLogout ?? "{}").state?.accessToken ?? null).toBeNull();
});

test("bỏ 'Ghi nhớ đăng nhập': token chỉ nằm trong sessionStorage", async ({ page }) => {
  await loginViaUi(page, { remember: false });
  await expect(page).toHaveURL(/\/admin$/);

  const [local, session] = await page.evaluate(
    (key) => [localStorage.getItem(key), sessionStorage.getItem(key)],
    AUTH_KEY
  );
  expect(local).toBeNull();
  expect(JSON.parse(session ?? "{}").state?.accessToken).toBeTruthy();
});

test("token hết hạn và refresh thất bại: tự về trang đăng nhập", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({
        state: { accessToken: "expired.jwt.token", refreshToken: "revoked", userId: 1, remember: true },
        version: 0
      })
    );
  }, AUTH_KEY);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 });
});

test("fixture authedPage: vào thẳng trang quản trị, không qua form đăng nhập", async ({ authedPage }) => {
  await authedPage.goto("/admin");
  await expect(authedPage).toHaveURL(/\/admin$/);
  await expect(authedPage.getByRole("heading", { name: /Xin chào/ })).toBeVisible();
});

test("chưa đăng nhập: vào /register không render form đăng ký, hiện trang 404", async ({
  page
}) => {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(page.getByText("Trang bạn đang tìm kiếm không tồn tại.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng ký" })).toHaveCount(0);
});

test("trang login không có link hoặc nút đăng ký", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: /đăng ký/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /đăng ký/i })).toHaveCount(0);
});

test("đang có token mà backend lỗi 5xx: trang quản trị báo lỗi + nút thử lại / đăng xuất, không treo", async ({
  authedPage
}) => {
  let fail = true;
  await authedPage.route("**/user/info", (route) =>
    fail ? route.fulfill({ status: 500, json: { code: 500, message: "Lỗi hệ thống" } }) : route.fallback()
  );
  await authedPage.goto("/login"); // còn token → tự sang /admin
  await expect(authedPage).toHaveURL(/\/admin$/);
  await expect(authedPage.getByRole("heading", { name: "Không kết nối được máy chủ" })).toBeVisible({ timeout: 8000 });

  fail = false; // backend sống lại
  await authedPage.getByRole("button", { name: "Thử lại" }).click();
  await expect(authedPage.getByRole("heading", { name: /Xin chào/ })).toBeVisible();

  fail = true;
  await authedPage.reload();
  await authedPage.getByRole("link", { name: "Đăng xuất" }).click();
  await expect(authedPage).toHaveURL(/\/login$/);
});
