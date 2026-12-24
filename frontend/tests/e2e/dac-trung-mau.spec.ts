import type { APIRequestContext, APIResponse, Locator, Page } from "@playwright/test";
import { ACCOUNTS, API_URL, docShot, expect, signInAs, test } from "./support/fixtures";
import { newEmail } from "./support/shop";

/**
 * Nghiệm thu plan/dac-trung-mau.md (TC-10 → TC-27; TC-01 → TC-09 là JUnit của backend).
 * Cần backend :9500 đã áp V6 và đã tự tính đặc trưng màu cho LUT mẫu lúc khởi động.
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/dac-trung-mau.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/dac-trung-mau.spec.ts --headed --workers=1
 *
 * TC-14, TC-15, TC-22, TC-23 ghi DB (chỉ computed_time) → cả file chạy tuần tự.
 */
test.describe.configure({ mode: "default" });

const PAGE_URL = "/admin/dac-trung-mau";
const FEATURE_KEYS = [
  "lutId",
  "brightness",
  "contrast",
  "saturation",
  "warmth",
  "tint",
  "shadowA",
  "shadowB",
  "highlightA",
  "highlightB",
  "isMono",
  "computedTime"
] as const;
const VALUE_KEYS = FEATURE_KEYS.filter((k) => k !== "lutId" && k !== "computedTime" && k !== "isMono");
const ITEM_KEYS = ["id", "slug", "title", "creatorName", "style", "status", "coverUrl", "lutSize", "colorFeature", "featureError"];

const SAMPLE_SLUGS = [
  "xanh-dien-anh", "chuan-dien-anh", "co-dien", "vu-dieu-bong-toi", "dien-anh-thuan", "chan-dung-mem", "bung-no",
  "xanh-dem", "hoang-hon-sai-gon", "kodak-400", "noir", "da-lat-suong", "retro-1970", "neo-tokyo", "bac-xam",
  "bien-phu-quoc", "mua-thu-ha-noi", "bang-gia", "fuji-classic", "su-thi", "ngay-cuoi", "lua-trang", "pho-dem",
  "rung-nhiet-doi", "mat-ong", "chi-than", "pastel-hong", "sa-mac", "bac-cuc", "teal-mua-he", "cam-chay", "super-8",
  "mua-pho", "vlog-tuoi", "hoi-uc", "anh-trang", "thu-nghiem-nhap", "hoang-hon-cu"
];
const COLD_SLUGS = ["xanh-dem", "da-lat-suong", "bang-gia", "bac-cuc", "mua-pho", "anh-trang"];

