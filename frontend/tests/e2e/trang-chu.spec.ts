import { expect, test, type Page } from "@playwright/test";
import { docShot } from "./support/fixtures";
import { cards, openShop } from "./support/shop";

/**
 * Nghiệm thu plan/trang-chu.md §9 — trang chủ `/`. Từ lát kho-lut, cụm ảnh LUT đọc từ API nên cần backend :9500 + MinIO.
 *   pnpm test:e2e tests/e2e/trang-chu.spec.ts --reporter=line
 * Lát này không có endpoint (§5) nên không có nhóm "API".
 */

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 400, height: 860 };
test.use({ viewport: DESKTOP });

const HERO = "Màu điện ảnh cho mọi khung hình";
/** Tiêu đề 2 dòng: cho phép có / không có khoảng trắng giữa hai dòng trong tên đọc. */
const R = {
  creators: /^Màu sắc phía sau\s*những nhà sáng tạo nổi bật$/,
  values: "Màu thật, từ người chỉnh màu thật",
  authors: /^Nơi quy tụ những colorist\s*độc lập hàng đầu$/,
  collage: /^Sáng tạo,\s*là bản năng của chúng tôi$/,
  search: /^Tìm màu,\s*bằng chính lời của bạn$/,
  features: /^Công cụ mạnh mẽ, cộng đồng\s*và sự an tâm$/,
  license: "Cấp phép an tâm",
  plans: /^Gói cho mọi kiểu\s*nhà sáng tạo$/,
  story: /^Kể câu chuyện của bạn\s*bằng màu sắc$/,
  faq: "Câu hỏi thường gặp"
};

const region = (page: Page, name: string | RegExp) =>
  page.getByRole("region", typeof name === "string" ? { name, exact: true } : { name });
const banner = (page: Page) => page.getByRole("banner");
const mainNav = (page: Page) => page.getByRole("navigation", { name: "Danh mục chính" });
const searchForm = (page: Page) => page.getByRole("search", { name: "Tìm màu bằng lời" });

const openHome = (page: Page, opts: Parameters<typeof openShop>[2] = {}) =>
  openShop(page, "/", { ready: "h1", ...opts });

/** Cuộn sao cho đầu khối nằm sát mép trên (đã qua hero). */
async function scrollToRegion(page: Page, name: string | RegExp) {
  await region(page, name).evaluate((el) => el.scrollIntoView({ block: "start" }));
}

const ROOT_URL = /^https?:\/\/[^/]+\/$/;

