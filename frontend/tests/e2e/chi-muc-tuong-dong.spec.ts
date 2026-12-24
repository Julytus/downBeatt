import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { ACCOUNTS, API_URL, accountTokens, docShot, expect, test } from "./support/fixtures";
import { cards, newEmail, openShop, TOTAL_LUTS } from "./support/shop";

/**
 * Nghiệm thu plan/chi-muc-tuong-dong.md (TC-16 → TC-27; TC-01 → TC-15 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/chi-muc-tuong-dong.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/chi-muc-tuong-dong.spec.ts --headed --workers=1
 *
 * Thứ tự trong file (chạy tuần tự): TC-16 → TC-20 (kho đúng 36 LUT), TC-25, TC-26 (cũng cần kho 36),
 * rồi nhóm TC-21 → TC-24 (tạo cặp sinh đôi T1 / T2, tự dọn ở afterAll của nhóm) và TC-27.
 * LUT tạm có tiêu đề bắt đầu "E2E Chỉ Mục "; afterAll cuối file ẩn rồi xoá mọi LUT như vậy (kể cả rác lần trước).
 */
test.describe.configure({ mode: "default" });

const PREFIX = "E2E Chỉ Mục ";
const PUB = `${API_URL}/lut/public`;
const NOT_FOUND = "Không tìm thấy LUT";
const SKIP_REASON = "kho không còn đúng 36 LUT mẫu";
const PASSWORD = "Admin@123";
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

interface Item {
  id: number;
  slug: string;
  title: string;
  style?: string;
  downloadCount: number;
  similarity?: number;
  [k: string]: unknown;
}
interface Paged<T = Item> {
  total: number;
  page: number;
  items: T[];
}
interface LutDetail {
  id: number;
  slug: string;
  title: string;
  description?: string;
  creatorId: number;
  style: string;
  isPremium: number;
  status: "DRAFT" | "PUBLISHED" | "HIDDEN";
  previewType: "BEFORE_AFTER" | "VIDEO";
  tags: string[];
  categories: string[];
}

// ───────────────────────── Helper ─────────────────────────

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

/** `related` công khai, không token. */
const related = async (request: APIRequestContext, slug: string, params: Record<string, number> = {}) =>
  ok<Paged>(await request.get(`${PUB}/related`, { params: { slug, ...params } }));

async function publicTotal(request: APIRequestContext) {
  return (await ok<Paged>(await request.get(`${PUB}/list`, { params: { limit: 1 } }))).total;
}

/** Kho đúng 36 LUT mẫu chưa? (TC-16, TC-25, TC-26 chỉ đúng khi đủ điều kiện này) */
async function skipUnlessSeed(request: APIRequestContext) {
  test.skip((await publicTotal(request)) !== TOTAL_LUTS, SKIP_REASON);
}

