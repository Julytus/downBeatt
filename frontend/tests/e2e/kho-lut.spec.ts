import type { APIRequestContext, Page } from "@playwright/test";
import { API_URL, AUTH_KEY, docShot, expect, test } from "./support/fixtures";
import { cardByTitle, cards, GRID, openShop, TOTAL_LUTS } from "./support/shop";

/**
 * Nghiệm thu plan/kho-lut.md §9 — kho LUT đọc từ backend thật (6 endpoint công khai) + ảnh / video trên MinIO.
 * Cần backend :9500 đã chạy Flyway V3 + seed V3_1, và đã chạy `python tools/seed/kho-lut/build.py`.
 *   Chỉ API:   E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/kho-lut.spec.ts -g "API" --reporter=line
 *   Toàn bộ:   pnpm test:e2e tests/e2e/kho-lut.spec.ts --reporter=line
 */

const LUT = `${API_URL}/lut/public`;
const CAT = `${API_URL}/lut-category/public`;
const MINIO = process.env.E2E_MINIO_URL ?? "http://localhost:9020";

type Params = Record<string, string | number | boolean>;

interface LutJson {
  id: number;
  slug: string;
  title: string;
  creatorName: string;
  style: string;
  isPremium: number;
  previewType: "BEFORE_AFTER" | "VIDEO";
  coverUrl: string;
  beforeUrl?: string;
  afterUrl?: string;
  previewVideoUrl?: string;
  fileSizeKb: number;
  lutSize: number;
  downloadCount: number;
  publishedTime: string;
  categories: string[];
  tags: string[];
  [k: string]: unknown;
}
interface Paged {
  total: number;
  page: number;
  items: LutJson[];
}

/** GET không kèm token. `query` cho phép tham số lặp lại (keywords=a&keywords=b). */
async function get(request: APIRequestContext, url: string, query: Params | string = {}, headers?: Record<string, string>) {
  const qs = typeof query === "string" ? query : new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
  return request.get(qs ? `${url}?${qs}` : url, { headers });
}

