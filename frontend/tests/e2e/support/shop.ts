import { expect, type Page } from "@playwright/test";
import { ACCOUNTS, API_URL, AUTH_KEY } from "./fixtures";
import { THEME_KEY } from "./ui-audit";

/**
 * Tiện ích chung cho test khu cửa hàng. Kho LUT (lát kho-lut) và tài khoản (lát tai-khoan-khach) đọc từ
 * backend thật (:9500 + MinIO); gói / thanh toán / tải file vẫn là dữ liệu giả (lib/mock/account.ts).
 */

export const GRID = 'ul[aria-label="Danh sách LUT"]';
export const cards = (page: Page, grid = GRID) => page.locator(`${grid} > li:not([aria-hidden])`);
/** Thẻ LUT theo tên (không dựa vào thứ tự sắp xếp). */
export const cardByTitle = (page: Page, title: string, grid = GRID) =>
  cards(page, grid).filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/** Số LUT đã xuất bản trong seed V3_1 (backend/app/src/main/resources/db/seed/V3_1__seed_kho_lut.sql) */
export const TOTAL_LUTS = 36;

/** Tài khoản khách seed local (V5_1): gói Miễn phí. Gói Pro thật chờ lát goi-thanh-toan. */
export const SHOP_USERS = {
  free: { ...ACCOUNTS.free, name: "Khách Miễn Phí" }
} as const;

/** Email sinh mới mỗi lần gọi, dùng để đăng ký (dọn tay: DELETE FROM user_app WHERE email LIKE 'e2e-%@downbeat.local'). */
export const newEmail = () => `e2e-${Date.now()}${Math.floor(Math.random() * 10000)}@downbeat.local`;

interface OpenOptions {
  theme?: "light" | "dark";
  /** Đăng nhập sẵn (nạp token thật vào auth-storage) */
  user?: keyof typeof SHOP_USERS;
  /** Đăng nhập sẵn bằng token có sẵn (ví dụ khách vừa đăng ký trong test); bỏ qua `user` */
  tokens?: { token: string; refreshToken: string; userId: number };
  /** Chờ phần tử này hiện (mặc định: lưới LUT nếu là trang /luts) */
  ready?: string;
}

const openCount = new WeakMap<Page, number>();

/**
 * Mở một trang cửa hàng với trạng thái sạch. Trạng thái ban đầu chỉ đặt ở lần tải đầu tiên sau
 * mỗi lần gọi (cờ sessionStorage riêng) để test "nhớ sau khi tải lại" không bị ghi đè, còn gọi
 * openShop lần nữa trong cùng test thì đặt lại trạng thái mới.
 */
export async function openShop(page: Page, path = "/luts", opts: OpenOptions = {}) {
  const n = (openCount.get(page) ?? 0) + 1;
  openCount.set(page, n);
  let auth: string | null = null;
  if (opts.tokens) {
    const t = opts.tokens;
    auth = JSON.stringify({
      state: { accessToken: t.token, refreshToken: t.refreshToken, userId: t.userId, remember: true },
      version: 0
    });
  } else if (opts.user) {
    const account = SHOP_USERS[opts.user];
    const res = await page.request.post(`${API_URL}/user/authenticate`, {
      data: { email: account.email, plainPassword: account.password }
    });
    expect(res.ok(), `Đăng nhập ${account.email} thất bại (${res.status()}) — đã có seed V5_1 chưa?`).toBeTruthy();
    const t = (await res.json()).result;
    auth = JSON.stringify({
      state: { accessToken: t.token, refreshToken: t.refreshToken, userId: t.userId, remember: true },
      version: 0
    });
  }
  await page.addInitScript(
    ([key, theme, authKey, authJson, flag]) => {
      try {
        if (sessionStorage.getItem(flag)) return;
        sessionStorage.setItem(flag, "1");
        localStorage.setItem(key, theme);
        localStorage.removeItem("downbeat-shop-ui");
        localStorage.removeItem("downbeat-mock-users");
        localStorage.removeItem("downbeat-shop-session");
        if (authJson) localStorage.setItem(authKey, authJson);
        else localStorage.removeItem(authKey);
      } catch {
        /* bỏ qua */
      }
    },
    [THEME_KEY, opts.theme ?? "light", AUTH_KEY, auth, `e2e-init-${n}`] as const
  );
  await page.goto(path);
  const ready = opts.ready ?? (path.startsWith("/luts") && !/\/luts\/[^?]/.test(path) ? GRID : "#shop-main");
  await expect(page.locator(ready).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/** Bấm "Xem thêm" rồi cuộn tới khi tải hết `total` LUT (cuộn vô hạn). */
export async function loadAllLuts(page: Page, total = TOTAL_LUTS, grid = GRID) {
  await page.getByRole("button", { name: "Xem thêm" }).click();
  await expect
    .poll(
      async () => {
        // Cuộn tới điểm kích hoạt tải thêm (nằm ngay dưới lưới, phía trên FAQ / footer)
        await page.evaluate(() => document.querySelector('[role="status"]')?.scrollIntoView({ block: "end" }));
        return cards(page, grid).count();
      },
      { timeout: 15_000, intervals: [300] }
    )
    .toBe(total);
}

export const report = (name: string, issues: string[]) =>
  expect(issues, `${name}:\n  ${issues.join("\n  ")}`).toEqual([]);

/** Tiêu đề hộp thoại bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2). */
export const PREFERENCE_TITLE = "Bạn thích phong cách màu nào?";

/**
 * Bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2): bấm "Bỏ qua" để đi tiếp luồng cũ
 * (tải / mở hộp thoại lưu bộ sưu tập / đóng). Dùng cho các test đăng ký qua giao diện có từ trước.
 */
export async function skipPreferenceStep(page: Page) {
  const d = page.getByRole("dialog", { name: PREFERENCE_TITLE });
  await expect(d).toBeVisible();
  await d.getByRole("button", { name: "Bỏ qua", exact: true }).click();
  await expect(d).toBeHidden();
}

/** Hàng thẻ của khối gợi ý ở đầu `/luts` (plan xep-hang-goi-y §6.1). */
export const FOR_YOU_LIST = 'ul[aria-label="Gợi ý LUT"]';
/** Các thẻ trong khối gợi ý, theo thứ tự hiển thị. */
export const forYouItems = (page: Page) => page.locator(`${FOR_YOU_LIST} > li`);