/** .cube N = 17 (r chạy nhanh nhất); `map` biến (r, g, b) của identity. */
function cube(map: (r: number, g: number, b: number) => [number, number, number] = (r, g, b) => [r, g, b], n = 17) {
  const lines = ['TITLE "E2E chi muc"', `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const v = map(r / (n - 1), g / (n - 1), b / (n - 1));
        lines.push(v.map((x) => x.toFixed(6)).join(" "));
      }
  return Buffer.from(lines.join("\n") + "\n");
}
const CUBE_IDENTITY = cube();
/** File "ấm": đỏ × 1.15 cắt về 1, xanh dương × 0.75 (TC-24). */
const CUBE_WARM = cube((r, g, b) => [Math.min(1, r * 1.15), g, b * 0.75]);
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

const upload = (api: APIRequestContext, id: number, kind: string, buffer: Buffer, name: string, mimeType: string) =>
  api.post("lut/upload", { multipart: { id: String(id), kind, file: { name, mimeType, buffer } } });
const uploadCube = (api: APIRequestContext, id: number, buffer = CUBE_IDENTITY) =>
  upload(api, id, "CUBE", buffer, "e2e.cube", "application/octet-stream");
const publish = (api: APIRequestContext, id: number) => api.post(`lut/publish/${id}`);
const hide = (api: APIRequestContext, id: number) => api.post(`lut/hide/${id}`);

async function analogLabId(api: APIRequestContext) {
  const list = await ok<{ id: number; name: string }[]>(await api.get("lut/creators"));
  const c = list.find((x) => x.name === "Analog Lab");
  expect(c, "thiếu tác giả Analog Lab").toBeTruthy();
  return c!.id;
}

/** Nội dung của một cặp sinh đôi (TC-21): cùng tiêu đề, mô tả, tác giả, phong cách, thẻ, danh mục, file. */
const twinInfo = (u: string, creatorId: number) => ({
  title: `${PREFIX}${u}`,
  description: "Bản sinh đôi để kiểm chỉ mục",
  creatorId,
  style: "du-lich",
  isPremium: 0,
  previewType: "BEFORE_AFTER",
  tags: [`cm-${u}-a`, `cm-${u}-b`, `cm-${u}-c`],
  categories: ["du-lich", "capcut"]
});

/** Tạo LUT nháp đủ điều kiện từ `info` (đủ ảnh + .cube identity). Chưa xuất bản. */
async function createReady(api: APIRequestContext, info: ReturnType<typeof twinInfo>) {
  const draft = await ok<LutDetail>(await api.post("lut/update", { data: { title: info.title, creatorId: info.creatorId, style: info.style } }));
  for (const kind of ["COVER", "BEFORE", "AFTER"]) await ok(await upload(api, draft.id, kind, PNG_1PX, "e2e.png", "image/png"));
  await ok(await uploadCube(api, draft.id));
  return ok<LutDetail>(await api.post("lut/update", { data: { id: draft.id, ...info } }));
}

async function createPublished(api: APIRequestContext, info: ReturnType<typeof twinInfo>) {
  const lut = await createReady(api, info);
  return ok<LutDetail>(await publish(api, lut.id));
}

/** Ẩn rồi xoá mọi LUT tạm "E2E Chỉ Mục …". Lần ẩn cuối dựng lại chỉ mục nên kho về 36 LUT. */
async function cleanup(api: APIRequestContext) {
  const res = await api.get("lut/list", { params: { keyword: "E2E", limit: 100 } });
  if (!res.ok()) return;
  const items = ((await res.json()).result as Paged<Item & { status: string }>).items.filter((i) => i.title.startsWith(PREFIX));
  for (const item of items) {
    if (item.status === "PUBLISHED") await hide(api, item.id);
    await api.post(`lut/delete/${item.id}`);
  }
}

async function adminApi(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  return playwright.request.newContext({ baseURL: `${API_URL}/`, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
}

test.afterAll(async ({ playwright }) => {
  const api = await adminApi(playwright);
  try {
    await cleanup(api);
  } finally {
    await api.dispose();
  }
});

/** §9.2: giá trị tham chiếu trên 36 LUT mẫu. */
const REFERENCE: Record<string, [string, number][]> = {
  noir: [
    ["chi-than", 0.8574],
    ["bac-xam", 0.7975],
    ["anh-trang", 0.1189]
  ],
  "kodak-400": [
    ["fuji-classic", 0.738],
    ["super-8", 0.5944],
    ["chan-dung-mem", 0.4952],
    ["lua-trang", 0.4892],
    ["pastel-hong", 0.4559]
  ],
  "xanh-dem": [
    ["anh-trang", 0.8378],
    ["bang-gia", 0.7673],
    ["da-lat-suong", 0.6029],
    ["bac-cuc", 0.5884],
    ["mua-pho", 0.5241],
    ["pho-dem", 0.444]
  ],
  "hoang-hon-sai-gon": [
    ["mua-thu-ha-noi", 0.7172],
    ["dien-anh-thuan", 0.6577],
    ["mat-ong", 0.6465],
    ["ngay-cuoi", 0.5422],
    ["co-dien", 0.4518]
  ]
};

// ───────────────────────── API (kho 36 LUT mẫu) ─────────────────────────

test.describe("API", () => {
  test("TC-16 giá trị tham chiếu trên 36 LUT mẫu", async ({ request }) => {
    await skipUnlessSeed(request);
    for (const [slug, expected] of Object.entries(REFERENCE)) {
      const r = await related(request, slug, { limit: 6 });
      expect(r.total, slug).toBe(35);
      expected.forEach(([s, sim], i) => {
        expect(r.items[i]?.slug, `${slug} vị trí ${i + 1}`).toBe(s);
        expect(typeof r.items[i].similarity, `${slug} → ${s} thiếu similarity`).toBe("number");
        expect(Math.abs(r.items[i].similarity! - sim), `${slug} → ${s}: ${r.items[i].similarity} ≠ ${sim}`).toBeLessThanOrEqual(0.005);
      });
    }
    const noir = await related(request, "noir", { limit: 6 });
    expect(noir.items[2].similarity!).toBeLessThan(0.2);
    // Mẫu §5.1: item đầu của noir đủ field public
    expect(noir.items[0]).toMatchObject({
      id: 26,
      slug: "chi-than",
      title: "Chì Than",
      creatorName: "Mono Works",
      style: "den-trang",
      isPremium: 1,
      previewType: "BEFORE_AFTER",
      categories: ["den-trang", "premiere-pro", "davinci-resolve", "final-cut-pro", "capcut"]
    });
    // Thứ tự tag do repository có sẵn quyết định (sắp theo chữ cái), không thuộc hợp đồng lát này
    expect([...(noir.items[0].tags as string[])].sort()).toEqual(["tương phản", "đen trắng"].sort());
    for (const k of ["coverUrl", "beforeUrl", "afterUrl", "publishedTime", "downloadCount", "creatorId"]) {
      expect(noir.items[0][k], `item thiếu ${k}`).toBeDefined();
    }
    const xanh = await related(request, "xanh-dem", { limit: 6 });
    expect(xanh.items.slice(0, 5).map((i) => i.style)).toEqual(Array(5).fill("lanh"));
    const hh = await related(request, "hoang-hon-sai-gon", { limit: 6 });
    expect(hh.items.slice(0, 4).map((i) => i.style)).toEqual(Array(4).fill("am-ap"));
  });

  test("TC-17 mọi LUT đã xuất bản có danh sách đúng dạng", async ({ request }) => {
    const n = await publicTotal(request);
    const all: Item[] = [];
    for (let page = 1; all.length < n; page++) {
      const r = await ok<Paged>(await request.get(`${PUB}/list`, { params: { page, limit: 48 } }));
      if (r.items.length === 0) break;
      all.push(...r.items);
    }
    expect(all.length).toBe(n);
    for (const lut of all) {
      const r = await related(request, lut.slug, { limit: 48 });
      const where = `related(${lut.slug})`;
      expect(r.total, where).toBe(Math.min(n - 1, 50));
      let prev = Infinity;
      for (const item of r.items) {
        expect(item.slug, where).not.toBe(lut.slug);
        expect(typeof item.similarity, `${where} → ${item.slug} thiếu similarity`).toBe("number");
        expect(item.similarity!, where).toBeGreaterThanOrEqual(0);
        expect(item.similarity!, where).toBeLessThanOrEqual(1);
        expect(item.similarity!, `${where}: similarity tăng ở ${item.slug}`).toBeLessThanOrEqual(prev);
        prev = item.similarity!;
        expect(item, `${where} → ${item.slug} lộ fileKey`).not.toHaveProperty("fileKey");
        expect(item, `${where} → ${item.slug} lộ status`).not.toHaveProperty("status");
      }
    }
  });

  test("TC-18 LUT nháp / ẩn không bao giờ xuất hiện", async ({ request }) => {
    for (const slug of ["hoang-hon-sai-gon", "kodak-400"]) {
      const r = await related(request, slug, { limit: 48 });
      const slugs = r.items.map((i) => i.slug);
      expect(slugs, slug).not.toContain("hoang-hon-cu");
      expect(slugs, slug).not.toContain("thu-nghiem-nhap");
    }
  });

  test("TC-19 phân trang", async ({ request }) => {
    const p1 = await related(request, "noir", { page: 1, limit: 4 });
    const p2 = await related(request, "noir", { page: 2, limit: 4 });
    const p8 = await related(request, "noir", { page: 1, limit: 8 });
    expect(p1.items).toHaveLength(4);
    expect(p2.items).toHaveLength(4);
    const joined = [...p1.items, ...p2.items].map((i) => i.slug);
    expect(joined).toEqual(p8.items.map((i) => i.slug));
    expect(new Set(joined).size).toBe(8);

    const big = await related(request, "noir", { limit: 100 });
    expect(big.items.length).toBeLessThanOrEqual(48);
    expect(big.items.length).toBe(Math.min(big.total, 48));

    const far = await related(request, "noir", { page: 10, limit: 12 });
    expect(far.items).toEqual([]);
    expect(far.total).toBe(p1.total);
  });

  test("TC-20 lỗi: slug không có / nháp / ẩn → 404; thiếu slug → 400", async ({ request }) => {
    for (const slug of ["khong-ton-tai-xyz", "hoang-hon-cu", "thu-nghiem-nhap"]) {
      const res = await request.get(`${PUB}/related`, { params: { slug } });
      expect(res.status(), slug).toBe(404);
      const body = await res.json();
      expect(body.errorCode, slug).toBe("DATA_NOT_FOUND");
      expect(body.message, slug).toBe(NOT_FOUND);
    }
    expect((await request.get(`${PUB}/related`)).status()).toBe(400);
  });
});

// ───────────────────────── Giao diện (kho 36 LUT mẫu) ─────────────────────────

const RELATED_GRID = 'ul[aria-label="LUT liên quan"]';
const doneDialog = (page: Page) => page.getByRole("dialog", { name: "Đã tải xong" });
const similarList = (page: Page) => page.locator('ul[aria-label="LUT tương tự"]');

async function scrollToRelated(page: Page) {
  const heading = page.getByRole("heading", { level: 2, name: "Có thể bạn cũng thích" });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toBeVisible();
}

test.describe("giao diện kho mẫu", () => {
  test("TC-25 UI-05 Có thể bạn cũng thích ở trang chi tiết", async ({ page, request }) => {
    await skipUnlessSeed(request);
    await openShop(page, "/luts/noir", { ready: "h1" });
    await scrollToRelated(page);
    const grid = cards(page, RELATED_GRID);
    await expect(grid).toHaveCount(12);
    await expect(grid.nth(0).getByRole("heading", { level: 3 })).toHaveText("Chì Than");
    await expect(grid.nth(1).getByRole("heading", { level: 3 })).toHaveText("Bạc Xám");
    const names = await grid.getByRole("heading", { level: 3 }).allInnerTexts();
    expect(names).not.toContain("Noir");
    await grid.nth(0).scrollIntoViewIfNeeded();
    await docShot(page, "01-co-the-ban-cung-thich");
  });

  test("TC-26 LUT tương tự sau khi tải", async ({ page, request }) => {
    await skipUnlessSeed(request);
    const t = await ok<{ token: string; refreshToken: string; userId: number }>(
      await request.post(`${API_URL}/account/register`, {
        data: { name: "Khách Chỉ Mục", email: newEmail(), plainPassword: PASSWORD }
      })
    );
    await openShop(page, "/luts/noir", { ready: "h1", tokens: t });
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    await dl;
    await expect(doneDialog(page)).toBeVisible();
    await expect(doneDialog(page)).toContainText("LUT tương tự");
    const items = similarList(page).locator("> li");
    await expect(items).toHaveCount(4);
    const hrefs = await similarList(page)
      .getByRole("link")
      .evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(hrefs[0]).toBe("/luts/chi-than");
    expect(hrefs[1]).toBe("/luts/bac-xam");
    expect(hrefs).not.toContain("/luts/noir");
    await docShot(page, "02-lut-tuong-tu");
  });
});

// ───────────────────────── API: thay đổi kho kéo theo dựng lại chỉ mục ─────────────────────────

test.describe("API thay đổi kho", () => {
  test.describe.configure({ mode: "serial" });

  const u = uid();
  let T1: LutDetail;
  let T2: LutDetail;
  let totalBefore = 0;

  test.afterAll(async ({ playwright }) => {
    const api = await adminApi(playwright);
    try {
      await cleanup(api);
    } finally {
      await api.dispose();
    }
  });

  test("TC-21 LUT mới xuất bản có mặt ngay", async ({ api, request }) => {
    const info = twinInfo(u, await analogLabId(api));
    T1 = await createPublished(api, info);
    totalBefore = (await related(request, T1.slug, { limit: 48 })).total;

    T2 = await createReady(api, info);
    expect(T2.slug).not.toBe(T1.slug);
    await ok(await publish(api, T2.id));
    // Không chờ: khi publish trả 200, chỉ mục đã được dựng lại (§5.2)
    const r1 = await related(request, T1.slug, { limit: 48 });
    const r2 = await related(request, T2.slug, { limit: 48 });
    expect(r1.items[0].slug).toBe(T2.slug);
    expect(r1.items[0].similarity!).toBeGreaterThanOrEqual(0.9999);
    expect(r2.items[0].slug).toBe(T1.slug);
    expect(r2.items[0].similarity!).toBeGreaterThanOrEqual(0.9999);
    expect(r1.total).toBe(totalBefore + 1);
  });

  test("TC-22 ẩn rồi xuất bản lại", async ({ api, request }) => {
    await ok(await hide(api, T2.id));
    const hidden = await related(request, T1.slug, { limit: 48 });
    expect(hidden.items.map((i) => i.slug)).not.toContain(T2.slug);
    expect(hidden.total).toBe(totalBefore);

    await ok(await publish(api, T2.id));
    const back = await related(request, T1.slug, { limit: 48 });
    expect(back.items[0].slug).toBe(T2.slug);
    expect(back.items[0].similarity!).toBeGreaterThanOrEqual(0.9999);
  });

  test("TC-23 sửa LUT đang xuất bản thì tính lại", async ({ api, request }) => {
    const cur = await ok<LutDetail>(await api.get("lut/get", { params: { id: T2.id } }));
    await ok(
      await api.post("lut/update", {
        data: {
          id: cur.id,
          title: cur.title,
          description: cur.description ?? "",
          creatorId: cur.creatorId,
          style: "lanh",
          isPremium: cur.isPremium,
          previewType: cur.previewType,
          tags: [`cm2-${u}-a`, `cm2-${u}-b`, `cm2-${u}-c`],
          categories: ["lanh"]
        }
      })
    );
    const r = await related(request, T1.slug, { limit: 48 });
    const t2 = r.items.find((i) => i.slug === T2.slug);
    expect(t2, "T2 phải còn trong related(T1)").toBeTruthy();
    expect(Math.abs(t2!.similarity! - 0.4), `similarity ${t2!.similarity}`).toBeLessThanOrEqual(0.0001);
  });

  test("TC-24 đổi file .cube của LUT đang xuất bản thì tính lại", async ({ api, request }) => {
    await ok(await uploadCube(api, T2.id, CUBE_WARM));
    const r = await related(request, T1.slug, { limit: 48 });
    const t2 = r.items.find((i) => i.slug === T2.slug);
    expect(t2, "T2 phải còn trong related(T1)").toBeTruthy();
    expect(t2!.similarity!, `similarity ${t2!.similarity}`).toBeLessThan(0.35);
  });
});

// ───────────────────────── Giao diện: LUT mới xuất bản ─────────────────────────

test.describe("giao diện LUT mới", () => {
  test("TC-27 LUT mới xuất bản hiện ngay ở trang của LUT giống nó", async ({ page, api }) => {
    const info = twinInfo(uid(), await analogLabId(api));
    try {
      const t1 = await createPublished(api, info);
      const t2 = await createPublished(api, info);
      await openShop(page, `/luts/${t1.slug}`, { ready: "h1" });
      await scrollToRelated(page);
      const first = cards(page, RELATED_GRID).first();
      await expect(first).toBeVisible();
      await expect(first.getByRole("link").first()).toHaveAttribute("href", `/luts/${t2.slug}`);
      await first.scrollIntoViewIfNeeded();
      await docShot(page, "03-lut-moi-xuat-ban");
    } finally {
      await cleanup(api);
    }
  });
});