async function ok<T>(request: APIRequestContext, url: string, query: Params | string = {}): Promise<T> {
  const res = await get(request, url, query);
  expect(res.status(), `${url}?${typeof query === "string" ? query : JSON.stringify(query)}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

const list = (request: APIRequestContext, query: Params | string = {}) => ok<Paged>(request, `${LUT}/list`, query);
const titles = (items: { title: string }[]) => items.map((i) => i.title);

async function expectNotFound(request: APIRequestContext, url: string, query: Params, message: string) {
  const res = await get(request, url, query);
  expect(res.status(), `${url} ${JSON.stringify(query)}`).toBe(404);
  const body = await res.json();
  expect(body.errorCode).toBe("DATA_NOT_FOUND");
  expect(body.message).toBe(message);
}

const TRAPS = ["thu-nghiem-nhap", "hoang-hon-cu"];

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-01 danh sách mặc định: 36 LUT, ẩn bản nháp / ẩn, không lộ trường nội bộ", async ({ request }) => {
    const res = await get(request, `${LUT}/list`);
    expect(res.status()).toBe(200);
    const raw = await res.text();
    const { result } = JSON.parse(raw) as { result: Paged };
    expect(result.total).toBe(TOTAL_LUTS);
    expect(result.page).toBe(1);
    expect(result.items).toHaveLength(12);
    expect(titles(result.items).slice(0, 3)).toEqual(["Xanh Điện Ảnh", "Vlog Tươi", "Chuẩn Điện Ảnh"]);
    for (const k of ["fileKey", "status", "createdBy", "createdTime", "updatedTime"]) {
      expect(raw, `JSON không được có khoá ${k}`).not.toContain(`"${k}"`);
    }
    const all = await list(request, { limit: 48 });
    expect(all.items.map((i) => i.slug)).not.toEqual(expect.arrayContaining([TRAPS[0]]));
    expect(all.items.map((i) => i.slug)).not.toEqual(expect.arrayContaining([TRAPS[1]]));
    // Trường bắt buộc của đối tượng LUT (§5)
    const first = result.items[0];
    for (const k of ["id", "slug", "title", "description", "creatorId", "creatorName", "style", "isPremium", "previewType", "coverUrl", "fileSizeKb", "lutSize", "downloadCount", "publishedTime", "categories", "tags"]) {
      expect(first, `thiếu trường ${k}`).toHaveProperty(k);
    }
  });

  test("TC-02 sort=newest bỏ LUT ẩn", async ({ request }) => {
    const r = await list(request, { sort: "newest" });
    expect(titles(r.items).slice(0, 3)).toEqual(["Mưa Phố", "Băng Giá", "Mùa Thu Hà Nội"]);
    expect(titles(r.items)).not.toContain("Hoàng Hôn Cũ");
  });

  test("TC-03 sort=popular bỏ LUT ẩn 99999 lượt tải", async ({ request }) => {
    const r = await list(request, { sort: "popular" });
    expect(titles(r.items).slice(0, 3)).toEqual(["Xanh Điện Ảnh", "Vlog Tươi", "Chuẩn Điện Ảnh"]);
  });

  test("TC-04 tìm theo tác giả + từ khoá (AND)", async ({ request }) => {
    expect((await list(request, { q: "analog" })).total).toBe(6);
    const r = await list(request, "q=analog&keywords=phim&page=1&limit=12");
    expect(r.total).toBe(3);
    expect(titles(r.items)).toEqual(["Kodak 400", "Fuji Classic", "Super 8"]);
  });

  test("TC-05 xếp theo độ liên quan", async ({ request }) => {
    const rel = await list(request, { q: "đêm" });
    expect(rel.total).toBe(4);
    expect(titles(rel.items)).toEqual(["Xanh Đêm", "Phố Đêm", "Neo Tokyo", "Ánh Trăng"]);
    const pop = await list(request, { q: "đêm", sort: "popular" });
    expect(titles(pop.items)).toEqual(["Neo Tokyo", "Xanh Đêm", "Phố Đêm", "Ánh Trăng"]);
  });

  test("TC-06 phân biệt dấu, không phân biệt hoa thường, chuẩn hoá NFC", async ({ request }) => {
    const am = await list(request, { q: "am" });
    expect(am.total).toBe(1);
    expect(titles(am.items)).toEqual(["Cam Cháy"]);
    expect((await list(request, { q: "ấm" })).total).toBe(7);
    expect((await list(request, { q: "ẤM" })).total).toBe(7);
    expect((await list(request, { q: "ấm".normalize("NFD") })).total).toBe(7);
  });

  test("TC-07 lọc phong cách (styles lặp lại)", async ({ request }) => {
    const bw = await list(request, { styles: "den-trang", sort: "popular" });
    expect(titles(bw.items)).toEqual(["Noir", "Chì Than", "Bạc Xám"]);
    expect((await list(request, "styles=den-trang&styles=lanh")).total).toBe(9);
  });

  test("TC-08 lọc danh mục: có, không có, đang ẩn", async ({ request }) => {
    const wed = await list(request, { category: "dam-cuoi" });
    expect(wed.total).toBe(3);
    expect(titles(wed.items).sort()).toEqual(["Hồi Ức", "Lụa Trắng", "Ngày Cưới"].sort());
    const none = await list(request, { category: "khong-co" });
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);
    expect((await list(request, { category: "tet" })).total).toBe(0);
  });

  test("TC-09 phân trang và kẹp giới hạn", async ({ request }) => {
    const p3 = await list(request, { page: 3, limit: 12 });
    expect(p3.items).toHaveLength(12);
    expect(p3.page).toBe(3);
    expect((await list(request, { page: 4, limit: 12 })).items).toEqual([]);
    expect((await list(request, { limit: 100 })).items).toHaveLength(TOTAL_LUTS);
    expect((await list(request, { page: 0 })).page).toBe(1);
  });

  test("TC-10 % và _ không thành ký tự đại diện", async ({ request }) => {
    expect((await list(request, { q: "%" })).total).toBe(0);
    expect((await list(request, { q: "_" })).total).toBe(0);
  });

  test("TC-11 chi tiết LUT ảnh trước / sau", async ({ request }) => {
    const res = await get(request, `${LUT}/get`, { slug: "kodak-400" });
    expect(res.status()).toBe(200);
    const lut = (await res.json()).result as LutJson;
    expect(lut).toMatchObject({
      title: "Kodak 400",
      creatorName: "Analog Lab",
      style: "phim-nhua",
      isPremium: 1,
      previewType: "BEFORE_AFTER",
      lutSize: 33,
      // Seed là 14980; các ca tải file làm số này tăng dần nên chỉ chặn dưới
      downloadCount: expect.any(Number),
      publishedTime: "2026-05-02T09:00:00",
      categories: ["phim-nhua", "premiere-pro", "davinci-resolve", "final-cut-pro", "capcut"],
      tags: ["grain", "phim"]
    });
    expect(lut.coverUrl).toMatch(/\/downbeat-public\/lut\/kodak-400\/cover\.jpg$/);
    expect(lut.beforeUrl).toMatch(/\/downbeat-public\/lut\/kodak-400\/before\.jpg$/);
    expect(lut.afterUrl).toMatch(/\/downbeat-public\/lut\/kodak-400\/after\.jpg$/);
    expect(lut.fileSizeKb).toBeGreaterThan(0);
    expect(lut.downloadCount).toBeGreaterThanOrEqual(14980);
    expect(lut).not.toHaveProperty("fileKey");
    expect(lut).not.toHaveProperty("previewVideoUrl");
    expect(lut.description).toBe(
      "Kodak 400 là LUT phong cách phim, grain do Analog Lab chỉnh màu. Kéo thả file .cube vào Premiere Pro, DaVinci Resolve, Final Cut Pro hoặc CapCut để áp ngay, rồi chỉnh cường độ cho hợp với cảnh quay của bạn."
    );
  });

  test("TC-12 chi tiết LUT video", async ({ request }) => {
    const lut = await ok<LutJson>(request, `${LUT}/get`, { slug: "chuan-dien-anh" });
    expect(lut.previewType).toBe("VIDEO");
    expect(lut.previewVideoUrl).toMatch(/\/lut\/chuan-dien-anh\/preview\.mp4$/);
    expect(lut).not.toHaveProperty("beforeUrl");
    expect(lut).not.toHaveProperty("afterUrl");
  });

  test("TC-13 danh mục ẩn không lộ trong LUT", async ({ request }) => {
    const lut = await ok<LutJson>(request, `${LUT}/get`, { slug: "hoang-hon-sai-gon" });
    expect(lut.categories.length).toBeGreaterThan(0);
    expect(lut.categories).not.toContain("tet");
  });

  test("TC-14 LUT không tìm thấy / nháp / ẩn → 404; thiếu slug → 400", async ({ request }) => {
    for (const slug of ["khong-co-lut-nay", ...TRAPS]) {
      await expectNotFound(request, `${LUT}/get`, { slug }, "Không tìm thấy LUT");
    }
    expect((await get(request, `${LUT}/get`)).status()).toBe(400);
  });

  test("TC-15 LUT liên quan", async ({ request }) => {
    const r = await ok<Paged>(request, `${LUT}/related`, { slug: "kodak-400", page: 1, limit: 12 });
    expect(r.total).toBe(35);
    expect(r.items).toHaveLength(12);
    // Từ lát chi-muc-tuong-dong: xếp theo sim(c, j) (plan chi-muc-tuong-dong §9.2). 3 LUT kế không khoá thứ tự
    // vì Chân Dung Mềm và Lụa Trắng chỉ chênh 0.006.
    expect(titles(r.items).slice(0, 2)).toEqual(["Fuji Classic", "Super 8"]);
    expect([...titles(r.items).slice(2, 5)].sort()).toEqual(["Chân Dung Mềm", "Lụa Trắng", "Pastel Hồng"].sort());
    const all = await ok<Paged>(request, `${LUT}/related`, { slug: "kodak-400", limit: 48 });
    expect(titles(all.items)).not.toContain("Kodak 400");
    expect(titles(all.items)).not.toContain("Thử Nghiệm Nháp");
    expect(titles(all.items)).not.toContain("Hoàng Hôn Cũ");
  });

  test("TC-16 LUT liên quan: trang cuối; gốc không hợp lệ → 404; thiếu slug → 400", async ({ request }) => {
    const last = await ok<Paged>(request, `${LUT}/related`, { slug: "kodak-400", page: 3, limit: 12 });
    expect(last.items).toHaveLength(11);
    await expectNotFound(request, `${LUT}/related`, { slug: "thu-nghiem-nhap" }, "Không tìm thấy LUT");
    expect((await get(request, `${LUT}/related`)).status()).toBe(400);
  });

  test("TC-17 gợi ý tìm kiếm", async ({ request }) => {
    const pop = await ok<LutJson[]>(request, `${LUT}/suggest`);
    expect(Array.isArray(pop)).toBe(true);
    expect(titles(pop)).toEqual(["Xanh Điện Ảnh", "Vlog Tươi", "Chuẩn Điện Ảnh", "Kodak 400"]);
    const kodak = await ok<LutJson[]>(request, `${LUT}/suggest`, { q: "kodak" });
    expect(titles(kodak)).toEqual(["Kodak 400"]);
    // §5: suggest trả cùng đối tượng LUT như list/get — có đủ categories, tags
    expect(kodak[0]).toMatchObject({
      categories: ["phim-nhua", "premiere-pro", "davinci-resolve", "final-cut-pro", "capcut"],
      tags: ["grain", "phim"]
    });
    for (const lut of pop) {
      expect(Array.isArray(lut.categories) && lut.categories.length > 0).toBe(true);
      expect(Array.isArray(lut.tags)).toBe(true);
    }
    expect(await ok<LutJson[]>(request, `${LUT}/suggest`, { q: "zzz" })).toEqual([]);
    expect(await ok<LutJson[]>(request, `${LUT}/suggest`, { q: "nháp" })).toEqual([]);
    expect(await ok<LutJson[]>(request, `${LUT}/suggest`, { limit: 2 })).toHaveLength(2);
    expect(await ok<LutJson[]>(request, `${LUT}/suggest`, { limit: 50 })).toHaveLength(10);
  });

  test("TC-18 danh sách danh mục", async ({ request }) => {
    const cats = await ok<{ slug: string; groupCode: string; isPopular: number; name: string; sortOrder: number }[]>(
      request,
      `${CAT}/list`
    );
    expect(cats).toHaveLength(16);
    expect(cats[0]).toMatchObject({ slug: "dien-anh", name: "Điện ảnh", groupCode: "phong-cach", sortOrder: 1 });
    expect(cats[15].slug).toBe("capcut");
    expect(cats.map((c) => c.slug)).not.toContain("tet");
    expect(cats.filter((c) => c.isPopular === 1)).toHaveLength(6);
  });

  test("TC-19 chi tiết danh mục; ẩn / không có → 404; thiếu slug → 400", async ({ request }) => {
    const cat = await ok<Record<string, unknown>>(request, `${CAT}/get`, { slug: "dam-cuoi" });
    expect(cat).toMatchObject({
      slug: "dam-cuoi",
      name: "Đám cưới",
      groupCode: "dip",
      description: "Da sáng, màu mềm và lãng mạn cho phóng sự cưới.",
      isPopular: 1,
      sortOrder: 10
    });
    await expectNotFound(request, `${CAT}/get`, { slug: "tet" }, "Không tìm thấy danh mục");
    await expectNotFound(request, `${CAT}/get`, { slug: "khong-co" }, "Không tìm thấy danh mục");
    expect((await get(request, `${CAT}/get`)).status()).toBe(400);
  });

  test("TC-20 endpoint công khai bỏ qua token rác", async ({ request }) => {
    const bad = { Authorization: "Bearer abc.def.ghi" };
    const calls: [string, Params][] = [
      [`${LUT}/list`, {}],
      [`${LUT}/get`, { slug: "kodak-400" }],
      [`${LUT}/related`, { slug: "kodak-400" }],
      [`${LUT}/suggest`, {}],
      [`${CAT}/list`, {}],
      [`${CAT}/get`, { slug: "dam-cuoi" }]
    ];
    for (const [url, q] of calls) {
      expect((await get(request, url, q, bad)).status(), url).toBe(200);
    }
  });

  test("TC-21 không mở quá rộng: đường dẫn không công khai vẫn 401", async ({ request }) => {
    for (const path of ["lut/download", "lut/publicx/list", "user/info"]) {
      const res = await get(request, `${API_URL}/${path}`);
      expect(res.status(), path).toBe(401);
      expect((await res.json()).message, path).toBe("Chưa đăng nhập");
    }
  });

  test("TC-22 ảnh / video công khai đọc được từ MinIO", async ({ request }) => {
    const kodak = await ok<LutJson>(request, `${LUT}/get`, { slug: "kodak-400" });
    for (const url of [kodak.coverUrl, kodak.beforeUrl!, kodak.afterUrl!]) {
      const res = await request.get(url);
      expect(res.status(), url).toBe(200);
      expect(res.headers()["content-type"], url).toContain("image/jpeg");
    }
    const video = await ok<LutJson>(request, `${LUT}/get`, { slug: "chuan-dien-anh" });
    const res = await request.get(video.previewVideoUrl!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("video/mp4");
  });

  test("TC-23 file .cube trong bucket riêng tư không đọc công khai được", async ({ request }) => {
    const res = await request.get(`${MINIO}/downbeat-lut/lut/kodak-400.cube`);
    expect(res.status()).toBe(403);
  });
});

// ───────────────────────── Giao diện ─────────────────────────

const cardTitles = (page: Page, grid = GRID) => cards(page, grid).getByRole("heading").allTextContents();
const infoValue = (page: Page, label: string) =>
  page.locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
const clipPath = (page: Page, card: ReturnType<typeof cards>) =>
  card.locator("img[data-graded]").evaluate((el) => (el as HTMLElement).style.clipPath);
/** inset(...) mà mọi cạnh đều 0: lớp ảnh bìa phủ hết thẻ */
const FULL_INSET = /^inset\(0(px|%)?( 0(px|%)?)*\)$/;

test.describe("giao diện", () => {
  test("TC-26 /luts lấy dữ liệu từ API, ảnh từ MinIO", async ({ page }) => {
    const resp = page.waitForResponse((r) => r.url().includes("/api/lut/public/list"));
    await openShop(page, "/luts");
    expect((await resp).status()).toBe(200);
    await expect(cards(page)).toHaveCount(12);
    await expect(cards(page).first().getByRole("heading")).toHaveText("Xanh Điện Ảnh");
    const srcs = await cards(page).first().locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    expect(srcs.some((s) => s.includes("/downbeat-public/lut/xanh-dien-anh/"))).toBe(true);
    await expect(page.locator(`${GRID} img[src*="picsum.photos/seed/"]`)).toHaveCount(0);
    await docShot(page, "01-kho-lut");
  });

  test("TC-27 thẻ trước / sau dùng ảnh thật, lúc nghỉ ảnh bìa phủ hết thẻ", async ({ page }) => {
    await openShop(page, "/luts");
    const card = cardByTitle(page, "Xanh Điện Ảnh");
    await expect(card.locator("img[data-graded]")).toHaveAttribute("src", /\/xanh-dien-anh\/cover\.jpg$/);
    await expect(card.locator("img:not([data-graded])").first()).toHaveAttribute("src", /\/xanh-dien-anh\/before\.jpg$/);
    const rest = await clipPath(page, card);
    expect(rest).toMatch(FULL_INSET);
    // Khối gợi ý (xep-hang-goi-y) nằm trên lưới: cuộn thẻ vào khung nhìn rồi mới rê chuột theo toạ độ
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await expect.poll(() => clipPath(page, card)).not.toBe(rest);
    await docShot(page, "02-the-truoc-sau-re-chuot");
    await page.mouse.move(0, 0);
    await expect.poll(() => clipPath(page, card)).toBe(rest);
  });

  test("TC-28 lọc, tìm, sắp xếp trên dữ liệu thật", async ({ page }) => {
    await openShop(page, "/luts");
    await page.getByRole("searchbox", { name: "Tìm kiếm", exact: true }).fill("analog");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=analog/);
    await expect(cards(page)).toHaveCount(6);

    await page.getByLabel("Thêm từ khoá").fill("phim");
    await page.keyboard.press("Enter");
    await expect(cards(page)).toHaveCount(3);
    await docShot(page, "03-loc-tim-kiem");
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

  test("TC-29 độ liên quan và phân biệt dấu trên giao diện", async ({ page }) => {
    await openShop(page, "/luts?q=đêm");
    await expect(cards(page)).toHaveCount(4);
    expect(await cardTitles(page)).toEqual(["Xanh Đêm", "Phố Đêm", "Neo Tokyo", "Ánh Trăng"]);
    await openShop(page, "/luts?q=am");
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).first().getByRole("heading")).toHaveText("Cam Cháy");
  });

  test("TC-30 'Xem thêm' rồi cuộn hết kho", async ({ page }) => {
    await openShop(page, "/luts");
    await expect(cards(page)).toHaveCount(12);
    await page.getByRole("button", { name: "Xem thêm" }).click();
    await expect(cards(page)).toHaveCount(24);
    await expect(page.getByRole("button", { name: "Xem thêm" })).toBeHidden();
    await expect
      .poll(
        async () => {
          await page.evaluate(() => document.querySelector('[role="status"]')?.scrollIntoView({ block: "end" }));
          return cards(page).count();
        },
        { timeout: 15_000, intervals: [300] }
      )
      .toBe(TOTAL_LUTS);
    await expect(page.getByRole("status")).toBeHidden();
  });

  test("TC-31 trang chi tiết LUT ảnh trước / sau", async ({ page, request }) => {
    const api = await ok<LutJson>(request, `${LUT}/get`, { slug: "kodak-400" });
    await openShop(page, "/luts");
    await cardByTitle(page, "Kodak 400").getByRole("link").first().click();
    await expect(page).toHaveURL(/\/luts\/kodak-400$/);
    await expect(page).toHaveTitle("Kodak 400 – LUT Premium | DownBeat");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kodak 400");
    await expect(page.getByRole("button", { name: "Tải LUT Premium" })).toBeVisible();

    const slider = page.getByRole("slider", { name: "Vị trí so sánh trước / sau" });
    await expect(slider).toHaveAttribute("aria-valuenow", "55");
    const frame = slider.locator("..");
    await expect(frame.locator("img[data-graded]")).toHaveAttribute("src", /\/kodak-400\/after\.jpg$/);
    await expect(frame.locator("img:not([data-graded])").first()).toHaveAttribute("src", /\/kodak-400\/before\.jpg$/);

    await expect(infoValue(page, "Định dạng")).toHaveText(".cube (3D LUT, 33×33×33)");
    await expect(infoValue(page, "Dung lượng")).toHaveText(`${(api.fileSizeKb / 1024).toFixed(1).replace(".", ",")} MB`);
    await expect(infoValue(page, "Ngày đăng")).toHaveText("2/5/2026");

    const related = 'ul[aria-label="LUT liên quan"]';
    await expect(cards(page, related)).toHaveCount(12);
    await expect(cards(page, related).first().getByRole("heading")).toHaveText("Fuji Classic");
    await docShot(page, "04-chi-tiet-lut");
  });

  test("TC-32 LUT xem trước bằng video", async ({ page }) => {
    await openShop(page, "/luts");
    const card = cardByTitle(page, "Chuẩn Điện Ảnh");
    await expect(card.getByRole("img", { name: "Có video xem trước" })).toBeVisible();
    await expect(card.locator("video")).toHaveCount(0);
    await card.hover();
    await expect(card.locator("video")).toHaveCount(1);
    await expect(card.locator("video")).toHaveAttribute("src", /\/chuan-dien-anh\/preview\.mp4$/);
    await page.mouse.move(0, 0);
    await expect(card.locator("video")).toHaveCount(0);

    await card.getByRole("link").first().click();
    const video = page.getByLabel("Chuẩn Điện Ảnh: video xem trước sau khi áp LUT");
    await expect(video).toBeVisible();
    await expect(video).toHaveAttribute("poster", /\/chuan-dien-anh\/cover\.jpg$/);
    await expect(page.getByRole("slider")).toHaveCount(0);
    await docShot(page, "05-chi-tiet-video");
  });

  test("TC-33 404 với LUT nháp / ẩn và danh mục ẩn", async ({ page }) => {
    await openShop(page, "/luts/thu-nghiem-nhap");
    await expect(page.getByRole("heading", { name: "Không tìm thấy LUT" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Về kho LUT" })).toBeVisible();
    await docShot(page, "06-khong-tim-thay-lut");
    await page.goto("/luts/hoang-hon-cu");
    await expect(page.getByRole("heading", { name: "Không tìm thấy LUT" })).toBeVisible();
    await page.goto("/luts/danh-muc/tet");
    await expect(page.getByRole("heading", { name: "Không tìm thấy danh mục" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Về kho LUT" })).toBeVisible();
  });

  test("TC-34 trang danh mục", async ({ page }) => {
    await openShop(page, "/luts");
    await page.getByRole("link", { name: "Đám cưới", exact: true }).click();
    await expect(page).toHaveURL(/\/luts\/danh-muc\/dam-cuoi$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("LUT Đám cưới");
    await expect(page.getByText("Da sáng, màu mềm và lãng mạn cho phóng sự cưới.")).toBeVisible();
    await expect(cards(page, 'ul[aria-label="Danh sách LUT Đám cưới"]')).toHaveCount(3);
    await docShot(page, "07-danh-muc");
  });

  test("TC-35 gợi ý tìm kiếm ở header", async ({ page }) => {
    await openShop(page, "/luts");
    const box = page.getByRole("searchbox", { name: "Tìm kiếm", exact: true });
    const panel = page.getByRole("region", { name: "Gợi ý tìm kiếm" });
    await box.click();
    await expect(panel.getByRole("link")).toHaveCount(4);
    await expect(panel.getByRole("link").first()).toContainText("Xanh Điện Ảnh");

    await box.fill("kodak");
    await expect(panel.getByRole("link", { name: /Kodak 400/ })).toBeVisible();
    await docShot(page, "08-goi-y-tim-kiem");
    await panel.getByRole("link", { name: /Kodak 400/ }).click();
    await expect(page).toHaveURL(/\/luts\/kodak-400$/);

    await page.goBack();
    await box.click();
    await box.fill("nháp");
    await expect(panel.getByText("Không có kết quả cho “nháp”")).toBeVisible();
  });

  test("TC-36 lỗi tải danh sách rồi thử lại", async ({ page }) => {
    await page.route("**/api/lut/public/list**", (r) => r.fulfill({ status: 500, body: "{}" }));
    await openShop(page, "/luts", { ready: "#shop-main" });
    await expect(page.getByText("Không tải được danh sách LUT")).toBeVisible({ timeout: 20_000 });
    await docShot(page, "09-loi-tai-danh-sach");
    await page.unroute("**/api/lut/public/list**");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(cards(page)).toHaveCount(12);
  });

  test("TC-37 lỗi tải trang chi tiết rồi thử lại", async ({ page }) => {
    await page.route("**/api/lut/public/get**", (r) => r.fulfill({ status: 500, body: "{}" }));
    await openShop(page, "/luts/kodak-400", { ready: "#shop-main" });
    await expect(page.getByRole("heading", { name: "Không tải được LUT" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Kiểm tra kết nối rồi thử lại.")).toBeVisible();
    await docShot(page, "10-loi-tai-chi-tiet");
    await page.unroute("**/api/lut/public/get**");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kodak 400", { timeout: 15_000 });
  });

  test("TC-38 trang chủ: cụm ảnh LUT phổ biến dùng API", async ({ page }) => {
    await openShop(page, "/");
    const collage = page.getByRole("region", { name: /^Sáng tạo,\s*là bản năng của chúng tôi$/ });
    await collage.scrollIntoViewIfNeeded();
    await expect(collage.getByRole("link")).toHaveCount(12);
    await expect(collage.getByRole("link", { name: "Xanh Điện Ảnh", exact: true })).toBeVisible();
    await expect(collage.getByRole("link", { name: "Vlog Tươi", exact: true })).toBeVisible();
    const srcs = await collage.locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    expect(srcs.length).toBeGreaterThan(0);
    for (const s of srcs) expect(s).toContain("/downbeat-public/lut/");
    await docShot(page, "11-trang-chu");
  });

  test("TC-39 token quản trị hỏng không chặn cửa hàng", async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [
        AUTH_KEY,
        JSON.stringify({
          state: { accessToken: "expired.jwt.token", refreshToken: "rac", userId: 1, remember: true },
          version: 0
        })
      ] as const
    );
    await openShop(page, "/luts");
    await expect(cards(page)).toHaveCount(12);
    await expect(page).toHaveURL(/\/luts$/);
  });
});
