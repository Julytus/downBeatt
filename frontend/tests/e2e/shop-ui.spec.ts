import { expect, test, type Page } from "@playwright/test";
import { cards, GRID, loadAllLuts, openShop, report } from "./support/shop";
import {
  findA11yViolations,
  findBrokenImages,
  findClippedText,
  findHorizontalOverflow,
  findOverlaps,
  findSmallTargets,
  scrollThrough,
  scrollToBottom,
  VIEWPORTS,
  watchRuntimeErrors,
  type ViewportName
} from "./support/ui-audit";

/**
 * Quét lỗi giao diện khu cửa hàng: mọi trang × 4 khổ màn hình × sáng/tối + axe WCAG AA.
 * Cần backend :9500 + MinIO (kho LUT đọc từ API, seed kho-lut).
 *   pnpm test:e2e tests/e2e/shop-ui.spec.ts --reporter=line
 * Luồng tương tác (tải, đăng ký, thanh toán…) nằm ở shop-flows.spec.ts.
 */

/** Các trang con ngoài /luts cần quét bố cục */
const PAGES = [
  { name: "chi tiết LUT", path: "/luts/kodak-400", ready: "h1" },
  { name: "danh mục", path: "/luts/danh-muc/dien-anh", ready: GRID.replace("Danh sách LUT", "Danh sách LUT Điện ảnh") },
  { name: "bảng giá", path: "/pricing", ready: "#plan-pro" }
];

async function audit(page: Page, errors: string[]) {
  return {
    "Tràn ngang": await findHorizontalOverflow(page),
    "Ảnh hỏng": await findBrokenImages(page),
    "Chữ bị cắt": await findClippedText(page),
    "Đè nhau ở header": await findOverlaps(page, "#root header"),
    "Vùng bấm quá nhỏ": await findSmallTargets(page),
    "Lỗi runtime": [...errors]
  };
}

const softReport = (issues: Record<string, string[]>, prefix = "") => {
  for (const [name, list] of Object.entries(issues))
    expect.soft(list, `${prefix}${name}:\n  ${list.join("\n  ")}`).toEqual([]);
};

// ───────────────────────── Ma trận khổ màn hình × giao diện ─────────────────────────

for (const vpName of Object.keys(VIEWPORTS) as ViewportName[]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`${vpName} ${VIEWPORTS[vpName].width}px · ${theme}`, () => {
      test.use({ viewport: VIEWPORTS[vpName] });

      test("/luts: không tràn, không cắt chữ, không đè, ảnh đủ, không lỗi runtime", async ({ page }, testInfo) => {
        const errors = watchRuntimeErrors(page);
        await openShop(page, "/luts", { theme });
        await testInfo.attach("đầu trang", { body: await page.screenshot(), contentType: "image/png" });

        await loadAllLuts(page);
        await scrollThrough(page);
        const issues = await audit(page, errors);
        softReport({ ...issues, "Đè nhau ở thanh lọc": await findOverlaps(page, 'section[aria-label="Bộ lọc"]') });
      });

      test("các trang con (chi tiết, danh mục, bảng giá) không lỗi bố cục", async ({ page }, testInfo) => {
        const errors = watchRuntimeErrors(page);
        for (const p of PAGES) {
          errors.length = 0;
          await openShop(page, p.path, { theme, ready: p.ready });
          await scrollThrough(page);
          await testInfo.attach(p.name, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
          softReport(await audit(page, errors), `[${p.name}] `);
        }
      });

      test("cuộn tới cuối: header dính trên, sidebar & nền phủ hết, footer hiện", async ({ page }, testInfo) => {
        await openShop(page, "/luts", { theme });
        await loadAllLuts(page);
        await scrollToBottom(page);
        await testInfo.attach("cuối trang", { body: await page.screenshot(), contentType: "image/png" });

        const vp = VIEWPORTS[vpName];
        const header = await page.locator("#root header").first().boundingBox();
        expect(header?.y, "header phải dính ở đỉnh").toBeCloseTo(0, 0);
        await expect(page.getByText(/© 2026 DownBeat/)).toBeInViewport();

        // Góc dưới trái/phải màn hình vẫn thuộc khung cửa hàng (không lộ nền khác)
        const outside = await page.evaluate(
          ({ w, h }) =>
            [
              [4, h - 4],
              [w - 20, h - 4]
            ]
              .map(([x, y]) => document.elementFromPoint(x, y))
              .filter((el) => !el?.closest(".shop"))
              .map((el) => el?.tagName ?? "null"),
          { w: vp.width, h: vp.height }
        );
        expect(outside, "có vùng ngoài khung cửa hàng lộ ra ở đáy màn hình").toEqual([]);

        if (vp.width >= 1024) {
          const aside = await page.getByRole("complementary", { name: "Menu chính" }).boundingBox();
          expect(aside?.y, "sidebar phải dính ở đỉnh").toBeCloseTo(0, 0);
          expect(aside?.height, "sidebar phải cao bằng màn hình").toBeCloseTo(vp.height, 0);
          await expect(page.getByRole("button", { name: "Thu gọn menu" })).toBeInViewport();
        }
      });
    });
  }
}

