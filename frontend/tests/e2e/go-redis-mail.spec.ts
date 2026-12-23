import { request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import {
  ACCOUNTS,
  ADMIN,
  API_URL,
  AUTH_KEY,
  accountTokens,
  docShot,
  expect,
  loginViaUi,
  test,
  type Account
} from "./support/fixtures";

/**
 * Nghiệm thu plan/go-redis-mail.md: refresh token lưu MySQL, bộ đếm đăng nhập sai trong bộ nhớ,
 * bỏ quên mật khẩu (OTP + mail). TC-14 / TC-15 chạy tay ở bước review backend (cần dừng container / restart).
 *   E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/go-redis-mail.spec.ts -g "API" --reporter=line
 */

const MSG_SESSION_EXPIRED = "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại";
const MSG_BAD_LOGIN = "Tài khoản hoặc mật khẩu không đúng.";
const MSG_LOCKED = "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau ít phút";
const MSG_UNAUTHENTICATED = "Chưa đăng nhập";

type Tokens = { token: string; refreshToken: string; userId: number };

async function anon(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL: `${API_URL}/` });
}

async function withAnon<T>(fn: (ctx: APIRequestContext) => Promise<T>): Promise<T> {
  const ctx = await anon();
  try {
    return await fn(ctx);
  } finally {
    await ctx.dispose();
  }
}

const authenticate = (ctx: APIRequestContext, email: string, password: string) =>
  ctx.post("user/authenticate", { data: { email, plainPassword: password } });

const refresh = (ctx: APIRequestContext, refreshToken: string) =>
  ctx.post("auth/refresh", { data: { refreshToken } });

const logout = (ctx: APIRequestContext, refreshToken: string) =>
  ctx.post("auth/logout", { data: { refreshToken } });

async function expectSessionExpired(res: Awaited<ReturnType<typeof refresh>>) {
  expect(res.status()).toBe(401);
  expect((await res.json()).message).toBe(MSG_SESSION_EXPIRED);
}

async function login(account: Account): Promise<Tokens> {
  return accountTokens(account);
}

test.describe("API", () => {
  test.describe.configure({ mode: "serial" });

  test("TC-01 đăng nhập cấp cặp token", async () => {
    await withAnon(async (ctx) => {
      const res = await authenticate(ctx, ADMIN.email, ADMIN.password);
      expect(res.status()).toBe(200);
      const { result } = await res.json();
      expect(result.token).toBeTruthy();
      expect(result.refreshToken).toBeTruthy();
      expect(result.userId).toBeGreaterThan(0);
    });
  });

  test("TC-02 TC-03 refresh xoay vòng token, token cũ chỉ dùng được 1 lần", async () => {
    const { refreshToken: r1 } = await login(ADMIN);
    await withAnon(async (ctx) => {
      // TC-02
      const res = await refresh(ctx, r1);
      expect(res.status()).toBe(200);
      const { result } = await res.json();
      expect(result.token).toBeTruthy();
      expect(result.refreshToken).toBeTruthy();
      expect(result.refreshToken).not.toBe(r1);
      expect(result.userId).toBeGreaterThan(0);
      const r2: string = result.refreshToken;

      // TC-03
      await expectSessionExpired(await refresh(ctx, r1));
      const again = await refresh(ctx, r2);
      expect(again.status()).toBe(200);
      await logout(ctx, (await again.json()).result.refreshToken);
    });
  });

  test("TC-04 đăng xuất thu hồi phiên", async () => {
    const { refreshToken } = await login(ADMIN);
    await withAnon(async (ctx) => {
      const out = await logout(ctx, refreshToken);
      expect(out.status()).toBe(200);
      expect((await out.json()).result).toBe("Đăng xuất thành công");
      await expectSessionExpired(await refresh(ctx, refreshToken));
    });
  });

  test("TC-05 refresh token rác / rỗng → 401", async () => {
    await withAnon(async (ctx) => {
      await expectSessionExpired(await refresh(ctx, "khong-hop-le"));
      await expectSessionExpired(await refresh(ctx, ""));
    });
  });

  test("TC-06 logout token rác vẫn 200", async () => {
    await withAnon(async (ctx) => {
      const res = await logout(ctx, "khong-hop-le");
      expect(res.status()).toBe(200);
      expect((await res.json()).result).toBe("Đăng xuất thành công");
    });
  });

  test("TC-07 đổi mật khẩu thu hồi mọi phiên", async () => {
    const account = ACCOUNTS.noaccess;
    const newPassword = "Admin@1234";
    const a = await login(account);
    const b = await login(account);
    const ctxA = await playwrightRequest.newContext({
      baseURL: `${API_URL}/`,
      extraHTTPHeaders: { Authorization: `Bearer ${a.token}` }
    });
    let changed = false;
    try {
      const upd = await ctxA.post("user/update-password", {
        params: { oldPassword: account.password, newPassword }
      });
      expect(upd.status()).toBe(200);
      changed = true;

      await withAnon(async (ctx) => {
        await expectSessionExpired(await refresh(ctx, b.refreshToken));
        await expectSessionExpired(await refresh(ctx, a.refreshToken));
      });
    } finally {
      await ctxA.dispose();
      if (changed) {
        // Đổi lại mật khẩu gốc để các test khác dùng được noaccess
        const fresh = await login({ email: account.email, password: newPassword });
        const ctx = await playwrightRequest.newContext({
          baseURL: `${API_URL}/`,
          extraHTTPHeaders: { Authorization: `Bearer ${fresh.token}` }
        });
        try {
          const back = await ctx.post("user/update-password", {
            params: { oldPassword: newPassword, newPassword: account.password }
          });
          expect(back.status()).toBe(200);
        } finally {
          await ctx.dispose();
        }
      }
    }
    await withAnon(async (ctx) => {
      expect((await authenticate(ctx, account.email, account.password)).status()).toBe(200);
    });
  });

  test("TC-08 TC-09 khoá sau 10 lần sai, không phân biệt hoa thường / khoảng trắng", async () => {
    const email = `e2e-lock-${Date.now()}@example.com`;
    await withAnon(async (ctx) => {
      for (let i = 1; i <= 10; i++) {
        const res = await authenticate(ctx, email, "sai-mat-khau");
        expect(res.status(), `lần sai thứ ${i}`).toBe(400);
        expect((await res.json()).message).toBe(MSG_BAD_LOGIN);
      }
      const locked = await authenticate(ctx, email, "sai-mat-khau");
      expect(locked.status()).toBe(429);
      expect((await locked.json()).message).toBe(MSG_LOCKED);

      // TC-09
      const variant = await authenticate(ctx, `  ${email.toUpperCase()}  `, "sai-mat-khau");
      expect(variant.status()).toBe(429);
      expect((await variant.json()).message).toBe(MSG_LOCKED);
    });
  });

  test("TC-10 đăng nhập đúng xoá bộ đếm", async () => {
    const account = ACCOUNTS.noaccess;
    await withAnon(async (ctx) => {
      for (let round = 1; round <= 2; round++) {
        for (let i = 1; i <= 9; i++) {
          const res = await authenticate(ctx, account.email, "sai-mat-khau");
          expect(res.status(), `vòng ${round}, lần sai ${i}`).toBe(400);
        }
        const ok = await authenticate(ctx, account.email, account.password);
        expect(ok.status(), `vòng ${round}, đăng nhập đúng`).toBe(200);
        await logout(ctx, (await ok.json()).result.refreshToken);
      }
    });
  });

  for (const [id, path] of [
    ["TC-11", "auth/forgot-password"],
    ["TC-12", "auth/reset-password"]
  ] as const) {
    test(`${id} /${path} đã xoá: không token 401, có token 404`, async ({ api }) => {
      await withAnon(async (ctx) => {
        const res = await ctx.post(path, { data: { email: ADMIN.email } });
        expect(res.status()).toBe(401);
        expect((await res.json()).message).toBe(MSG_UNAUTHENTICATED);
      });
      const authed = await api.post(path, { data: { email: ADMIN.email } });
      expect(authed.status()).toBe(404);
    });
  }

  test("TC-13 healthcheck UP (không phụ thuộc Redis / Mail)", async () => {
    await withAnon(async (ctx) => {
      const res = await ctx.get("actuator/health");
      expect(res.status()).toBe(200);
      expect((await res.json()).status).toBe("UP");
    });
  });
});

