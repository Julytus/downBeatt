import { inflateRawSync } from "node:zlib";
import type { APIRequestContext, APIResponse, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { ACCOUNTS, API_URL, accountTokens, docShot, expect, test } from "./support/fixtures";
import { sql } from "./support/db";
import { cardByTitle, newEmail, openShop, skipPreferenceStep } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/tai-lut.md (TC-10 → TC-30; TC-01 → TC-09 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/tai-lut.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/tai-lut.spec.ts --headed --workers=1
 *
 * Không đụng 36 LUT mẫu (kho-lut kiểm số lượt tải cố định): beforeAll tạo 2 LUT riêng qua API quản trị
 *   T "Đà Lạt Tải Thử" (thường) · P "Băng Đêm Tải Thử" (★)
 * afterAll ẩn cả hai (không xoá được vì đã có lượt tải). beforeAll cũng ẩn LUT "… Tải Thử" còn xuất bản
 * do lần chạy trước bị ngắt, để tìm "Đà Lạt Tải Thử" trên lưới chỉ ra một thẻ.
 * Khách Pro: đăng ký mới → order/create pro MONTH (payOS thật) → order/mock-pay (profile local).
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";

const T_TITLE = "Đà Lạt Tải Thử";
const P_TITLE = "Băng Đêm Tải Thử";
const T_FILE = "Da-Lat-Tai-Thu-LUT-DownBeat.zip";
const T_ENTRY = "Da-Lat-Tai-Thu-LUT/Assets/Da-Lat-Tai-Thu.cube";
const P_FILE = "Bang-Dem-Tai-Thu-LUT-DownBeat.zip";
const P_ENTRY = "Bang-Dem-Tai-Thu-LUT/Assets/Bang-Dem-Tai-Thu.cube";
const MINIO_ZIP_PREFIX = "http://localhost:9020/downbeat-lut/zip/lut/";

const MSG = {
  notFound: "Không tìm thấy LUT",
  planRequired: "LUT Premium cần gói Pro hoặc Studio",
  unavailable: "File LUT đang không sẵn sàng, vui lòng thử lại sau"
};

interface LutDetail {
  id: number;
  slug: string;
  title: string;
  description?: string;
  creatorId: number;
  style: string;
  isPremium: number;
  status: string;
  previewType: string;
  downloadCount: number;
  tags: string[];
  categories: string[];
}
type Download = { fileName: string; url: string };
type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };

// ───────────────────────── File mẫu ─────────────────────────

/** .cube N = 17; `gain` khác nhau → byte khác nhau (TC-19). */
function cube17(title: string, gain = 1) {
  const n = 17;
  const lines = [`TITLE "${title}"`, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++)
        lines.push(
          [r, g, b].map((v) => Math.min(1, (v / (n - 1)) * gain).toFixed(6)).join(" ")
        );
  return Buffer.from(lines.join("\n") + "\n");
}
const CUBE_A = cube17("E2E tai-lut A");
const CUBE_B = cube17("E2E tai-lut B", 0.9);
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const cubePart = (buffer: Buffer) => ({ name: "e2e.cube", mimeType: "application/octet-stream", buffer });
const pngPart = () => ({ name: "e2e.png", mimeType: "image/png", buffer: PNG_1PX });

/** Đọc zip bằng central directory (Java ZipOutputStream ghi size ở data descriptor, local header để 0). */
function unzip(buf: Buffer) {
  expect(buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])), "body không bắt đầu bằng PK\\x03\\x04").toBe(true);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd, "không thấy End of Central Directory").toBeGreaterThanOrEqual(0);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: { name: string; method: number; data: Buffer }[] = [];
  for (let k = 0; k < count; k++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    entries.push({ name, method, data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ───────────────────────── Helper API ─────────────────────────

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

async function fail(res: APIResponse, status: number, message: string, errorCode: string) {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(status);
  const body = await res.json();
  expect(body.errorCode).toBe(errorCode);
  expect(body.message).toBe(message);
  return body;
}

async function adminApi(playwright: PlaywrightWorkerArgs["playwright"]) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  return playwright.request.newContext({ baseURL: `${API_URL}/`, extraHTTPHeaders: bearer(token) });
}

const getLut = async (api: APIRequestContext, id: number) => ok<LutDetail>(await api.get("lut/get", { params: { id } }));
const upsert = (api: APIRequestContext, data: Record<string, unknown>) => api.post("lut/update", { data });
const upload = (api: APIRequestContext, id: number, kind: string, file: ReturnType<typeof pngPart>) =>
  api.post("lut/upload", { multipart: { id: String(id), kind, file } });

function fullBody(lut: LutDetail, patch: Record<string, unknown> = {}) {
  return {
    id: lut.id,
    title: lut.title,
    description: lut.description ?? "",
    creatorId: lut.creatorId,
    style: lut.style,
    isPremium: lut.isPremium,
    previewType: lut.previewType,
    tags: lut.tags,
    categories: lut.categories,
    ...patch
  };
}

async function idBySlug(api: APIRequestContext, slug: string) {
  const r = await ok<{ items: { id: number; slug: string }[] }>(await api.get("lut/list", { params: { keyword: slug, limit: 100 } }));
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug}`).toBeTruthy();
  return item!.id;
}

/** Tạo nháp, upload ảnh + .cube 17³, 3 thẻ + danh mục, xuất bản (chép từ quan-ly-lut.spec.ts). */
async function createPublished(api: APIRequestContext, title: string, isPremium: number) {
  const creators = await ok<{ id: number; name: string }[]>(await api.get("lut/creators"));
  const creatorId = creators.find((c) => c.name === "Analog Lab")!.id;
  const draft = await ok<LutDetail>(await upsert(api, { title, creatorId, style: "phim-nhua" }));
  for (const kind of ["COVER", "BEFORE", "AFTER"]) await ok(await upload(api, draft.id, kind, pngPart()));
  await ok(await upload(api, draft.id, "CUBE", cubePart(CUBE_A)));
  const ready = await ok<LutDetail>(
    await upsert(
      api,
      fullBody(draft, { isPremium, tags: ["grain", "kodak", "phim"], categories: ["phim-nhua", "chan-dung", "premiere-pro"] })
    )
  );
  return ok<LutDetail>(await api.post(`lut/publish/${ready.id}`));
}

async function hideLeftovers(api: APIRequestContext) {
  const res = await api.get("lut/list", { params: { keyword: "Tải Thử", limit: 100 } });
  if (!res.ok()) return;
  const items = ((await res.json()).result.items as LutDetail[]).filter(
    (i) => (i.title.startsWith(T_TITLE) || i.title.startsWith(P_TITLE)) && i.status === "PUBLISHED"
  );
  for (const i of items) await api.post(`lut/hide/${i.id}`);
}

let T: LutDetail;
let P: LutDetail;

test.beforeAll(async ({ playwright }) => {
  const api = await adminApi(playwright);
  try {
    await hideLeftovers(api);
    T = await createPublished(api, T_TITLE, 0);
    P = await createPublished(api, P_TITLE, 1);
  } finally {
    await api.dispose();
  }
});

test.afterAll(async ({ playwright }) => {
  const api = await adminApi(playwright);
  try {
    await hideLeftovers(api);
  } finally {
    await api.dispose();
  }
});

async function newCustomer(request: APIRequestContext, name = "Khách Tải Thử"): Promise<Customer> {
  const email = newEmail();
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(
    await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } })
  );
  return { ...t, email, name };
}

let proCache: Customer | undefined;
/** Khách Pro còn hạn (dùng chung trong một lần chạy: order/create gọi payOS thật). */
async function proCustomer(request: APIRequestContext) {
  if (proCache) return proCache;
  const c = await newCustomer(request, "Khách Pro Tải");
  const o = await ok<{ code: string }>(
    await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" }, headers: bearer(c.token) })
  );
  await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(c.token) }));
  proCache = c;
  return c;
}

const downloadReq = (request: APIRequestContext, c: Customer | null, data: Record<string, unknown>) =>
  request.post(url("lut/download"), { data, headers: c ? bearer(c.token) : {} });
const download = async (request: APIRequestContext, c: Customer, lutId: number) =>
  ok<Download>(await downloadReq(request, c, { lutId }));
const countOf = async (request: APIRequestContext, slug: string) =>
  (await ok<{ downloadCount: number }>(await request.get(url("lut/public/get"), { params: { slug } }))).downloadCount;
const pathOf = (u: string) => u.split("?")[0];

async function fetchZip(request: APIRequestContext, signed: string) {
  const res = await request.get(signed);
  expect(res.status(), `GET link ký sẵn → ${res.status()}`).toBe(200);
  return { res, entries: unzip(await res.body()) };
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-10 không token → 401", async ({ request }) => {
    const res = await downloadReq(request, null, { lutId: T.id });
    expect(res.status()).toBe(401);
  });

  test("TC-11 LUT không có / thiếu lutId / nháp / đã ẩn → 404", async ({ request, api }) => {
    const c = await newCustomer(request);
    const draftId = await idBySlug(api, "thu-nghiem-nhap");
    const hiddenId = await idBySlug(api, "hoang-hon-cu");
    for (const body of [{ lutId: 999999 }, {}, { lutId: draftId }, { lutId: hiddenId }]) {
      await fail(await downloadReq(request, c, body), 404, MSG.notFound, "DATA_NOT_FOUND");
    }
  });

  test("TC-12 khách Miễn phí tải LUT thường", async ({ request }) => {
    const c = await newCustomer(request);
    const n = await countOf(request, T.slug);
    const r = await download(request, c, T.id);
    expect(Object.keys(r).sort()).toEqual(["fileName", "url"]);
    expect(r.fileName).toBe(T_FILE);
    expect(r.url.startsWith(MINIO_ZIP_PREFIX), r.url).toBe(true);
    expect(r.url).toContain("X-Amz-Expires=300");
    expect(r.url).toContain("response-content-disposition");
    expect(await countOf(request, T.slug)).toBe(n + 1);
  });

  test("TC-13 link ký sẵn tải được đúng file zip", async ({ request }) => {
    const c = await newCustomer(request);
    const r = await download(request, c, T.id);
    const { res, entries } = await fetchZip(request, r.url);
    expect(res.headers()["content-type"]).toBe("application/zip");
    expect(res.headers()["content-disposition"]).toContain(`filename="${T_FILE}"`);
    expect(entries.map((e) => e.name)).toEqual([T_ENTRY]);
    expect(entries[0].method).toBe(8);
    expect(entries[0].data.equals(CUBE_A), "byte .cube trong zip khác file đã upload").toBe(true);
  });

  test("TC-14 bỏ chữ ký thì MinIO trả 403", async ({ request }) => {
    const c = await newCustomer(request);
    const r = await download(request, c, T.id);
    expect((await request.get(pathOf(r.url))).status()).toBe(403);
  });

  test("TC-15 tải liên tiếp: không giới hạn, mỗi lần một lượt, zip dùng lại", async ({ request }) => {
    const c = await newCustomer(request);
    const n = await countOf(request, T.slug);
    const a = await download(request, c, T.id);
    const b = await download(request, c, T.id);
    expect(pathOf(b.url)).toBe(pathOf(a.url));
    expect(await countOf(request, T.slug)).toBe(n + 2);
  });

  test("TC-16 khách Miễn phí tải LUT ★ → 403 PLAN_REQUIRED", async ({ request }) => {
    const c = await newCustomer(request);
    const m = await countOf(request, P.slug);
    await fail(await downloadReq(request, c, { lutId: P.id }), 403, MSG.planRequired, "PLAN_REQUIRED");
    expect(await countOf(request, P.slug)).toBe(m);
  });

  test("TC-17 khách Pro tải LUT ★", async ({ request }) => {
    const c = await proCustomer(request);
    const m = await countOf(request, P.slug);
    const r = await download(request, c, P.id);
    expect(r.fileName).toBe(P_FILE);
    const { entries } = await fetchZip(request, r.url);
    expect(entries.map((e) => e.name)).toEqual([P_ENTRY]);
    expect(await countOf(request, P.slug)).toBe(m + 1);
  });

  test("TC-18 sửa tiêu đề thì đóng gói lại với tên mới", async ({ request, api }) => {
    const c = await newCustomer(request);
    const before = await download(request, c, T.id);
    const lut = await getLut(api, T.id);
    await ok(await upsert(api, fullBody(lut, { title: `${T_TITLE} Mới` })));
    try {
      const r = await download(request, c, T.id);
      expect(r.fileName).toBe("Da-Lat-Tai-Thu-Moi-LUT-DownBeat.zip");
      expect(pathOf(r.url)).not.toBe(pathOf(before.url));
      const { entries } = await fetchZip(request, r.url);
      expect(entries.map((e) => e.name)).toEqual(["Da-Lat-Tai-Thu-Moi-LUT/Assets/Da-Lat-Tai-Thu-Moi.cube"]);
    } finally {
      // Trả tiêu đề cũ để các test giao diện tìm theo "Đà Lạt Tải Thử"; slug có thể đổi theo tiêu đề
      await ok(await upsert(api, fullBody(await getLut(api, T.id), { title: T_TITLE })));
      T = await getLut(api, T.id);
    }
  });

  test("TC-19 đổi file .cube thì đóng gói lại từ file mới", async ({ request, api }) => {
    const c = await newCustomer(request);
    const before = await download(request, c, T.id);
    await ok(await upload(api, T.id, "CUBE", cubePart(CUBE_B)));
    const r = await download(request, c, T.id);
    expect(r.fileName).toBe(T_FILE);
    expect(pathOf(r.url)).not.toBe(pathOf(before.url));
    const { entries } = await fetchZip(request, r.url);
    expect(entries.map((e) => e.name)).toEqual([T_ENTRY]);
    expect(entries[0].data.equals(CUBE_B), "zip vẫn chứa .cube cũ").toBe(true);
  });

  // Chờ đúng thời hạn ghi trong link (mặc định 300 giây). Chạy nhanh: bật backend với LUT_DOWNLOAD_URL_TTL=10s.
  test("TC-31 gói hết hạn: không cấp link mới; link cũ chỉ sống đến hết hạn ký", async ({ request }) => {
    const c = await newCustomer(request, "Khách Hết Hạn");
    const o = await ok<{ code: string }>(
      await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" }, headers: bearer(c.token) })
    );
    await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(c.token) }));
    const old = await download(request, c, P.id);
    const ttl = Number(new URL(old.url).searchParams.get("X-Amz-Expires"));
    test.setTimeout((ttl + 60) * 1000);

    sql(`UPDATE subscription SET end_date = CURDATE() - INTERVAL 2 DAY WHERE user_id=${c.userId}`);
    await fail(await downloadReq(request, c, { lutId: P.id }), 403, MSG.planRequired, "PLAN_REQUIRED");
    expect((await request.get(old.url)).status(), "link cũ còn trong hạn ký").toBe(200);

    await new Promise((r) => setTimeout(r, (ttl + 2) * 1000));
    expect((await request.get(old.url)).status(), "link cũ đã quá hạn ký").toBe(403);
  });
});

// ───────────────────────── Giao diện ─────────────────────────

const doneDialog = (page: Page) => page.getByRole("dialog", { name: "Đã tải xong" });
const upgradeDialog = (page: Page) => page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" });
const relatedList = (page: Page) => page.locator('ul[aria-label="LUT tương tự"]');
const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const downloadsValue = (page: Page) => page.locator("dt", { hasText: "Lượt tải" }).locator("xpath=following-sibling::dd[1]");
/** Nút "Đóng" ở chân hộp thoại (nút X góc trên cũng tên "Đóng"). */
const footerClose = (page: Page) => doneDialog(page).getByRole("button", { name: "Đóng", exact: true }).last();
const shopHeader = (page: Page) => page.locator("header").first();

async function openDetail(page: Page, slug: string, c?: Customer) {
  await openShop(page, `/luts/${slug}`, { ready: "h1", ...(c ? { tokens: c } : {}) });
}

/** Bấm nút, chờ sự kiện download, trả tên file gợi ý. */
async function clickAndDownload(page: Page, click: () => Promise<void>) {
  const dl = page.waitForEvent("download");
  await click();
  return (await dl).suggestedFilename();
}

test.describe("giao diện", () => {
  test("TC-20 tải LUT thường ở trang chi tiết", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openDetail(page, T.slug, c);
    const n = Number(await downloadsValue(page).innerText());
    await docShot(page, "01-chi-tiet-lut");

    const name = await clickAndDownload(page, () => page.getByRole("button", { name: "Tải miễn phí" }).click());
    expect(name).toBe(T_FILE);
    const d = doneDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText(`${T_FILE} đã được lưu vào thư mục Tải xuống.`);
    await expect(d).toContainText("Cách dùng");
    await expect(d).toContainText("Giải nén file .zip, file LUT nằm trong thư mục Assets.");
    await expect(d).toContainText("Kéo file .cube vào Premiere Pro, DaVinci Resolve, Final Cut Pro hoặc CapCut.");
    await expect(toasts(page).filter({ hasText: "Đã tải" })).toHaveCount(0);
    await docShot(page, "02-da-tai-xong");

    await footerClose(page).click();
    await expect(d).toBeHidden();
    await expect(downloadsValue(page)).toHaveText(String(n + 1));
  });

  test("TC-21 khối LUT tương tự trong hộp thoại", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openDetail(page, T.slug, c);
    await clickAndDownload(page, () => page.getByRole("button", { name: "Tải miễn phí" }).click());
    const items = relatedList(page).locator("> li");
    await expect(items.first()).toBeVisible();
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(1);
    expect(count).toBeLessThanOrEqual(4);
    const hrefs = await relatedList(page).getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(hrefs.length).toBe(count);
    expect(hrefs).not.toContain(`/luts/${T.slug}`);
    await docShot(page, "03-lut-tuong-tu");

    const first = hrefs[0]!;
    await relatedList(page).getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    await expect(doneDialog(page)).toBeHidden();
  });

  test("TC-22 Tải lại, Xem thêm LUT, Đóng", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openDetail(page, T.slug, c);
    await clickAndDownload(page, () => page.getByRole("button", { name: "Tải miễn phí" }).click());
    const d = doneDialog(page);
    await expect(d).toBeVisible();

    const again = await clickAndDownload(page, () => d.getByRole("button", { name: "Tải lại" }).click());
    expect(again).toBe(T_FILE);
    await expect(d).toBeVisible();

    await d.getByText("Xem thêm LUT", { exact: true }).click();
    await expect(page).toHaveURL(/\/luts$/);
    await expect(d).toBeHidden();

    await page.goto(`/luts/${T.slug}`);
    await clickAndDownload(page, () => page.getByRole("button", { name: "Tải miễn phí" }).click());
    await expect(d).toBeVisible();
    const before = page.url();
    await footerClose(page).click();
    await expect(d).toBeHidden();
    expect(page.url()).toBe(before);
  });

  test("TC-23 tải từ thẻ ở lưới /luts", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openShop(page, `/luts?q=${encodeURIComponent(T_TITLE)}`, { tokens: c });
    const card = cardByTitle(page, T_TITLE);
    await card.hover();
    const name = await clickAndDownload(page, () => card.getByRole("button", { name: `Tải ${T_TITLE}` }).click());
    expect(name).toBe(T_FILE);
    await expect(doneDialog(page)).toBeVisible();
  });

  test("TC-24 chưa đăng nhập: đăng ký xong tự tải", async ({ page }) => {
    await openDetail(page, T.slug);
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" });
    await expect(reg).toBeVisible();
    await expect(reg.getByText(T_TITLE, { exact: true })).toBeVisible();
    await reg.getByLabel("Họ tên").fill("Khách Đăng Ký Tải");
    await reg.getByLabel("Email").fill(newEmail());
    await reg.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
    await reg.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
    const name = await clickAndDownload(page, async () => {
      await reg.getByRole("button", { name: "Tạo tài khoản" }).click();
      await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    });
    expect(name).toBe(T_FILE);
    await expect(doneDialog(page)).toBeVisible();
  });

  test("TC-25 khách Miễn phí bấm LUT ★: hộp thoại nâng cấp, không gọi API", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openDetail(page, P.slug, c);
    let calls = 0;
    let downloaded = false;
    page.on("request", (r) => {
      if (r.url().includes("/api/lut/download")) calls++;
    });
    page.on("download", () => (downloaded = true));
    await page.getByRole("button", { name: "Tải LUT Premium" }).click();
    await expect(upgradeDialog(page)).toBeVisible();
    await docShot(page, "04-nang-cap");
    await page.waitForTimeout(500);
    expect(calls).toBe(0);
    expect(downloaded).toBe(false);
  });

  test("TC-26 phiên ghi gói Pro nhưng server từ chối → hộp thoại nâng cấp", async ({ page, request }) => {
    const c = await newCustomer(request);
    const in10 = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await page.route("**/api/account/me", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.result.plan = "pro";
      body.result.planExpiresAt = in10;
      await route.fulfill({ response: res, json: body });
    });
    const statuses: number[] = [];
    let downloaded = false;
    page.on("response", (r) => {
      if (r.url().includes("/api/lut/download")) statuses.push(r.status());
    });
    page.on("download", () => (downloaded = true));
    await openDetail(page, P.slug, c);
    await page.getByRole("button", { name: "Tải LUT Premium" }).click();
    await expect(upgradeDialog(page)).toBeVisible();
    await expect.poll(() => statuses).toEqual([403]);
    await page.waitForTimeout(500);
    await expect(toasts(page)).toHaveCount(0);
    expect(downloaded).toBe(false);
  });

  test("TC-27 khách Pro tải LUT ★", async ({ page, request }) => {
    const c = await proCustomer(request);
    await openDetail(page, P.slug, c);
    const name = await clickAndDownload(page, () => page.getByRole("button", { name: "Tải LUT Premium" }).click());
    expect(name).toBe(P_FILE);
    await expect(doneDialog(page)).toBeVisible();
  });

  test("TC-28 MinIO lỗi → toast, không hộp thoại, bấm lại được", async ({ page, request }) => {
    const c = await newCustomer(request);
    let calls = 0;
    await page.route("**/api/lut/download", (route) => {
      calls++;
      return route.fulfill({
        status: 503,
        json: { path: "/api/lut/download", code: 503, errorCode: "LUT_FILE_UNAVAILABLE", message: MSG.unavailable }
      });
    });
    await openDetail(page, T.slug, c);
    const btn = page.getByRole("button", { name: "Tải miễn phí" });
    await btn.click();
    await expect(toasts(page).filter({ hasText: MSG.unavailable })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await docShot(page, "05-loi-file");
    await expect(btn).toBeEnabled();
    await btn.click();
    await expect.poll(() => calls).toBe(2);
  });

  test("TC-29 hết phiên giữa chừng → hộp thoại đăng nhập kèm thẻ LUT", async ({ page, request }) => {
    const c = await newCustomer(request);
    const unauthorized = (path: string) => ({
      status: 401,
      json: { path, code: 401, errorCode: "LOGIN", message: "Chưa đăng nhập" }
    });
    await openDetail(page, T.slug, c);
    await page.route("**/api/lut/download", (route) => route.fulfill(unauthorized("/api/lut/download")));
    await page.route("**/api/auth/refresh", (route) => route.fulfill(unauthorized("/api/auth/refresh")));
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const login = page.getByRole("dialog", { name: "Đăng nhập" });
    await expect(login).toBeVisible();
    await expect(login.getByText(T_TITLE, { exact: true })).toBeVisible();
    await docShot(page, "06-dang-nhap-lai");
    await page.keyboard.press("Escape");
    await expect(login).toBeHidden();
    await expect(shopHeader(page).getByRole("button", { name: "Đăng nhập", exact: true })).toBeVisible();
  });

  test("TC-30 hộp thoại trên điện thoại", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const c = await newCustomer(request);
    await openDetail(page, T.slug, c);
    await clickAndDownload(page, () => page.getByRole("button", { name: "Tải miễn phí" }).click());
    const d = doneDialog(page);
    await expect(d).toBeVisible();
    const items = relatedList(page).locator("> li");
    await expect(items.nth(1)).toBeVisible();
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const [a, b] = [await items.nth(0).boundingBox(), await items.nth(1).boundingBox()];
    expect(Math.abs(a!.y - b!.y), "2 ô đầu không cùng hàng → không phải 2 cột").toBeLessThan(2);
    expect(b!.x).toBeGreaterThan(a!.x);
    await docShot(page, "07-dien-thoai");
    await footerClose(page).scrollIntoViewIfNeeded();
    await expect(footerClose(page)).toBeInViewport();
  });
});