test.describe("trang chủ", () => {
  test("TC-01 mở / ra trang chủ, không chuyển hướng", async ({ page }) => {
    await openHome(page);
    await expect(page).toHaveURL(ROOT_URL);
    await expect(page).toHaveTitle("DownBeat | Kho LUT chỉnh màu cho nhà sáng tạo");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HERO);
    await expect(region(page, R.creators)).toBeVisible();
    await expect(region(page, R.values)).toBeVisible();
    await expect(region(page, R.faq)).toBeVisible();
    await docShot(page, "01-trang-chu-desktop-sang");
  });

  test("TC-02 ô danh mục ở hero", async ({ page }) => {
    await openHome(page);
    const hero = region(page, HERO);
    for (const name of ["Điện ảnh", "Phim nhựa", "Cổ điển", "Đen trắng", "Du lịch"]) {
      await expect(hero.getByRole("link", { name, exact: true })).toHaveCount(1);
    }
    await hero.getByRole("link", { name: "Phim nhựa", exact: true }).click();
    await expect(page).toHaveURL(/\/luts\/danh-muc\/phim-nhua$/);
  });

  test("TC-03 hero: cam kết + nút chính", async ({ page }) => {
    await openHome(page);
    const hero = region(page, HERO);
    for (const t of [
      "Bản quyền rõ ràng",
      "Hơn 5.000 nhà sáng tạo tin dùng",
      "Tải không giới hạn",
      "File .cube cho mọi phần mềm"
    ]) {
      await expect(hero.getByText(t, { exact: true })).toBeVisible();
    }
    await hero.getByRole("link", { name: "Khám phá kho LUT" }).click();
    await expect(page).toHaveURL(/\/luts$/);
  });

  test("TC-04 menu header ẩn ở đầu trang, hiện khi cuộn", async ({ page }) => {
    await openHome(page);
    await expect(mainNav(page).getByRole("link", { name: "LUTs" })).toBeHidden();
    await scrollToRegion(page, R.creators);
    const links = mainNav(page).getByRole("link");
    await expect(links).toHaveText(["Âm nhạc", "Hiệu ứng âm thanh", "Video stock", "Đồ hoạ chuyển động", "LUTs"]);
    await docShot(page, "02-header-khi-cuon");
    await mainNav(page).getByRole("link", { name: "LUTs" }).click();
    await expect(page).toHaveURL(/\/luts$/);
  });

  test("TC-04b mục menu chưa có: Sắp ra mắt", async ({ page }) => {
    await openHome(page);
    await scrollToRegion(page, R.creators);
    const music = mainNav(page).getByRole("link", { name: "Âm nhạc" });
    await expect(music).toHaveAttribute("aria-disabled", "true");
    await music.hover();
    await expect(page.getByRole("tooltip", { name: "Sắp ra mắt" })).toBeVisible();
    await music.click({ force: true }); // aria-disabled: Playwright coi là disabled
    await expect(page).toHaveURL(ROOT_URL);
  });

  test("TC-05 nút tài khoản trên header (khách)", async ({ page }) => {
    await openHome(page);
    await banner(page).getByRole("button", { name: "Đăng ký" }).click();
    await expect(page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await banner(page).getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page.getByRole("dialog", { name: "Đăng nhập" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await banner(page).getByRole("link", { name: "Bảng giá" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
  });

  test("TC-06 header khi đã đăng nhập", async ({ page }) => {
    await openHome(page, { user: "free" });
    await expect(banner(page).getByRole("button", { name: "Đăng ký" })).toHaveCount(0);
    await expect(banner(page).getByRole("button", { name: "Tài khoản Khách Miễn Phí" })).toBeVisible();
  });

  test("TC-07 logo về trang chủ", async ({ page }) => {
    await openShop(page, "/luts");
    await page.getByRole("link", { name: "DownBeat - về trang chủ" }).first().click();
    await expect(page).toHaveURL(ROOT_URL);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HERO);
  });

  test("TC-08 băng nhà sáng tạo + phần mềm", async ({ page }) => {
    await openHome(page);
    const creators = region(page, R.creators);
    const names = ["Linh Vlog", "Hùng Travel", "Mai Films", "Tuấn Lens", "Ngọc Ánh", "Khoa Studio", "Bảo Trần", "Hà Phương"];
    // Mỗi tên chỉ đọc 1 lần: đếm phần tử lá có đúng chữ đó và không nằm trong vùng aria-hidden
    const counts = await creators.evaluate((root, list) => {
      const leaves = [...root.querySelectorAll("*")].filter((el) => el.children.length === 0);
      return list.map(
        (n) => leaves.filter((el) => el.textContent?.trim() === n && !el.closest('[aria-hidden="true"]')).length
      );
    }, names);
    expect(counts).toEqual(names.map(() => 1));
    // Bản lặp để chạy vòng phải có (aria-hidden)
    await expect(creators.locator('[aria-hidden="true"]').getByText("Linh Vlog", { exact: true })).toHaveCount(1);

    await expect(creators.getByText("Dùng được với", { exact: true })).toBeVisible();
    for (const s of ["DaVinci Resolve", "Premiere Pro", "Final Cut Pro", "CapCut"]) {
      await expect(creators.getByRole("link", { name: s, exact: true })).toBeVisible();
    }
    for (const s of ["After Effects", "Lightroom", "Photoshop", "OBS Studio"]) {
      await expect(creators.getByText(s, { exact: true })).toBeVisible();
    }
    // Chỉ chữ, không logo hãng
    await expect(
      creators.getByRole("img", { name: /DaVinci|Premiere|Final Cut|CapCut|After Effects|Lightroom|Photoshop|OBS/ })
    ).toHaveCount(0);

    await creators.getByRole("link", { name: "DaVinci Resolve", exact: true }).click();
    await expect(page).toHaveURL(/\/luts\/danh-muc\/davinci-resolve$/);
  });

  test("TC-09 dải hồng", async ({ page }) => {
    await openHome(page);
    const band = region(page, R.values);
    for (const t of ["bàn tay con người", "colorist thật", "mức giá công bằng"]) {
      await expect(band.getByText(t, { exact: true })).toBeVisible();
    }
    await expect(band.getByRole("link", { name: "Khám phá kho LUT" })).toBeVisible();
    await band.getByRole("link", { name: "Xem bảng giá" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
  });

  test("TC-10 thẻ colorist dẫn tới tìm kiếm", async ({ page }) => {
    await openHome(page);
    const authors = region(page, R.authors);
    await expect(authors.getByRole("link")).toHaveCount(7);
    await docShot(page, "03-colorist");
    await authors.getByRole("link", { name: /^Analog Lab/ }).click();
    await expect(page).toHaveURL(/\/luts\?q=Analog(\+|%20)Lab$/);
    await expect(cards(page).getByRole("heading", { name: "Kodak 400" })).toBeVisible();
    await expect(cards(page).getByRole("heading", { name: "Noir", exact: true })).toHaveCount(0);
  });

  test("TC-11 ghép ảnh LUT phổ biến", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" }); // ảnh đứng yên để bấm ổn định
    await openHome(page);
    const collage = region(page, R.collage);
    await expect(collage.getByRole("link")).toHaveCount(12);
    await expect(collage.getByRole("link", { name: "Xanh Điện Ảnh", exact: true })).toBeVisible();
    await expect(collage.getByRole("link", { name: "Vlog Tươi", exact: true })).toBeVisible();
    await collage.getByRole("link", { name: "Xanh Điện Ảnh", exact: true }).click();
    await expect(page).toHaveURL(/\/luts\/xanh-dien-anh$/);
  });

  test("TC-12 tìm bằng lời: trống thì không cho tìm", async ({ page }) => {
    await openHome(page);
    const form = searchForm(page);
    const input = form.getByLabel("Mô tả video của bạn");
    const submit = form.getByRole("button", { name: "Tìm LUT" });
    await expect(input).toHaveValue("");
    await expect(submit).toBeDisabled();
    await input.fill("   ");
    await expect(submit).toBeDisabled();
    await input.press("Enter");
    await expect(page).toHaveURL(ROOT_URL);
  });

  test("TC-13 tìm bằng lời: gõ rồi tìm", async ({ page }) => {
    await openHome(page);
    const form = searchForm(page);
    await form.getByLabel("Mô tả video của bạn").fill("cưới");
    await docShot(page, "04-tim-bang-loi");
    await form.getByRole("button", { name: "Tìm LUT" }).click();
    await expect(page).toHaveURL(/\/luts\?q=(c%C6%B0%E1%BB%9Bi|cưới)$/);
    await expect(cards(page).getByRole("heading", { name: "Ngày Cưới" })).toBeVisible();
  });

  test("TC-14 tìm bằng lời: bấm gợi ý + Enter", async ({ page }) => {
    await openHome(page);
    const form = searchForm(page);
    for (const chip of ["Hoàng hôn", "Cưới", "Neon", "Vintage"]) {
      await expect(form.getByRole("button", { name: chip, exact: true })).toBeVisible();
    }
    await form.getByRole("button", { name: "Neon", exact: true }).click();
    const input = form.getByLabel("Mô tả video của bạn");
    await expect(input).toHaveValue("Neon");
    await expect(input).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/luts\?q=Neon$/);
    await expect(cards(page).getByRole("heading", { name: "Neo Tokyo" })).toBeVisible();
  });

  test("TC-15 băng tính năng chạy vô hạn", async ({ page }) => {
    await openHome(page);
    const features = region(page, R.features);
    await features.scrollIntoViewIfNeeded();
    // Bản sao để quấn vòng bị ẩn khỏi cây truy cập → vẫn chỉ 8 thẻ
    await expect(features.getByRole("heading", { level: 3 })).toHaveCount(8);
    const prev = features.getByRole("button", { name: "Trước", exact: true });
    const next = features.getByRole("button", { name: "Sau", exact: true });
    await expect(prev).toBeEnabled();
    await expect(next).toBeEnabled();
    await docShot(page, "05-tinh-nang");

    const first = features.getByRole("heading", { level: 3, name: /^Người thật,\s*hỗ trợ thật$/ });
    const x = async () => (await first.boundingBox())!.x;

    // Tự trôi sang trái
    const x0 = await x();
    await page.waitForTimeout(800);
    expect(await x()).toBeLessThan(x0 - 10);

    // Rê chuột vào băng thì dừng
    await first.hover({ force: true }); // thẻ đang trôi nên không chờ "đứng yên"
    await page.waitForTimeout(300);
    const x1 = await x();
    await page.waitForTimeout(800);
    expect(Math.abs((await x()) - x1)).toBeLessThan(2);

    // Bấm "Sau" quá 8 thẻ vẫn bấm được (không bao giờ tới cuối)
    for (let i = 0; i < 10; i++) {
      await next.click();
      await expect(next).toBeEnabled();
    }
    await prev.click();
    await expect(prev).toBeEnabled();
  });

  test("TC-16 dải xanh giấy phép", async ({ page }) => {
    await openHome(page);
    await expect(
      region(page, R.license).getByText("Không khiếu nại bản quyền. Không rủi ro pháp lý.", { exact: true })
    ).toBeVisible();
  });

  test("TC-17 bảng giá rút gọn — khách", async ({ page }) => {
    await openHome(page);
    const plans = region(page, R.plans);
    for (const name of ["Miễn phí", "Pro", "Studio"]) {
      await expect(plans.getByRole("article", { name, exact: true })).toBeVisible();
    }
    await expect(plans.getByRole("article", { name: "Pro", exact: true }).getByText("99.000đ", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Theo năm" })).toHaveCount(0);
    await docShot(page, "06-bang-gia");
    await plans.getByRole("button", { name: "Chọn gói Pro" }).click();
    await expect(page.getByRole("dialog", { name: "Tạo tài khoản để mua gói Pro" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await plans.getByRole("link", { name: "So sánh chi tiết các gói" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
  });

  test("TC-18 bảng giá rút gọn — đã đăng nhập", async ({ page }) => {
    await openHome(page, { user: "free" });
    await region(page, R.plans).getByRole("button", { name: "Chọn gói Pro" }).click();
    const pay = page.getByRole("dialog", { name: "Mua gói Pro" });
    await expect(pay).toBeVisible();
    await expect(pay.getByText("99.000đ", { exact: true })).toBeVisible(); // chu kỳ tháng
  });

  test("TC-19 lời mời cuối", async ({ page }) => {
    await openHome(page);
    await region(page, R.story).getByRole("button", { name: "Bắt đầu miễn phí" }).click();
    await expect(page.getByRole("dialog", { name: "Tạo tài khoản DownBeat" })).toBeVisible();
    await page.keyboard.press("Escape");

    await openHome(page, { user: "free" });
    const story = region(page, R.story);
    await expect(story.getByRole("button", { name: "Bắt đầu miễn phí" })).toHaveCount(0);
    await story.getByRole("link", { name: "Khám phá kho LUT" }).click();
    await expect(page).toHaveURL(/\/luts$/);
  });

  test("TC-20 FAQ mở / đóng", async ({ page }) => {
    await openHome(page);
    const faq = region(page, R.faq);
    const q1 = faq.getByRole("button", { name: "DownBeat có miễn phí không?" });
    const q2 = faq.getByRole("button", { name: "Thanh toán gói như thế nào?" });
    const a1 = faq.getByText(/LUT có dấu ★ cần gói Pro hoặc Studio/);
    const a2 = faq.getByText(/Quét mã VietQR qua payOS/);
    await expect(faq.getByRole("button", { expanded: false })).toHaveCount(6);
    await q1.click();
    await expect(q1).toHaveAttribute("aria-expanded", "true");
    await expect(a1).toBeVisible();
    await q2.click();
    await expect(q1).toHaveAttribute("aria-expanded", "true");
    await expect(q2).toHaveAttribute("aria-expanded", "true");
    await expect(a2).toBeVisible();
    await docShot(page, "07-faq");
    await q1.click();
    await expect(q1).toHaveAttribute("aria-expanded", "false");
    await expect(a1).toBeHidden();
  });

  test("TC-21 mobile 400px", async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await openHome(page);
    await expect(banner(page).getByRole("button", { name: "Đăng ký" })).toBeVisible();
    await expect(banner(page).getByRole("button", { name: "Đăng nhập" })).toBeVisible();
    await expect(banner(page).getByRole("button", { name: "Mở menu" })).toBeVisible();
    await expect(mainNav(page)).toBeHidden();

    const hero = region(page, HERO);
    const b1 = (await hero.getByRole("link", { name: "Điện ảnh", exact: true }).boundingBox())!;
    const b2 = (await hero.getByRole("link", { name: "Phim nhựa", exact: true }).boundingBox())!;
    const b3 = (await hero.getByRole("link", { name: "Cổ điển", exact: true }).boundingBox())!;
    expect(Math.round(b1.y)).toBe(Math.round(b2.y));
    expect(b3.y).toBeGreaterThan(b1.y + b1.height - 1);
    await docShot(page, "08-trang-chu-mobile");

    // Cuộn hết trang để mọi khối (và ảnh lazy) đều đã hiện, rồi đo cuộn ngang
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

    await page.evaluate(() => window.scrollTo(0, 0));
    await banner(page).getByRole("button", { name: "Mở menu" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "LUTs", exact: true })).toBeVisible();
  });

  test("TC-22 giảm chuyển động", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHome(page);
    await expect(region(page, R.collage).getByRole("link")).toHaveCount(12); // hết Skeleton
    const animated = (name: string | RegExp) =>
      region(page, name).evaluate(
        (root) => [root, ...root.querySelectorAll("*")].filter((el) => getComputedStyle(el).animationName !== "none").length
      );
    expect(await animated(R.creators)).toBe(0);
    expect(await animated(R.collage)).toBe(0);

    const input = searchForm(page).getByLabel("Mô tả video của bạn");
    await expect(input).toHaveAttribute("placeholder", "Vlog du lịch Đà Lạt buổi sáng");
    await page.waitForTimeout(3000);
    await expect(input).toHaveAttribute("placeholder", "Vlog du lịch Đà Lạt buổi sáng");
  });

  test("TC-22b có chuyển động khi không bật giảm chuyển động", async ({ page }) => {
    await openHome(page);
    const animated = await region(page, R.creators).evaluate(
      (root) => [...root.querySelectorAll("*")].filter((el) => getComputedStyle(el).animationName !== "none").length
    );
    expect(animated).toBeGreaterThan(0); // băng nhà sáng tạo đang chạy
  });

  test("TC-23 nút sáng / tối trên header", async ({ page }) => {
    await openHome(page, { theme: "light" });
    await banner(page).getByRole("button", { name: "Chuyển giao diện tối" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(banner(page).getByRole("button", { name: "Chuyển giao diện sáng" })).toBeVisible();
    const headerBg = await banner(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(headerBg).not.toBe("rgb(255, 255, 255)");
    await expect(region(page, R.values)).toHaveCSS("background-color", "rgb(246, 184, 209)");
    await expect(region(page, R.license)).toHaveCSS("background-color", "rgb(34, 56, 42)");
    await docShot(page, "09-trang-chu-desktop-toi");
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(region(page, R.values)).toHaveCSS("background-color", "rgb(246, 184, 209)");
  });

  test("TC-24 ảnh đúng nguồn đã chọn", async ({ page }) => {
    await openHome(page);
    await expect(
      region(page, HERO).getByRole("link", { name: "Phim nhựa", exact: true }).locator("img")
    ).toHaveAttribute("src", /picsum\.photos\/id\/250\//);
    await expect(region(page, R.creators).locator('img[src*="picsum.photos/id/823/"]').first()).toBeAttached();
    await expect(region(page, R.collage).getByRole("link")).toHaveCount(12);
    const collage = await region(page, R.collage).elementHandle();
    const seeded = await page.evaluate(
      (col) =>
        [...document.querySelectorAll("img")]
          .filter((img) => img.src.includes("picsum.photos/seed/"))
          .filter((img) => !col?.contains(img) && !img.closest("footer"))
          .map((img) => img.src),
      collage
    );
    expect(seeded).toEqual([]);
  });
});
