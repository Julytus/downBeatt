import path from "node:path";
import {
  test as base,
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page
} from "@playwright/test";

/**
 * Fixture dùng chung cho mọi spec. Cần backend local đang chạy (:9500) với seed admin (profile local).
 * Đổi tài khoản / địa chỉ: E2E_EMAIL, E2E_PASSWORD, E2E_API_URL.
 */
export const ADMIN = {
  email: process.env.E2E_EMAIL ?? "admin@downbeat.local",
  password: process.env.E2E_PASSWORD ?? "Admin@123"
};
export type Account = { email: string; password: string };

/**
 * Tài khoản seed local (backend/app/src/main/resources/db/seed/V1_1__seed_auth.sql).
 * admin = role operator (toàn quyền), noaccess = role không có quyền nào,
 * free = khách hàng (role "Khách hàng", seed V5_1__seed_khach_hang.sql).
 */
export const ACCOUNTS = {
  admin: ADMIN,
  noaccess: { email: "noaccess@downbeat.local", password: "Admin@123" },
  free: { email: "free@downbeat.local", password: "Admin@123" }
} satisfies Record<string, Account>;

export const API_URL = process.env.E2E_API_URL ?? "http://localhost:9500/api";
/** Key localStorage/sessionStorage của `useAuthStore` (lib/stores/auth.ts). */
export const AUTH_KEY = "auth-storage";

/**
 * Chụp ảnh màn hình cho tài liệu báo cáo; chỉ chụp khi có E2E_DOC_SHOTS (thư mục đích, tính từ frontend/).
 * Ví dụ: E2E_DOC_SHOTS=../docs/chuc-nang/img/<slug> pnpm test:e2e tests/e2e/<slug>.spec.ts
 */
export async function docShot(page: Page, name: string) {
  const dir = process.env.E2E_DOC_SHOTS;
  if (!dir) return;
  // Chụp toàn trang: layout cuộn trong khung con (và dialog khoá cuộn body) nên `fullPage` chỉ ra 1 màn hình.
  // Đo chiều cao thật của khung cuộn lớn nhất, nới viewport tạm thời rồi trả lại như cũ.
  const viewport = page.viewportSize();
  const fullHeight = await page.evaluate(() => {
    let max = document.documentElement.scrollHeight;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      if (!/(auto|scroll)/.test(getComputedStyle(el).overflowY)) continue;
      const top = el.getBoundingClientRect().top + window.scrollY;
      max = Math.max(max, Math.ceil(top + el.scrollHeight + (window.innerHeight - el.getBoundingClientRect().bottom)));
    }
    return max;
  });
  const grow = viewport && fullHeight > viewport.height;
  if (grow) {
    await page.setViewportSize({ width: viewport.width, height: Math.min(fullHeight, 12000) });
    await page.waitForTimeout(400); // ảnh lazy-load trong phần vừa lộ ra
  }
  try {
    await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
  } finally {
    if (grow) await page.setViewportSize(viewport);
  }
}

/** Đăng nhập qua form — chỉ dùng khi chính luồng đăng nhập là thứ cần test. */
export async function loginViaUi(
  page: Page,
  { email = ADMIN.email, password = ADMIN.password, remember = true } = {}
) {
  await page.goto("/login");
  await page.locator("#identifier").fill(email);
  await page.locator("#password").fill(password);
  if (!remember) {
    await page.getByLabel("Ghi nhớ đăng nhập").uncheck();
  }
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

async function fetchTokens(request: APIRequestContext, account: Account = ADMIN) {
  const res = await request.post(`${API_URL}/user/authenticate`, {
    data: { email: account.email, plainPassword: account.password }
  });
  expect(
    res.ok(),
    `Đăng nhập API ${account.email} thất bại (${res.status()}) — backend đã chạy chưa, đã có seed chưa?`
  ).toBeTruthy();
  const body = await res.json();
  return body.result as { token: string; refreshToken: string; userId: number };
}

/** Token + userId của một tài khoản . */
export async function accountTokens(account: Account = ADMIN) {
  const anon = await playwrightRequest.newContext();
  try {
    return await fetchTokens(anon, account);
  } finally {
    await anon.dispose();
  }
}

async function newApiContext(account: Account) {
  const { token } = await accountTokens(account);
  return playwrightRequest.newContext({
    baseURL: `${API_URL}/`,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` }
  });
}

/**
 * Nạp token của `account` vào storage trước khi trang chạy (bỏ qua form login).
 * Gọi trước `page.goto`. Chỉ nạp khi storage trống: sau khi test tự đăng xuất thì không bị nạp lại.
 */
export async function signInAs(page: Page, account: Account = ADMIN) {
  const tokens = await fetchTokens(page.request, account);
  const state = {
    accessToken: tokens.token,
    refreshToken: tokens.refreshToken,
    userId: tokens.userId,
    remember: true
  };
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [AUTH_KEY, JSON.stringify({ state, version: 0 })] as const
  );
}

type Fixtures = {
  /** Gọi thẳng backend bằng token admin để chuẩn bị / dọn dữ liệu. Path KHÔNG có "/" đầu: `api.get("user/info")`. */
  api: APIRequestContext;
  /** Như `api` nhưng bằng tài khoản khác: `const api2 = await apiAs(ACCOUNTS.noaccess)`. Tự dispose cuối test. */
  apiAs: (account: Account) => Promise<APIRequestContext>;
  /** Trang đã đăng nhập sẵn bằng admin (nạp token vào storage, bỏ qua form login). */
  authedPage: Page;
};

export const test = base.extend<Fixtures>({
  api: async ({ playwright }, provide) => {
    const anon = await playwright.request.newContext();
    const { token } = await fetchTokens(anon);
    await anon.dispose();

    const api = await playwright.request.newContext({
      baseURL: `${API_URL}/`,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` }
    });
    await provide(api);
    await api.dispose();
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright bắt buộc destructure tham số fixture
  apiAs: async ({}, provide) => {
    const contexts: APIRequestContext[] = [];
    await provide(async (account) => {
      const ctx = await newApiContext(account);
      contexts.push(ctx);
      return ctx;
    });
    await Promise.all(contexts.map((ctx) => ctx.dispose()));
  },

  authedPage: async ({ page }, provide) => {
    await signInAs(page, ADMIN);
    await provide(page);
  }
});

export { expect };