// ───────────────────────── Accessibility (axe) ─────────────────────────

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe WCAG AA · ${theme}`, () => {
    for (const vpName of ["mobile", "desktop"] as const) {
      test(`trang · ${vpName}`, async ({ page }) => {
        await page.setViewportSize(VIEWPORTS[vpName]);
        await openShop(page, "/luts", { theme });
        report("/luts", await findA11yViolations(page));
        for (const p of PAGES) {
          await openShop(page, p.path, { theme, ready: p.ready });
          report(p.name, await findA11yViolations(page));
        }
      });
    }

    test("hộp thoại, menu tài khoản, gợi ý tìm kiếm", async ({ page }) => {
      await page.setViewportSize(VIEWPORTS.desktop);
      await openShop(page, "/luts/kodak-400", { theme, ready: "h1" });

      await page.getByRole("button", { name: "Đăng ký" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: "Tạo tài khoản" }).click(); // hiện lỗi validate
      report("hộp thoại đăng ký (có lỗi)", await findA11yViolations(page));
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Đăng nhập" }).click();
      report("hộp thoại đăng nhập", await findA11yViolations(page));
      await page.keyboard.press("Escape");

      await page.getByRole("searchbox", { name: "Tìm kiếm" }).click();
      await expect(page.getByRole("region", { name: "Gợi ý tìm kiếm" }).getByRole("link").first()).toBeVisible();
      report("gợi ý tìm kiếm", await findA11yViolations(page));
      await page.keyboard.press("Escape");

      await openShop(page, "/luts/kodak-400", { theme, user: "free", ready: "h1" });
      await page.getByRole("button", { name: "Tải LUT Premium" }).click();
      await expect(page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" })).toBeVisible();
      report("hộp thoại nâng cấp", await findA11yViolations(page));
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: /^Tài khoản/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      report("menu tài khoản", await findA11yViolations(page));
      await page.keyboard.press("Escape");

      await openShop(page, "/pricing", { theme, user: "free", ready: "#plan-pro" });
      await page.getByRole("button", { name: "Chọn gói Pro" }).click();
      await expect(page.getByRole("dialog", { name: "Mua gói Pro" })).toBeVisible();
      report("hộp thoại thanh toán", await findA11yViolations(page));
    });
  });
}

// ───────────────────────── Mobile ─────────────────────────

test.describe("mobile", () => {
  test.use({ viewport: VIEWPORTS.mobile, hasTouch: true });

  test("menu trượt: mở, đóng bằng Esc, tự đóng khi chọn mục", async ({ page }) => {
    await openShop(page);
    await expect(page.getByRole("complementary", { name: "Menu chính" })).toBeHidden();
    await page.getByRole("button", { name: "Mở menu" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("link", { name: "LUTs" })).toBeVisible();
    report("Tràn ngang khi mở menu", await findHorizontalOverflow(page));
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await page.getByRole("button", { name: "Mở menu" }).click();
    await sheet.getByRole("link", { name: "Bảng giá" }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/pricing$/);
  });

  test("menu thả xuống và hộp thoại nằm gọn trong màn hình", async ({ page }) => {
    await openShop(page);
    const inside = async (box: { x: number; width: number } | null, what: string) => {
      expect(box!.x, `${what} tràn trái`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${what} tràn phải`).toBeLessThanOrEqual(VIEWPORTS.mobile.width);
    };
    for (const name of [/Phong cách/, /^Sắp xếp/]) {
      await page.getByRole("button", { name }).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await inside(await menu.boundingBox(), "menu");
      await page.keyboard.press("Escape");
    }
    await page.getByRole("button", { name: "Đăng ký" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await inside(await dialog.boundingBox(), "hộp thoại");
    report("Tràn ngang khi mở hộp thoại", await findHorizontalOverflow(page));
  });

  test("thẻ LUT trên màn hình cảm ứng vẫn mở được trang chi tiết", async ({ page }) => {
    await openShop(page);
    await cards(page).first().getByRole("link").tap();
    await expect(page).toHaveURL(/\/luts\/xanh-dien-anh$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Xanh Điện Ảnh");
  });
});