test.describe("Giao diện", () => {
  test("TC-16 trang đăng nhập không còn 'Quên mật khẩu?', vẫn đăng nhập được", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("Ghi nhớ đăng nhập")).toBeVisible();
    await expect(page.getByRole("link", { name: "Quên mật khẩu?" })).toHaveCount(0);
    await expect(page.getByText("Quên mật khẩu")).toHaveCount(0);
    await docShot(page, "01-dang-nhap-quan-tri");

    await loginViaUi(page);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: /Xin chào/ })).toBeVisible();
  });

  test("TC-17 route /forgot-password đã xoá → trang 404", async ({ page }) => {
    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
    await expect(page.getByText("Trang bạn đang tìm kiếm không tồn tại.")).toBeVisible();
    await expect(page.locator("#email")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Gửi mã OTP" })).toHaveCount(0);
    await docShot(page, "02-forgot-password-404");
  });

  test("TC-18 hộp thoại đăng nhập cửa hàng không còn 'Quên mật khẩu?'", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Đăng nhập" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Hiện mật khẩu")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Quên mật khẩu?" })).toHaveCount(0);
    await expect(dialog.getByText("Quên mật khẩu")).toHaveCount(0);
    await docShot(page, "03-dang-nhap-cua-hang");
  });

  test("TC-19 FE tự gia hạn phiên bằng refresh token lưu MySQL", async ({ page }) => {
    const { refreshToken, userId } = await accountTokens(ADMIN);
    await page.goto("/login");
    await page.evaluate(
      ([key, rt, uid]) => {
        localStorage.setItem(
          key,
          JSON.stringify({
            state: { accessToken: "expired.jwt.token", refreshToken: rt, userId: uid, remember: true },
            version: 0
          })
        );
      },
      [AUTH_KEY, refreshToken, userId] as const
    );

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: /Xin chào/ })).toBeVisible({ timeout: 10_000 });

    const stored = await page.evaluate((key) => localStorage.getItem(key), AUTH_KEY);
    const state = JSON.parse(stored ?? "{}").state ?? {};
    expect(state.accessToken).toBeTruthy();
    expect(state.accessToken).not.toBe("expired.jwt.token");
    expect(state.refreshToken).not.toBe(refreshToken);
  });
});