/** Bảng tham chiếu plan §4 (Python độc lập), sai số ±0,01. */
const REFERENCE: Record<string, [number, number, number, number, number, number, number, number, number, 0 | 1]> = {
  "hoang-hon-cu": [0, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  noir: [-0.062, 1.439, 0, -3.956, -7.494, -27.929, 25.001, 29.85, -32.947, 1],
  "hoang-hon-sai-gon": [0.021, 1.023, 0.894, 7.204, 0.005, -5.823, 5.095, 7.568, 9.423, 0],
  "xanh-dien-anh": [0.035, 1.024, 1.281, 1.218, 3.697, 11.375, -11.982, -4.872, 14.112, 0],
  "bang-gia": [0.021, 1.047, 0.924, 1.695, -1.687, 1.024, 10.633, -3.275, -14.289, 0]
};
const REF_ORDER = ["brightness", "contrast", "saturation", "warmth", "tint", "shadowA", "shadowB", "highlightA", "highlightB"] as const;

interface ColorFeature {
  lutId: number;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  tint: number;
  shadowA: number;
  shadowB: number;
  highlightA: number;
  highlightB: number;
  isMono: number;
  computedTime: string;
}
interface FeatureItem {
  id: number;
  slug: string;
  title: string;
  creatorName?: string;
  style: string;
  status: "DRAFT" | "PUBLISHED" | "HIDDEN";
  coverUrl?: string;
  lutSize?: number;
  colorFeature?: ColorFeature;
  featureError?: string;
  [k: string]: unknown;
}
interface Paged<T> {
  total: number;
  page: number;
  items: T[];
}

const FORBIDDEN = (action: string) => `Bạn không có quyền thực hiện thao tác này! Path: /lut/, Action: ${action}`;

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

async function fail(res: APIResponse, status: number, message: string, errorCode?: string) {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(status);
  const body = await res.json();
  expect(body.message).toBe(message);
  if (errorCode) expect(body.errorCode).toBe(errorCode);
  return body;
}

const list = async (api: APIRequestContext, params: Record<string, string | number> = {}) =>
  ok<Paged<FeatureItem>>(await api.get("lut/feature/list", { params }));

const recompute = (api: APIRequestContext, ids: number[]) => api.post("lut/feature/recompute", { data: ids });

async function bySlug(api: APIRequestContext, slug: string) {
  const r = await list(api, { keyword: slug, limit: 100 });
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug} trong list?keyword=${slug}`).toBeTruthy();
  return item!;
}

function expectOnlyItemKeys(item: FeatureItem) {
  for (const k of Object.keys(item)) expect(ITEM_KEYS, `khoá lạ "${k}" ở LUT ${item.slug}`).toContain(k);
}

/** Toàn bộ danh sách (≤ 100 LUT), dùng làm N cho các TC không khoá cứng tổng số. */
const all = (api: APIRequestContext) => list(api, { limit: 100 });

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-10 migration V6: resource LUT thuộc module CATALOG", async ({ api }) => {
    const resources = await ok<Paged<{ code: string; uri: string; actions: string; moduleId: number | null }>>(
      await api.get("resource/list", { params: { keyword: "LUT", limit: 50 } })
    );
    const lut = resources.items.find((r) => r.code === "LUT");
    expect(lut, "thiếu resource LUT").toBeTruthy();
    expect(lut!.uri).toBe("/lut/");
    expect(JSON.parse(lut!.actions)).toEqual(expect.arrayContaining(["VIEW", "ADD", "UPDATE", "DELETE"]));

    const modules = await ok<Paged<{ id: number; code: string; name: string }>>(
      await api.get("module/list", { params: { limit: 50 } })
    );
    const catalog = modules.items.find((m) => m.code === "CATALOG");
    expect(catalog, "thiếu module CATALOG").toBeTruthy();
    expect(catalog!.name).toBe("Kho LUT");
    expect(lut!.moduleId).toBe(catalog!.id);
  });

  test("TC-11 tự tính đặc trưng lúc khởi động cho mọi LUT mẫu", async ({ api }) => {
    expect((await list(api, { hasFeature: 0 })).total).toBe(0);
    const r = await all(api);
    expect(r.total).toBeGreaterThanOrEqual(38);
    expect(r.page).toBe(1);
    expect(r.items.map((i) => i.slug)).toEqual(expect.arrayContaining(SAMPLE_SLUGS));
    for (const item of r.items) {
      expectOnlyItemKeys(item);
      expect(item.featureError, item.slug).toBeUndefined();
      expect(item.colorFeature, `${item.slug} chưa có colorFeature`).toBeTruthy();
      expect(Object.keys(item.colorFeature!).sort(), item.slug).toEqual([...FEATURE_KEYS].sort());
      expect(item.colorFeature!.lutId).toBe(item.id);
    }
    const raw = JSON.stringify(r);
    for (const k of ["description", "fileKey", "featureError"]) expect(raw, `không được có khoá ${k}`).not.toContain(`"${k}"`);
  });

  test("TC-12 giá trị đặc trưng khớp bảng tham chiếu (±0,01)", async ({ api }) => {
    for (const [slug, ref] of Object.entries(REFERENCE)) {
      const f = (await bySlug(api, slug)).colorFeature!;
      expect(f, slug).toBeTruthy();
      REF_ORDER.forEach((key, i) => {
        expect(Math.abs(f[key] - ref[i]), `${slug}.${key} = ${f[key]}, mong đợi ${ref[i]}`).toBeLessThanOrEqual(0.01);
      });
      expect(f.isMono, `${slug}.isMono`).toBe(ref[9]);
    }
  });

  test("TC-13 lọc và phân trang", async ({ api }) => {
    const noir = await list(api, { keyword: "noir" });
    expect(noir.total).toBe(1);
    expect(noir.items[0].title).toBe("Noir");

    const cold = await list(api, { style: "lanh", limit: 100 });
    expect(cold.items.every((i) => i.style === "lanh")).toBe(true);
    expect(cold.items.map((i) => i.slug)).toEqual(expect.arrayContaining(COLD_SLUGS));

    const draft = await list(api, { status: "DRAFT", limit: 100 });
    expect(draft.items.every((i) => i.status === "DRAFT")).toBe(true);
    expect(draft.items.map((i) => i.slug)).toContain("thu-nghiem-nhap");

    const hidden = await list(api, { status: "HIDDEN", limit: 100 });
    expect(hidden.items.every((i) => i.status === "HIDDEN")).toBe(true);
    expect(hidden.items.map((i) => i.slug)).toContain("hoang-hon-cu");

    expect((await list(api, { keyword: "khong-co-lut-nay" })).total).toBe(0);
    expect((await list(api, { keyword: "%" })).total).toBe(0);

    const full = await all(api);
    const ids = full.items.map((i) => i.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    const p2 = await list(api, { limit: 5, page: 2 });
    expect(p2.page).toBe(2);
    expect(p2.items).toHaveLength(5);
    expect(p2.items[0].id).toBe(full.items[5].id);
    const p2ids = p2.items.map((i) => i.id);
    expect(p2ids).toEqual([...p2ids].sort((a, b) => a - b));

    const capped = await list(api, { limit: 500 });
    expect(capped.items).toHaveLength(Math.min(full.total, 100));

    // Mặc định page 1, limit 10
    const def = await list(api);
    expect(def.page).toBe(1);
    expect(def.items).toHaveLength(Math.min(full.total, 10));
  });

  test("TC-14 tính lại một LUT: giá trị không đổi, computedTime mới", async ({ api }) => {
    const before = await bySlug(api, "noir");
    const old = before.colorFeature!;
    const result = await ok<FeatureItem[]>(await recompute(api, [before.id]));
    expect(result).toHaveLength(1);
    const item = result[0];
    expectOnlyItemKeys(item);
    expect(item).toMatchObject({ id: before.id, slug: "noir", title: "Noir", status: before.status, style: before.style });
    expect(item.featureError).toBeUndefined();
    const f = item.colorFeature!;
    expect(f.lutId).toBe(before.id);
    for (const k of VALUE_KEYS) expect(Math.abs(f[k] - old[k]), `noir.${k}`).toBeLessThanOrEqual(1e-9);
    expect(f.isMono).toBe(1);
    expect(f.computedTime >= old.computedTime, `${f.computedTime} ≥ ${old.computedTime}`).toBe(true);

    const after = await bySlug(api, "noir");
    expect(after.colorFeature!.computedTime).toBe(f.computedTime);
  });

  test("TC-15 tính lại tất cả bằng mảng rỗng", async ({ api }) => {
    test.setTimeout(120_000);
    const result = await ok<FeatureItem[]>(await recompute(api, []));
    expect(result.length).toBeGreaterThanOrEqual(38);
    const ids = result.map((i) => i.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of result) {
      expectOnlyItemKeys(item);
      expect(item.featureError, `${item.slug}: ${item.featureError}`).toBeUndefined();
      expect(item.colorFeature, item.slug).toBeTruthy();
    }
    expect(result.map((i) => i.slug)).toEqual(expect.arrayContaining(SAMPLE_SLUGS));
  });

  test("TC-16 id không tồn tại → 404, không tính LUT nào", async ({ api }) => {
    const noir = await bySlug(api, "noir");
    const t = noir.colorFeature!.computedTime;
    await fail(await recompute(api, [999999]), 404, "Không tìm thấy LUT", "DATA_NOT_FOUND");
    await fail(await recompute(api, [noir.id, 999999]), 404, "Không tìm thấy LUT", "DATA_NOT_FOUND");
    expect((await bySlug(api, "noir")).colorFeature!.computedTime).toBe(t);
  });

  test("TC-17 quyền: noaccess, khách hàng 403; không token 401", async ({ api, apiAs, request }) => {
    const noir = await bySlug(api, "noir");

    const customer = { email: newEmail(), password: "matkhau123" };
    await ok(await request.post(`${API_URL}/account/register`, {
      data: { name: "Khách E2E đặc trưng", email: customer.email, plainPassword: customer.password }
    }));

    for (const account of [ACCOUNTS.noaccess, customer]) {
      const ctx = await apiAs(account);
      await fail(await ctx.get("lut/feature/list"), 403, FORBIDDEN("VIEW"), "FORBIDDEN");
      await fail(await recompute(ctx, [noir.id]), 403, FORBIDDEN("UPDATE"), "FORBIDDEN");
    }

    await fail(await request.get(`${API_URL}/lut/feature/list`), 401, "Chưa đăng nhập");
    await fail(await request.post(`${API_URL}/lut/feature/recompute`, { data: [noir.id] }), 401, "Chưa đăng nhập");
  });

  test("TC-18 API công khai không lộ đặc trưng màu", async ({ request }) => {
    for (const path of ["lut/public/get?slug=noir", "lut/public/list?limit=48"]) {
      const res = await request.get(`${API_URL}/${path}`);
      expect(res.status(), path).toBe(200);
      const raw = await res.text();
      for (const k of ["colorFeature", "featureError"]) expect(raw, `${path} không được có ${k}`).not.toContain(`"${k}"`);
    }
  });
});

// ───────────────────────── Giao diện ─────────────────────────

/** Ô của `row` dưới cột có header `header` (bảng không có cột chọn). */
async function cell(page: Page, row: Locator, header: string) {
  const headers = (await page.getByRole("columnheader").allInnerTexts()).map((h) => h.trim());
  const idx = headers.indexOf(header);
  expect(idx, `không có cột "${header}" (có: ${headers.join(" | ")})`).toBeGreaterThanOrEqual(0);
  return row.getByRole("cell").nth(idx);
}

const rowOf = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const sheetOf = (page: Page) => page.getByRole("dialog");
const toasts = (page: Page) => page.locator("[data-sonner-toast]");

async function openPage(page: Page) {
  await page.goto(PAGE_URL);
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { name: "Đặc trưng màu", exact: true })).toBeVisible({ timeout: 15_000 });
}

async function search(page: Page, keyword: string) {
  const input = page.getByLabel("Tìm kiếm");
  if (!(await input.isVisible())) await page.getByRole("button", { name: "Bộ lọc" }).click();
  await expect(input).toHaveAttribute("placeholder", "Tìm theo tên hoặc slug LUT");
  await input.fill(keyword);
}

async function pick(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

const meter = (scope: Locator, name: string) => scope.getByRole("meter", { name, exact: true });

test.describe("Giao diện", () => {
  test("TC-19 mở trang từ sidebar, tìm LUT đáng ngờ", async ({ authedPage: page }) => {
    await page.goto("/admin");
    await page.getByRole("link", { name: "Đặc trưng màu", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dac-trung-mau/);
    await expect(page.getByRole("heading", { name: "Đặc trưng màu", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText("Đặc trưng màu đo từ file .cube của từng LUT. Dùng để kiểm tra LUT có đúng như tên gọi và làm dữ liệu cho gợi ý.")
    ).toBeVisible();
    for (const h of ["LUT", "Phong cách", "Trạng thái", "Nhiệt độ", "Bão hoà", "Tương phản", "Đen trắng", "Tính lúc"]) {
      await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: /^Thêm/ })).toHaveCount(0);
    await docShot(page, "01-danh-sach");

    await search(page, "Băng Giá");
    const row = rowOf(page, "Băng Giá");
    await expect(row).toHaveCount(1);
    await expect(page.getByRole("row")).toHaveCount(2); // header + 1 hàng
    await expect(row).toContainText("bang-gia");
    await expect(await cell(page, row, "Phong cách")).toHaveText("Lạnh");
    await expect(await cell(page, row, "Nhiệt độ")).toContainText("+1,7");
    await expect(await cell(page, row, "Đen trắng")).toHaveText("—");
    await expect(await cell(page, row, "Tính lúc")).toHaveText(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    await docShot(page, "02-tim-bang-gia");
  });

  test("TC-20 ngăn chi tiết đủ 9 thanh", async ({ authedPage: page }) => {
    await openPage(page);
    await search(page, "Băng Giá");
    await expect(rowOf(page, "Băng Giá")).toHaveCount(1);
    await page.getByRole("button", { name: "Thao tác Băng Giá" }).click();
    await page.getByRole("menuitem", { name: "Xem đặc trưng" }).click();

    const sheet = sheetOf(page);
    await expect(sheet.getByRole("heading", { name: "Băng Giá" })).toBeVisible();
    await expect(sheet.getByText("Lạnh · LUT 33³")).toBeVisible();
    await expect(sheet.getByRole("img", { name: "Băng Giá" })).toBeVisible();
    await expect(sheet.getByText("Đặc trưng màu", { exact: true })).toBeVisible();
    await expect(sheet.getByText("Đo từ file .cube, so với ảnh gốc")).toBeVisible();
    await expect(sheet.getByRole("meter")).toHaveCount(9);
    for (const name of [
      "Độ sáng", "Tương phản", "Bão hoà", "Nhiệt độ", "Sắc độ",
      "Vùng tối — nhiệt độ", "Vùng tối — sắc độ", "Vùng sáng — nhiệt độ", "Vùng sáng — sắc độ"
    ]) {
      await expect(meter(sheet, name)).toHaveCount(1);
    }
    await expect(meter(sheet, "Nhiệt độ")).toHaveAttribute("aria-valuetext", "+1,7");
    await expect(meter(sheet, "Vùng sáng — nhiệt độ")).toHaveAttribute("aria-valuetext", /^[−-]14,3$/);
    await expect(meter(sheet, "Tương phản")).toHaveAttribute("aria-valuetext", "1,05");
    await expect(meter(sheet, "Tương phản")).toHaveAttribute("aria-valuemin", "0.5");
    await expect(meter(sheet, "Tương phản")).toHaveAttribute("aria-valuemax", "1.5");
    await expect(sheet.getByText("Đen trắng", { exact: true })).toHaveCount(0);
    await expect(sheet.getByText(/^Tính lúc \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)).toBeVisible();
    await docShot(page, "03-ngan-chi-tiet");
  });

  test("TC-21 + TC-22 LUT đen trắng, tính lại một LUT trong ngăn", async ({ authedPage: page }) => {
    await openPage(page);
    await search(page, "noir");
    const row = rowOf(page, "Noir");
    await expect(row).toHaveCount(1);
    await expect(await cell(page, row, "Đen trắng")).toHaveText("Có");
    await (await cell(page, row, "Phong cách")).click(); // bấm vào hàng mở ngăn

    const sheet = sheetOf(page);
    await expect(sheet.getByRole("heading", { name: "Noir" })).toBeVisible();
    await expect(sheet.getByText("Đen trắng", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("meter")).toHaveCount(3);
    for (const name of ["Độ sáng", "Tương phản", "Bão hoà"]) await expect(meter(sheet, name)).toHaveCount(1);
    await expect(meter(sheet, "Bão hoà")).toHaveAttribute("aria-valuetext", "0,00");
    await expect(sheet.getByText("LUT đen trắng: các thanh dịch màu không có ý nghĩa nên được ẩn.")).toBeVisible();
    await docShot(page, "04-lut-den-trang");

    // TC-22
    const recomputed = page.waitForResponse((r) => r.url().includes("/api/lut/feature/recompute"));
    await sheet.getByRole("button", { name: "Tính lại", exact: true }).click();
    expect((await recomputed).status()).toBe(200);
    await expect(page.getByText("Đã tính lại đặc trưng màu cho 1 LUT", { exact: true })).toBeVisible();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("meter")).toHaveCount(3);
  });

  test("TC-23 tính lại tất cả: hủy không gửi yêu cầu, xác nhận thì toast đúng số", async ({ authedPage: page }) => {
    test.setTimeout(120_000);
    let calls = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/lut/feature/recompute")) calls++;
    });
    await openPage(page);

    await page.getByRole("button", { name: "Tính lại tất cả" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByRole("heading", { name: "Tính lại đặc trưng màu cho mọi LUT?" })).toBeVisible();
    await expect(confirm.getByText("Backend đọc lại file .cube của mọi LUT có file. Thường mất vài giây.")).toBeVisible();
    await docShot(page, "05-xac-nhan-tinh-lai");
    await confirm.getByRole("button", { name: "Hủy" }).click();
    await expect(confirm).toBeHidden();
    expect(calls).toBe(0);

    await page.getByRole("button", { name: "Tính lại tất cả" }).click();
    const recomputed = page.waitForResponse((r) => r.url().includes("/api/lut/feature/recompute"), { timeout: 90_000 });
    await confirm.getByRole("button", { name: "Tính lại", exact: true }).click();
    const res = await recomputed;
    expect(res.status()).toBe(200);
    expect(res.request().postDataJSON()).toEqual([]);
    const items = (await res.json()).result as FeatureItem[];
    const n = items.filter((i) => !i.featureError).length;
    expect(n).toBeGreaterThanOrEqual(38);
    expect(n).toBe(items.length);
    await expect(page.getByText(`Đã tính lại đặc trưng màu cho ${n} LUT`, { exact: true })).toBeVisible();
    await expect(page.getByText("Một số LUT chưa tính được")).toHaveCount(0);
    expect(calls).toBe(1);
  });

  test("TC-24 bộ lọc phong cách, trạng thái, đặc trưng", async ({ authedPage: page }) => {
    await openPage(page);
    await page.getByRole("button", { name: "Bộ lọc" }).click();

    await pick(page, "Phong cách", "Lạnh");
    await expect(rowOf(page, "Băng Giá")).toHaveCount(1); // id 18, không có ở trang 1 khi chưa lọc → bảng đã đổi
    const rows = page.getByRole("row").filter({ has: page.getByRole("cell") });
    for (const r of await rows.all()) await expect(await cell(page, r, "Phong cách")).toHaveText("Lạnh");
    await docShot(page, "06-loc-phong-cach");
    await page.getByRole("button", { name: "Xóa lọc" }).click();

    await pick(page, "Trạng thái", "Đã ẩn");
    await expect(rowOf(page, "Hoàng Hôn Cũ")).toHaveCount(1);
    for (const r of await rows.all()) await expect(await cell(page, r, "Trạng thái")).toHaveText("Đã ẩn");
    await page.getByRole("button", { name: "Xóa lọc" }).click();

    await pick(page, "Đặc trưng", "Chưa tính");
    await expect(page.getByText("Không có dữ liệu.")).toBeVisible();
  });

  test("TC-25 LUT lỗi khi tính lại hiện khung cảnh báo", async ({ authedPage: page, api }) => {
    const sg = await bySlug(api, "hoang-hon-sai-gon");
    const noir = await bySlug(api, "noir");
    const error = "File .cube không hợp lệ: cần 35937 dòng dữ liệu, file có 35900";
    await page.route("**/api/lut/feature/recompute", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, message: "OK", result: [sg, { ...noir, featureError: error }] })
      })
    );
    await openPage(page);
    await page.getByRole("button", { name: "Tính lại tất cả" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Tính lại", exact: true }).click();

    await expect(page.getByText("Đã tính lại đặc trưng màu cho 1 LUT, 1 LUT lỗi", { exact: true })).toBeVisible();
    const alert = page.getByRole("alert").filter({ hasText: "Một số LUT chưa tính được" });
    await expect(alert).toBeVisible();
    await expect(alert.getByText(`Noir: ${error}`)).toBeVisible();
    await docShot(page, "07-canh-bao-lut-loi");
    await alert.getByRole("button", { name: "Đóng" }).click();
    await expect(page.getByText("Một số LUT chưa tính được")).toHaveCount(0);
  });

  test("TC-26 tài khoản không quyền", async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signInAs(page, ACCOUNTS.noaccess);
      await page.goto("/admin");
      await expect(page.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("link", { name: "Đặc trưng màu", exact: true })).toHaveCount(0);
      await page.goto(PAGE_URL);
      await expect(page.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible({ timeout: 15_000 });
    } finally {
      await context.close();
    }
  });

  test("TC-27 backend lỗi khi tải danh sách", async ({ authedPage: page }) => {
    await page.route("**/api/lut/feature/list*", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: 500, errorCode: "INTERNAL_ERROR", message: "Lỗi hệ thống" })
      })
    );
    await page.goto(PAGE_URL);
    await expect(page.getByText("Không tải được danh sách")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);
  });
});
