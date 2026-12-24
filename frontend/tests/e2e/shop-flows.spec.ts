import { expect, test, type Page } from "@playwright/test";
import { API_URL } from "./support/fixtures";
import { cardByTitle, cards, newEmail, openShop, report, skipPreferenceStep, TOTAL_LUTS } from "./support/shop";
import { findOverlaps, VIEWPORTS } from "./support/ui-audit";

/**
 * Luồng tương tác khu cửa hàng. Kho LUT và tài khoản cần backend :9500 + MinIO (seed kho-lut, V5_1); gói vẫn giả lập:
 * duyệt / lọc / tìm kiếm, trang chi tiết, khoá tải LUT Premium, đăng ký / đăng nhập, mua gói.
 *   pnpm test:e2e tests/e2e/shop-flows.spec.ts --reporter=line
 */

test.use({ viewport: VIEWPORTS.desktop });

const dialog = (page: Page) => page.getByRole("dialog");

async function fillLogin(page: Page, email: string, password = "matkhau123") {
  await dialog(page).getByLabel("Email").fill(email);
  await dialog(page).getByLabel("Mật khẩu", { exact: true }).fill(password);
  await dialog(page).getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

// ───────────────────────── Duyệt kho ─────────────────────────

test.describe("kho LUT", () => {
  test("/ là trang chủ (không còn chuyển về /luts)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Màu điện ảnh cho mọi khung hình");
    await expect(page).not.toHaveURL(/\/luts/);
  });

  test("link 'Bỏ qua menu' hiện khi Tab lần đầu", async ({ page }) => {
    await openShop(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Bỏ qua menu" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
  });

  test("thẻ LUT: rê chuột và focus bàn phím đều hiện tên + nút", async ({ page }) => {
    await openShop(page);
    const first = cards(page).first();
    const overlay = first.locator("h3").locator("..");
    await expect(overlay).toHaveCSS("opacity", "0");
    await first.hover();
    await expect(overlay).toHaveCSS("opacity", "1");
    await expect(first.getByRole("heading")).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(overlay).toHaveCSS("opacity", "0");
    await first.getByRole("link").focus();
    await expect(overlay).toHaveCSS("opacity", "1");
  });

  test("ảnh trước/sau trên thẻ: đường chia theo chuột rồi trở về", async ({ page }) => {
    await openShop(page);
    const card = cards(page).first();
    const graded = card.locator("img[data-graded]");
    const before = await graded.evaluate((el) => (el as HTMLElement).style.clipPath);
    // Khối gợi ý (xep-hang-goi-y) nằm trên lưới: cuộn thẻ vào khung nhìn rồi mới rê chuột theo toạ độ
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await expect.poll(() => graded.evaluate((el) => (el as HTMLElement).style.clipPath)).not.toBe(before);
    await page.mouse.move(0, 0);
    await expect.poll(() => graded.evaluate((el) => (el as HTMLElement).style.clipPath)).toBe(before);
  });

  test("'Xem thêm' một lần rồi tự tải khi cuộn, hết dữ liệu thì dừng", async ({ page }) => {
    await openShop(page);
    await expect(cards(page)).toHaveCount(12);
    await page.getByRole("button", { name: "Xem thêm" }).click();
    await expect(cards(page)).toHaveCount(24);
    await expect(page.getByRole("button", { name: "Xem thêm" })).toBeHidden(); // đã chuyển sang tự tải
    await page.getByRole("status").scrollIntoViewIfNeeded();
    await expect(cards(page)).toHaveCount(TOTAL_LUTS);
    await expect(page.getByRole("status")).toBeHidden(); // không còn trang để tải
  });

  test("lọc: tìm kiếm, từ khoá, phong cách, sắp xếp → URL + kết quả", async ({ page }) => {
    await openShop(page);
    await page.getByRole("searchbox", { name: "Tìm kiếm", exact: true }).fill("analog");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=analog/);
    await expect(cards(page)).toHaveCount(6);
    await expect(page.getByRole("searchbox", { name: /Tìm LUT theo phong cách/ })).toHaveValue("analog");

    await page.getByLabel("Thêm từ khoá").fill("phim");
    await page.keyboard.press("Enter");
    await expect(cards(page)).toHaveCount(3);
    await page.getByRole("button", { name: /Bỏ lọc “analog”/ }).click();
    await page.getByRole("button", { name: "Bỏ lọc phim" }).click();
    await expect(cards(page)).toHaveCount(12);

    await page.getByRole("button", { name: /Phong cách/ }).click();
    await page.getByRole("menuitemcheckbox", { name: "Đen trắng" }).click();
    await page.keyboard.press("Escape");
    await expect(cards(page)).toHaveCount(3);

    await page.getByRole("button", { name: /^Sắp xếp/ }).click();
    await page.getByRole("menuitemradio", { name: "Phổ biến nhất" }).click();
    await expect(page).toHaveURL(/sort=popular/);
    await expect(cards(page).first().getByRole("heading")).toHaveText("Noir");
  });

  test("không có kết quả → 'Xoá bộ lọc'; tham số URL sai bị bỏ qua", async ({ page }) => {
    await openShop(page, "/luts?q=khongtontai", { ready: "#shop-main" });
    await expect(page.getByText("Không tìm thấy LUT phù hợp")).toBeVisible();
    await page.getByRole("button", { name: "Xoá bộ lọc" }).click();
    await expect(page).toHaveURL(/\/luts$/);
    await expect(cards(page)).toHaveCount(12);
    await page.goto("/luts?sort=sai&style=%5B%22khong-co%22%5D&kw=123");
    await expect(cards(page)).toHaveCount(12);
  });

  test("gợi ý tìm kiếm: từ khoá phổ biến, LUT khớp, không có kết quả, Esc đóng", async ({ page }) => {
    await openShop(page);
    const box = page.getByRole("searchbox", { name: "Tìm kiếm", exact: true });
    const panel = page.getByRole("region", { name: "Gợi ý tìm kiếm" });
    await box.click();
    await expect(panel.getByText("Tìm kiếm phổ biến")).toBeVisible();
    await expect(panel.getByRole("link")).toHaveCount(4);

    await box.fill("zzz");
    await expect(panel.getByText("Không có kết quả cho “zzz”")).toBeVisible();
    await panel.getByRole("button", { name: "cưới" }).click();
    await expect(page).toHaveURL(/q=c%C6%B0%E1%BB%9Bi|q=cưới/);
    await expect(panel).toBeHidden();

    await box.fill("kodak");
    await expect(panel.getByRole("link", { name: /Kodak 400/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await box.click();
    await panel.getByRole("link", { name: /Kodak 400/ }).click();
    await expect(page).toHaveURL(/\/luts\/kodak-400$/);
  });

  test("danh mục: chip ở /luts → trang danh mục chỉ có LUT thuộc danh mục", async ({ page }) => {
    await openShop(page);
    await page.getByRole("link", { name: "Đám cưới", exact: true }).click();
    await expect(page).toHaveURL(/\/luts\/danh-muc\/dam-cuoi$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("LUT Đám cưới");
    await expect(cards(page, 'ul[aria-label="Danh sách LUT Đám cưới"]')).toHaveCount(3);
    await page.getByRole("navigation", { name: "Đường dẫn" }).getByRole("link", { name: "Kho LUT" }).click();
    await expect(page).toHaveURL(/\/luts$/);
  });

  test("danh mục / LUT không tồn tại → trang 404 trong khung cửa hàng", async ({ page }) => {
    await openShop(page, "/luts/danh-muc/khong-co");
    await expect(page.getByRole("heading", { name: "Không tìm thấy danh mục" })).toBeVisible();
    await page.goto("/luts/khong-co-lut-nay");
    await expect(page.getByRole("heading", { name: "Không tìm thấy LUT" })).toBeVisible();
    await page.getByRole("link", { name: "Về kho LUT" }).click();
    await expect(page).toHaveURL(/\/luts$/);
  });

  test("FAQ mở/đóng được; footer có link danh mục", async ({ page }) => {
    await openShop(page);
    const q = page.getByText("LUT có dấu ★ là gì?");
    await q.click();
    await expect(page.getByText(/chỉ thành viên gói Pro hoặc Studio mới tải được/)).toBeVisible();
    await page.getByRole("navigation", { name: "Liên kết cuối trang" }).getByRole("link", { name: "LUT phim nhựa" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("LUT Phim nhựa");
  });
});

// ───────────────────────── Trang chi tiết ─────────────────────────

test.describe("chi tiết LUT", () => {
  test("bấm thẻ → khung chờ → trang chi tiết đủ thông tin + LUT liên quan", async ({ page }) => {
    await openShop(page);
    const skeleton = page.getByLabel("Đang tải LUT", { exact: true });
    // API thật trả < 150ms (pendingMs) nên làm chậm để khung chờ kịp hiện
    await page.route("**/api/lut/public/get**", async (r) => {
      await new Promise((res) => setTimeout(res, 800));
      await r.continue();
    });
    await cardByTitle(page, "Sử Thi").getByRole("link").first().click(); // LUT Premium, ảnh trước / sau
    await skeleton.waitFor({ state: "visible", timeout: 2000 });
    await expect(skeleton).toBeHidden();

    await expect(page).toHaveURL(/\/luts\/su-thi$/);
    await expect(page).toHaveTitle(/Sử Thi – LUT Premium/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sử Thi");
    await expect(page.getByText("LUT Premium", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tải LUT Premium" })).toBeVisible();
    await expect(page.getByText(/LUT này cần gói/)).toBeVisible();
    await expect(page.getByRole("list", { name: "Danh mục của LUT" }).getByRole("link").first()).toBeVisible();
    await expect(cards(page, 'ul[aria-label="LUT liên quan"]')).toHaveCount(12);
    await expect(cards(page, 'ul[aria-label="LUT liên quan"]').getByRole("heading", { name: "Sử Thi" })).toHaveCount(0);
  });

  test("LUT xem trước bằng video: trang chi tiết có video, thẻ phát video khi rê chuột", async ({ page }) => {
    await openShop(page);
    const card = cardByTitle(page, "Chuẩn Điện Ảnh"); // previewType = VIDEO
    await expect(card.getByRole("img", { name: "Có video xem trước" })).toBeVisible();
    await expect(card.locator("video")).toHaveCount(0); // chưa tải video khi chưa rê chuột
    await card.hover();
    await expect(card.locator("video")).toHaveCount(1);
    await page.mouse.move(0, 0);
    await expect(card.locator("video")).toHaveCount(0);

    await card.getByRole("link").first().click();
    const video = page.getByLabel("Chuẩn Điện Ảnh: video xem trước sau khi áp LUT");
    await expect(video).toBeVisible();
    await expect(page.getByRole("slider")).toHaveCount(0);
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).readyState)).toBeGreaterThan(0);

    // LUT ảnh trước / sau vẫn có thanh so sánh, không có video
    await page.goto("/luts/noir");
    await expect(page.getByRole("slider", { name: "Vị trí so sánh trước / sau" })).toBeVisible();
    await expect(page.locator("main video")).toHaveCount(0);
  });

  test("thanh so sánh kéo được bằng chuột và phím mũi tên", async ({ page }) => {
    await openShop(page, "/luts/noir");
    const slider = page.getByRole("slider", { name: "Vị trí so sánh trước / sau" });
    await expect(slider).toHaveAttribute("aria-valuenow", "55");
    await slider.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(slider).toHaveAttribute("aria-valuenow", "53");
    await page.keyboard.press("End");
    await expect(slider).toHaveAttribute("aria-valuenow", "100");

    const box = (await slider.locator("..").boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2);
    await page.mouse.up();
    await expect.poll(async () => Number(await slider.getAttribute("aria-valuenow"))).toBeLessThan(15);
  });
});

// ───────────────────────── Tải LUT & khoá Premium ─────────────────────────

test.describe("tải LUT", () => {
  test("chưa đăng nhập: bấm tải → đăng ký kèm thẻ LUT → tạo tài khoản → tải file .zip", async ({ page }) => {
    await openShop(page, "/luts/noir");
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const d = page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" });
    await expect(d).toBeVisible();
    await expect(d.getByText("Noir", { exact: true })).toBeVisible();

    // Validate phía client
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(d.getByText("Vui lòng nhập họ tên")).toBeVisible();
    await expect(d.getByText("Mật khẩu tối thiểu 8 ký tự")).toBeVisible();
    await expect(d.getByText("Bạn cần đồng ý điều khoản để tiếp tục")).toBeVisible();
    await expect(d.getByLabel("Họ tên")).toHaveAttribute("aria-invalid", "true");

    await d.getByLabel("Họ tên").fill("Nguyễn Văn Test");
    await d.getByLabel("Email").fill(newEmail());
    await d.getByLabel("Mật khẩu", { exact: true }).fill("matkhau123");
    await d.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
    const download = page.waitForEvent("download");
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    expect((await download).suggestedFilename()).toBe("Noir-LUT-DownBeat.zip");
    await expect(d).toBeHidden();
    const done = page.getByRole("dialog", { name: "Đã tải xong" });
    await expect(done).toBeVisible();
    await done.getByRole("button", { name: "Đóng", exact: true }).last().click();
    await expect(page.getByRole("button", { name: "Tài khoản Nguyễn Văn Test" })).toBeVisible();
  });

  test("email đã đăng ký → báo lỗi, không đóng hộp thoại", async ({ page }) => {
    await openShop(page);
    await page.getByRole("button", { name: "Đăng ký" }).click();
    const d = dialog(page);
    await d.getByLabel("Họ tên").fill("Trùng Email");
    await d.getByLabel("Email").fill("free@downbeat.local");
    await d.getByLabel("Mật khẩu", { exact: true }).fill("matkhau123");
    await d.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
    await d.getByRole("button", { name: "Tạo tài khoản" }).click();
    await expect(d.getByRole("alert")).toContainText("Email đã được đăng ký");
  });

  test("gói Miễn phí: LUT thường tải được, LUT ★ mở hộp thoại nâng cấp → bảng giá", async ({ page }) => {
    await openShop(page, "/luts", { user: "free" });
    const free = cardByTitle(page, "Xanh Điện Ảnh");
    await free.hover();
    const dl = page.waitForEvent("download");
    await free.getByRole("button", { name: "Tải Xanh Điện Ảnh" }).click();
    expect((await dl).suggestedFilename()).toBe("Xanh-Dien-Anh-LUT-DownBeat.zip");
    const done = page.getByRole("dialog", { name: "Đã tải xong" });
    await expect(done).toBeVisible();
    await done.getByRole("button", { name: "Đóng", exact: true }).last().click();
    await expect(done).toBeHidden();

    const premium = cardByTitle(page, "Sử Thi"); // ★
    await expect(premium.getByRole("img", { name: "Premium" })).toBeVisible();
    await premium.hover();
    await premium.getByRole("button", { name: "Tải Sử Thi" }).click();
    const d = page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" });
    await expect(d).toBeVisible();
    await d.getByRole("link", { name: "Xem bảng giá" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(d).toBeHidden();
  });

  test("đăng nhập sai → báo lỗi; đăng nhập đúng từ nút tải LUT → tải luôn", async ({ page, request }) => {
    // Tài khoản mới mỗi lần chạy: tránh dồn lượt sai mật khẩu (khoá 15 phút) vào tài khoản seed
    const email = newEmail();
    const reg = await request.post(`${API_URL}/account/register`, {
      data: { name: "Khách Tải", email, plainPassword: "matkhau123" }
    });
    expect(reg.ok()).toBeTruthy();

    await openShop(page, "/luts/noir");
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    await dialog(page).getByRole("button", { name: "Đăng nhập", exact: true }).click(); // chuyển sang đăng nhập
    await expect(page.getByRole("dialog", { name: "Đăng nhập" })).toBeVisible();

    await fillLogin(page, email, "saimatkhau1");
    await expect(dialog(page).getByRole("alert")).toHaveText("Tài khoản hoặc mật khẩu không đúng.");

    const dl = page.waitForEvent("download");
    await fillLogin(page, email);
    expect((await dl).suggestedFilename()).toBe("Noir-LUT-DownBeat.zip");
    const done = page.getByRole("dialog", { name: "Đã tải xong" });
    await expect(done).toBeVisible();
    await done.getByRole("button", { name: "Đóng", exact: true }).last().click();
    await expect(page.getByRole("button", { name: "Tài khoản Khách Tải" })).toBeVisible();
  });
});
// Đăng xuất từ menu tài khoản: xem tai-khoan-khach.spec.ts TC-24

// ───────────────────────── Bảng giá & mua gói ─────────────────────────

test.describe("bảng giá", () => {
  test("đổi chu kỳ tháng / năm cập nhật giá", async ({ page }) => {
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    const pro = page.getByRole("article", { name: "Pro" });
    await expect(pro.getByText("79.000đ", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Theo tháng" }).click();
    await expect(page.getByRole("button", { name: "Theo tháng" })).toHaveAttribute("aria-pressed", "true");
    await expect(pro.getByText("99.000đ", { exact: true })).toBeVisible();
  });

  // Thanh toán thật (payOS) và tải LUT ★ sau khi mua: goi-thanh-toan.spec.ts TC-36, TC-40.
  test("chưa đăng nhập chọn Pro → đăng ký → hộp thoại mua gói", async ({ page }) => {
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    await page.getByRole("button", { name: "Chọn gói Pro" }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để mua gói Pro" });
    await reg.getByLabel("Họ tên").fill("Người Mua");
    await reg.getByLabel("Email").fill(newEmail());
    await reg.getByLabel("Mật khẩu", { exact: true }).fill("matkhau123");
    await reg.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
    await reg.getByRole("button", { name: "Tạo tài khoản" }).click();

    const pay = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(pay.getByText("948.000đ", { exact: true })).toBeVisible();
    await expect(pay.getByText("Thanh toán qua payOS")).toBeVisible();
    await expect(pay.getByRole("button", { name: "Thanh toán 948.000đ" })).toBeEnabled();
  });

  test("bảng so sánh cuộn ngang trên mobile, không làm tràn trang", async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.mobile);
    await openShop(page, "/pricing", { ready: "#plan-pro" });
    const scroller = page.locator("[data-scroll-x]");
    const { scrollWidth, clientWidth } = await scroller.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth
    }));
    expect(scrollWidth).toBeGreaterThan(clientWidth);
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth).toBeLessThanOrEqual(VIEWPORTS.mobile.width);
  });
});

// ───────────────────────── Sidebar & giao diện ─────────────────────────

test.describe("sidebar & giao diện", () => {
  test("thu gọn sidebar: còn icon, có tooltip, nhớ sau khi tải lại", async ({ page }) => {
    await openShop(page);
    const aside = page.getByRole("complementary", { name: "Menu chính" });
    await page.getByRole("button", { name: "Thu gọn menu" }).click();
    await expect.poll(async () => (await aside.boundingBox())?.width).toBe(72);
    await aside.getByRole("link", { name: "LUTs" }).hover();
    await expect(page.getByRole("tooltip", { name: "LUTs" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Mở rộng menu" })).toBeVisible();
    report("Đè nhau ở sidebar thu gọn", await findOverlaps(page, 'aside[aria-label="Menu chính"] ul'));
  });

  test("đổi giao diện tối/sáng và nhớ lựa chọn", async ({ page }) => {
    await openShop(page);
    await page.getByRole("button", { name: "Chuyển giao diện tối" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const bg = await page.locator(".shop").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(27, 29, 36)");
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
