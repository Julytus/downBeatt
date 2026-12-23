import type { APIRequestContext, APIResponse, Locator, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { ACCOUNTS, API_URL, accountTokens, docShot, expect, test } from "./support/fixtures";
import { cardByTitle, newEmail, openShop, skipPreferenceStep } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/bo-suu-tap.md (TC-09 → TC-39; TC-01 → TC-08 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/bo-suu-tap.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/bo-suu-tap.spec.ts --headed --workers=1
 *
 * Mỗi test tự đăng ký khách mới, nên không phụ thuộc thứ tự. Lưu LUT vào bộ không đổi download_count,
 * nên dùng thẳng LUT mẫu (xanh-dien-anh, mua-thu-ha-noi, kodak-400 ★, noir) + LUT không xuất bản có sẵn
 * (thu-nghiem-nhap DRAFT, hoang-hon-cu HIDDEN). TC-17 tự tạo rồi xoá LUT "Bộ Sưu Tập Thử".
 * Khách Pro: đăng ký → order/create pro MONTH (payOS thật) → order/mock-pay (profile local).
 *
 * `updated_time` / `collection_item.created_time` là DATETIME (giây), nên các test kiểm thứ tự
 * chờ > 1 giây giữa hai lần ghi (`tick()`), không thì hoà giây và rơi về sắp theo id.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const PASSWORD = "matkhau123";
const tick = () => new Promise((r) => setTimeout(r, 1100));

const MSG = {
  collectionNotFound: "Không tìm thấy bộ sưu tập",
  lutNotFound: "Không tìm thấy LUT",
  limit: "Gói Miễn phí lưu được tối đa 3 bộ sưu tập",
  nameExists: "Bạn đã có bộ sưu tập tên này"
};

interface PublicLut {
  id: number;
  slug: string;
  title: string;
  coverUrl: string;
  creatorName?: string;
  categories?: string[];
  [k: string]: unknown;
}
interface Coll {
  id: number;
  name: string;
  itemCount: number;
  coverUrls: string[];
  containsLut?: boolean;
  luts?: PublicLut[];
  createdTime: string;
  updatedTime: string;
  [k: string]: unknown;
}
type Customer = { token: string; refreshToken: string; userId: number; email: string; name: string };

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
const notFoundColl = (res: APIResponse) => fail(res, 404, MSG.collectionNotFound, "DATA_NOT_FOUND");
const notFoundLut = (res: APIResponse) => fail(res, 404, MSG.lutNotFound, "DATA_NOT_FOUND");

async function adminApi(playwright: PlaywrightWorkerArgs["playwright"]) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  return playwright.request.newContext({ baseURL: `${API_URL}/`, extraHTTPHeaders: bearer(token) });
}

async function newCustomer(request: APIRequestContext, name = "Khách Bộ Sưu Tập"): Promise<Customer> {
  const email = newEmail();
  const t = await ok<{ token: string; refreshToken: string; userId: number }>(
    await request.post(url("account/register"), { data: { name, email, plainPassword: PASSWORD } })
  );
  return { ...t, email, name };
}

async function proCustomer(request: APIRequestContext) {
  const c = await newCustomer(request, "Khách Pro Bộ Sưu Tập");
  const o = await ok<{ code: string }>(
    await request.post(url("order/create"), { data: { planCode: "pro", cycle: "MONTH" }, headers: bearer(c.token) })
  );
  await ok(await request.post(url(`order/mock-pay/${o.code}`), { headers: bearer(c.token) }));
  return c;
}

/** Gọi 6 endpoint `/collection/*` bằng token của khách `c` (null = không token). */
function coll(request: APIRequestContext, c: Customer | null) {
  const headers = c ? bearer(c.token) : {};
  return {
    listRes: (lutId?: number) =>
      request.get(url("collection/my-list"), { headers, ...(lutId != null ? { params: { lutId } } : {}) }),
    getRes: (id?: number | string) =>
      request.get(url("collection/get"), { headers, ...(id != null ? { params: { id } } : {}) }),
    saveRes: (data: Record<string, unknown>) => request.post(url("collection/update"), { data, headers }),
    deleteRes: (id: number) => request.post(url(`collection/delete/${id}`), { headers }),
    addRes: (collectionId: number, lutId: number) =>
      request.post(url("collection/item/add"), { data: { collectionId, lutId }, headers }),
    removeRes: (collectionId: number, lutId: number) =>
      request.post(url("collection/item/remove"), { data: { collectionId, lutId }, headers }),

    list: async (lutId?: number) =>
      ok<Coll[]>(await request.get(url("collection/my-list"), { headers, ...(lutId != null ? { params: { lutId } } : {}) })),
    get: async (id: number) => ok<Coll>(await request.get(url("collection/get"), { headers, params: { id } })),
    create: async (name: string, lutId?: number) =>
      ok<Coll>(await request.post(url("collection/update"), { data: { name, ...(lutId ? { lutId } : {}) }, headers })),
    add: async (collectionId: number, lutId: number) =>
      ok<Coll>(await request.post(url("collection/item/add"), { data: { collectionId, lutId }, headers })),
    remove: async (collectionId: number, lutId: number) =>
      ok<Coll>(await request.post(url("collection/item/remove"), { data: { collectionId, lutId }, headers }))
  };
}

const publicLut = async (request: APIRequestContext, slug: string) =>
  ok<PublicLut>(await request.get(url("lut/public/get"), { params: { slug } }));

async function idBySlug(api: APIRequestContext, slug: string) {
  const r = await ok<{ items: { id: number; slug: string }[] }>(await api.get("lut/list", { params: { keyword: slug, limit: 100 } }));
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug}`).toBeTruthy();
  return item!.id;
}

// ───────────────────────── LUT riêng cho TC-17 (chép từ quan-ly-lut / tai-lut) ─────────────────────────

const H_TITLE = "Bộ Sưu Tập Thử";
function cube17() {
  const n = 17;
  const lines = [`TITLE "E2E bo-suu-tap"`, `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push([r, g, b].map((v) => (v / (n - 1)).toFixed(6)).join(" "));
  return Buffer.from(lines.join("\n") + "\n");
}
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
interface AdminLut {
  id: number;
  slug: string;
  title: string;
  description?: string;
  creatorId: number;
  style: string;
  isPremium: number;
  previewType: string;
  status: string;
  coverUrl?: string;
  tags: string[];
  categories: string[];
}
async function createPublished(api: APIRequestContext, title: string) {
  const creators = await ok<{ id: number; name: string }[]>(await api.get("lut/creators"));
  const creatorId = creators.find((c) => c.name === "Analog Lab")!.id;
  const draft = await ok<AdminLut>(await api.post("lut/update", { data: { title, creatorId, style: "phim-nhua" } }));
  const upload = (kind: string, file: { name: string; mimeType: string; buffer: Buffer }) =>
    api.post("lut/upload", { multipart: { id: String(draft.id), kind, file } });
  for (const kind of ["COVER", "BEFORE", "AFTER"])
    await ok(await upload(kind, { name: "e2e.png", mimeType: "image/png", buffer: PNG_1PX }));
  await ok(await upload("CUBE", { name: "e2e.cube", mimeType: "application/octet-stream", buffer: cube17() }));
  const ready = await ok<AdminLut>(
    await api.post("lut/update", {
      data: {
        id: draft.id,
        title,
        description: "",
        creatorId,
        style: "phim-nhua",
        isPremium: 0,
        previewType: "BEFORE_AFTER",
        tags: ["grain", "kodak", "phim"],
        categories: ["phim-nhua", "chan-dung", "premiere-pro"]
      }
    })
  );
  return ok<AdminLut>(await api.post(`lut/publish/${ready.id}`));
}

// ───────────────────────── Dữ liệu dùng chung ─────────────────────────

let XANH: PublicLut; // xanh-dien-anh
let MUA_THU: PublicLut; // mua-thu-ha-noi
let KODAK: PublicLut; // kodak-400 (★)
let NOIR: PublicLut; // noir
let DRAFT_ID: number; // thu-nghiem-nhap
let HIDDEN_ID: number; // hoang-hon-cu

test.beforeAll(async ({ playwright }) => {
  const api = await adminApi(playwright);
  try {
    XANH = await publicLut(api, "xanh-dien-anh");
    MUA_THU = await publicLut(api, "mua-thu-ha-noi");
    KODAK = await publicLut(api, "kodak-400");
    NOIR = await publicLut(api, "noir");
    DRAFT_ID = await idBySlug(api, "thu-nghiem-nhap");
    HIDDEN_ID = await idBySlug(api, "hoang-hon-cu");
  } finally {
    await api.dispose();
  }
});

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-09 không token → 401 ở cả 6 endpoint", async ({ request }) => {
    const anon = coll(request, null);
    const responses = [
      await anon.listRes(),
      await anon.getRes(1),
      await anon.saveRes({ name: "X" }),
      await anon.deleteRes(1),
      await anon.addRes(1, NOIR.id),
      await anon.removeRes(1, NOIR.id)
    ];
    expect(responses.map((r) => r.status())).toEqual([401, 401, 401, 401, 401, 401]);
  });

  test("TC-10 danh sách trống, tạo bộ (trim tên, không trả userId / containsLut)", async ({ request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    expect(await k.list()).toEqual([]);
    const created = await ok<Coll>(await k.saveRes({ name: "  Phim cưới mùa thu " }));
    expect(created.id).toBeGreaterThan(0);
    expect(created.name).toBe("Phim cưới mùa thu");
    expect(created.itemCount).toBe(0);
    expect(created.coverUrls).toEqual([]);
    expect(created).not.toHaveProperty("userId");
    expect(created).not.toHaveProperty("containsLut");
    expect(created).not.toHaveProperty("luts");
    expect(created.createdTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(created.updatedTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    const list = await k.list();
    expect(list.map((x) => x.id)).toEqual([created.id]);
    expect(list[0]).not.toHaveProperty("userId");
  });

  test("TC-11 trùng tên: khác hoa thường thì trùng, khác dấu thì không, khách khác được", async ({ request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    await k.create("Phim cưới mùa thu");
    await fail(await k.saveRes({ name: "phim CƯỚI mùa thu" }), 400, MSG.nameExists, "COLLECTION_NAME_EXISTS");
    expect((await k.create("Phim cuoi mua thu")).name).toBe("Phim cuoi mua thu");
    const other = coll(request, await newCustomer(request));
    expect((await other.create("Phim cưới mùa thu")).name).toBe("Phim cưới mùa thu");
  });

  test("TC-12 gói Miễn phí tối đa 3 bộ, tạo kèm LUT bị chặn thì không lưu gì", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    for (const n of ["Bộ 1", "Bộ 2", "Bộ 3"]) await k.create(n);
    await fail(await k.saveRes({ name: "Bộ 4", lutId: XANH.id }), 403, MSG.limit, "COLLECTION_LIMIT");
    const list = await k.list(XANH.id);
    expect(list).toHaveLength(3);
    expect(list.every((x) => x.containsLut === false)).toBe(true);
  });

  test("TC-13 khách Pro tạo không giới hạn", async ({ request }) => {
    const k = coll(request, await proCustomer(request));
    for (let i = 1; i <= 5; i++) expect((await k.create(`Pro ${i}`)).name).toBe(`Pro ${i}`);
    expect(await k.list()).toHaveLength(5);
  });

  test("TC-14 tạo kèm LUT; LUT nháp → 404 và không tạo bộ", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const am = await ok<Coll>(await k.saveRes({ name: "Ấm", lutId: XANH.id }));
    expect(am.itemCount).toBe(1);
    expect(am.coverUrls).toEqual([XANH.coverUrl]);
    expect(am.containsLut).toBe(true);
    await notFoundLut(await k.saveRes({ name: "Lạnh", lutId: DRAFT_ID }));
    expect((await k.list()).map((x) => x.name)).toEqual(["Ấm"]);
  });

  test("TC-15 thêm LUT, thêm lặp không tăng, bộ vừa sửa lên đầu, ảnh ghép mới nhất trước", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("A");
    await k.create("B");
    await tick();
    const r1 = await k.add(a.id, MUA_THU.id);
    expect([r1.itemCount, r1.containsLut]).toEqual([1, true]);
    await tick();
    const r2 = await k.add(a.id, KODAK.id);
    expect([r2.itemCount, r2.containsLut]).toEqual([2, true]);
    const r3 = await k.add(a.id, KODAK.id);
    expect([r3.itemCount, r3.containsLut]).toEqual([2, true]);
    expect(r3).not.toHaveProperty("userId");
    const list = await k.list();
    expect(list[0].id).toBe(a.id);
    expect(list[0].coverUrls).toEqual([KODAK.coverUrl, MUA_THU.coverUrl]);
    expect(list[0]).not.toHaveProperty("containsLut");
  });

  test("TC-16 lỗi khi thêm: bộ của người khác, LUT nháp / ẩn / không có, bộ không có", async ({ request }) => {
    const k1 = coll(request, await newCustomer(request));
    const a = await k1.create("A");
    const c2 = await coll(request, await newCustomer(request)).create("C");
    await notFoundColl(await k1.addRes(c2.id, NOIR.id));
    await notFoundLut(await k1.addRes(a.id, DRAFT_ID));
    await notFoundLut(await k1.addRes(a.id, HIDDEN_ID));
    await notFoundLut(await k1.addRes(a.id, 999999));
    await notFoundColl(await k1.addRes(999999, NOIR.id));
    expect((await k1.get(a.id)).itemCount).toBe(0);
  });

  test("TC-17 LUT bị ẩn thì biến khỏi bộ, xuất bản lại thì quay lại, xoá hẳn thì không lỗi", async ({ request, api }) => {
    const h = await createPublished(api, H_TITLE);
    let deleted = false;
    try {
      const k = coll(request, await newCustomer(request));
      const a = await k.create("A");
      await k.add(a.id, NOIR.id);
      await tick();
      await k.add(a.id, h.id);
      const hCover = (await publicLut(request, h.slug)).coverUrl;
      expect((await k.get(a.id)).luts!.map((l) => l.id)).toEqual([h.id, NOIR.id]);

      await ok(await api.post(`lut/hide/${h.id}`));
      let g = await k.get(a.id);
      expect(g.luts!.map((l) => l.id)).toEqual([NOIR.id]);
      expect(g.itemCount).toBe(1);
      expect(g.coverUrls).not.toContain(hCover);

      await ok(await api.post(`lut/publish/${h.id}`));
      g = await k.get(a.id);
      expect(g.luts!.map((l) => l.id)).toEqual([h.id, NOIR.id]);
      expect(g.itemCount).toBe(2);

      await ok(await api.post(`lut/hide/${h.id}`));
      await ok(await api.post(`lut/delete/${h.id}`));
      deleted = true;
      g = await k.get(a.id);
      expect(g.luts!.map((l) => l.id)).toEqual([NOIR.id]);
      expect(g.itemCount).toBe(1);
    } finally {
      if (!deleted) {
        await api.post(`lut/hide/${h.id}`);
        await api.post(`lut/delete/${h.id}`);
      }
    }
  });

  test("TC-18 containsLut chỉ có khi truyền lutId", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("A", NOIR.id);
    const b = await k.create("B");
    const byNoir = await k.list(NOIR.id);
    expect(byNoir.find((x) => x.id === a.id)!.containsLut).toBe(true);
    expect(byNoir.find((x) => x.id === b.id)!.containsLut).toBe(false);
    const byMissing = await k.list(999999);
    expect(byMissing.map((x) => x.containsLut)).toEqual([false, false]);
    for (const x of await k.list()) expect(x).not.toHaveProperty("containsLut");
  });

  test("TC-19 xem một bộ: LUT mới lưu trước, shape công khai; bộ người khác / không có / thiếu id → 404", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("A", NOIR.id);
    await tick();
    await k.add(a.id, XANH.id);
    const g = await k.get(a.id);
    expect(g.id).toBe(a.id);
    expect(g.name).toBe("A");
    expect(g.itemCount).toBe(2);
    expect(g.coverUrls).toEqual([XANH.coverUrl, NOIR.coverUrl]);
    expect(g).not.toHaveProperty("containsLut");
    expect(g).not.toHaveProperty("userId");
    expect(g.luts!.map((l) => l.slug)).toEqual(["xanh-dien-anh", "noir"]);
    for (const l of g.luts!) {
      expect(l.creatorName).toBeTruthy();
      expect(l.coverUrl).toBeTruthy();
      expect(Array.isArray(l.categories)).toBe(true);
      expect(l).not.toHaveProperty("fileKey");
      expect(l).not.toHaveProperty("status");
    }
    const other = coll(request, await newCustomer(request));
    await notFoundColl(await other.getRes(a.id));
    await notFoundColl(await k.getRes(999999));
    await notFoundColl(await k.getRes());
  });

  test("TC-20 đổi tên: được đổi sang chính tên mình, trùng bộ khác → 400, bộ người khác / không có → 404", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("Ấm");
    await k.create("Lạnh");
    const r1 = await ok<Coll>(await k.saveRes({ id: a.id, name: "Ấm áp" }));
    expect([r1.id, r1.name]).toEqual([a.id, "Ấm áp"]);
    expect(r1).not.toHaveProperty("containsLut");
    expect((await ok<Coll>(await k.saveRes({ id: a.id, name: "ấm ÁP" }))).id).toBe(a.id);
    await fail(await k.saveRes({ id: a.id, name: "Lạnh" }), 400, MSG.nameExists, "COLLECTION_NAME_EXISTS");
    const other = coll(request, await newCustomer(request));
    await notFoundColl(await other.saveRes({ id: a.id, name: "X" }));
    await notFoundColl(await k.saveRes({ id: 999999, name: "X" }));
    expect(await k.list()).toHaveLength(2);
  });

  test("TC-21 bỏ LUT: bỏ lặp vẫn 200, bộ người khác → 404", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("A", NOIR.id);
    const r1 = await k.remove(a.id, NOIR.id);
    expect([r1.id, r1.itemCount, r1.containsLut]).toEqual([a.id, 0, false]);
    const r2 = await k.remove(a.id, NOIR.id);
    expect([r2.itemCount, r2.containsLut]).toEqual([0, false]);
    const other = coll(request, await newCustomer(request));
    await notFoundColl(await other.removeRes(a.id, NOIR.id));
  });

  test("TC-22 xoá bộ; xoá xong tạo lại được tên cũ; lại đủ 3 thì chặn", async ({ request }) => {
    const k = coll(request, await newCustomer(request));
    const a = await k.create("Bộ A", NOIR.id);
    await k.create("Bộ B");
    await k.create("Bộ C");
    const other = coll(request, await newCustomer(request));
    await notFoundColl(await other.deleteRes(a.id));
    expect(await ok<number>(await k.deleteRes(a.id))).toBe(a.id);
    await notFoundColl(await k.getRes(a.id));
    const again = await k.create("Bộ A");
    expect(again.itemCount).toBe(0);
    await fail(await k.saveRes({ name: "Bộ mới" }), 403, MSG.limit, "COLLECTION_LIMIT");
  });
});

// ───────────────────────── Giao diện ─────────────────────────

const toasts = (page: Page) => page.locator("[data-sonner-toast]");
const toast = (page: Page, text: string) => toasts(page).filter({ hasText: text });
const saveDialog = (page: Page) => page.getByRole("dialog", { name: "Lưu vào bộ sưu tập" });
const savedList = (scope: Locator) => scope.locator('ul[aria-label="Bộ sưu tập của bạn"]');
const rowOf = (scope: Locator, name: string) =>
  savedList(scope).locator("li").filter({ has: scope.page().getByRole("checkbox", { name, exact: true }) });
const collGrid = (page: Page) => page.locator('ul[aria-label="Bộ sưu tập của tôi"]');
const collCard = (page: Page, name: string) =>
  collGrid(page).locator("> li").filter({ has: page.getByRole("heading", { name, exact: true }) });
const main = (page: Page) => page.locator("#shop-main");

async function openAs(page: Page, path: string, c?: Customer, ready?: string) {
  await openShop(page, path, { ...(c ? { tokens: c } : {}), ...(ready ? { ready } : {}) });
}

/** Mở hộp thoại lưu từ nút + trên thẻ ở lưới /luts. */
async function openSaveFromCard(page: Page, title: string) {
  const card = cardByTitle(page, title);
  await card.hover();
  await card.getByRole("button", { name: `Thêm ${title} vào bộ sưu tập` }).click();
}

async function fillRegister(dialog: Locator, name = "Khách Lưu Bộ") {
  await dialog.getByLabel("Họ tên").fill(name);
  await dialog.getByLabel("Email").fill(newEmail());
  await dialog.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
  await dialog.getByRole("button", { name: "Tạo tài khoản" }).click();
}

async function fillLogin(dialog: Locator, c: Customer) {
  await dialog.getByLabel("Email").fill(c.email);
  await dialog.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

const lutsQ = (title: string) => `/luts?q=${encodeURIComponent(title)}`;

test.describe("giao diện", () => {
  test("TC-23 chưa đăng nhập: lưu từ thẻ → đăng ký → mở tiếp hộp thoại lưu, không tải", async ({ page }) => {
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await openAs(page, lutsQ(XANH.title));
    await openSaveFromCard(page, XANH.title);
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để lưu bộ sưu tập" });
    await expect(reg).toBeVisible();
    await expect(reg).toContainText("Miễn phí, lưu được 3 bộ sưu tập. Nâng cấp Pro để lưu không giới hạn.");
    await expect(reg.getByText(XANH.title, { exact: true })).toBeVisible();
    await docShot(page, "01-dang-ky-de-luu");
    await fillRegister(reg);
    await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    const d = saveDialog(page);
    await expect(d).toBeVisible();
    await expect(d).toContainText("Đặt tên cho bộ sưu tập đầu tiên của bạn.");
    await expect(d.getByLabel("Tên bộ sưu tập mới")).toBeVisible();
    await page.waitForTimeout(500);
    expect(downloaded).toBe(false);
  });

  test("TC-24 tạo bộ đầu tiên trong hộp thoại", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openAs(page, lutsQ(XANH.title), c);
    await openSaveFromCard(page, XANH.title);
    const d = saveDialog(page);
    await expect(d.getByText(XANH.title, { exact: true })).toBeVisible();
    await docShot(page, "02-hop-thoai-trong");
    const input = d.getByLabel("Tên bộ sưu tập mới");
    await expect(input).toHaveAttribute("placeholder", "Ví dụ: Phim cưới mùa thu");
    await input.fill("Phim cưới mùa thu");
    await d.getByRole("button", { name: "Tạo và lưu" }).click();
    await expect(toast(page, "Đã tạo “Phim cưới mùa thu” và lưu LUT")).toBeVisible();
    await expect(d.getByRole("checkbox", { name: "Phim cưới mùa thu", exact: true })).toBeChecked();
    await expect(rowOf(d, "Phim cưới mùa thu")).toContainText("1 LUT");
    await expect(input).toHaveValue("");
    await docShot(page, "03-da-tao-va-luu");
    await d.getByRole("button", { name: "Xong" }).click();
    await expect(d).toBeHidden();
  });

  test("TC-25 tích / bỏ tích, mở lại thấy đúng", async ({ page, request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    await k.create("Ấm");
    await k.create("Lạnh");
    await openAs(page, lutsQ(NOIR.title), c);
    await openSaveFromCard(page, NOIR.title);
    const d = saveDialog(page);
    const am = d.getByRole("checkbox", { name: "Ấm", exact: true });
    const lanh = d.getByRole("checkbox", { name: "Lạnh", exact: true });
    await expect(am).not.toBeChecked();
    await expect(rowOf(d, "Ấm")).toContainText("Trống");

    await am.click();
    await expect(toast(page, "Đã lưu vào “Ấm”")).toBeVisible();
    await expect(am).toBeChecked();
    await expect(rowOf(d, "Ấm")).toContainText("1 LUT");
    await am.click();
    await expect(toast(page, "Đã bỏ khỏi “Ấm”")).toBeVisible();
    await expect(am).not.toBeChecked();
    await lanh.click();
    await expect(toast(page, "Đã lưu vào “Lạnh”")).toBeVisible();
    await expect(lanh).toBeChecked();
    await docShot(page, "04-tich-bo-suu-tap");
    await d.getByRole("button", { name: "Xong" }).click();
    await expect(d).toBeHidden();

    await openSaveFromCard(page, NOIR.title);
    await expect(saveDialog(page).getByRole("checkbox", { name: "Lạnh", exact: true })).toBeChecked();
    await expect(saveDialog(page).getByRole("checkbox", { name: "Ấm", exact: true })).not.toBeChecked();
  });

  test("TC-26 validate tên trong hộp thoại; trùng tên hiện dưới ô, không toast", async ({ page, request }) => {
    const c = await newCustomer(request);
    await coll(request, c).create("Ấm");
    await openAs(page, lutsQ(NOIR.title), c);
    await openSaveFromCard(page, NOIR.title);
    const d = saveDialog(page);
    await expect(d.getByRole("checkbox", { name: "Ấm", exact: true })).toBeVisible();
    const creates: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/collection/update")) creates.push(r.method());
    });
    const input = d.getByLabel("Tên bộ sưu tập mới");
    const submit = d.getByRole("button", { name: "Tạo và lưu" });

    await submit.click();
    await expect(d.getByText("Nhập tên bộ sưu tập", { exact: true })).toBeVisible();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await input.fill("a".repeat(101));
    await submit.click();
    await expect(d.getByText("Tên tối đa 100 ký tự", { exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    expect(creates, "lỗi phía client mà vẫn gọi API").toEqual([]);

    await input.fill("ấm");
    await input.press("Enter");
    await expect(d.getByText(MSG.nameExists, { exact: true })).toBeVisible();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    expect(creates.length).toBe(1);
    await expect(toast(page, MSG.nameExists)).toHaveCount(0);
    await docShot(page, "05-trung-ten");
  });

  test("TC-27 hết lượt tạo trong hộp thoại (gói Miễn phí đủ 3 bộ)", async ({ page, request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    for (const n of ["Bộ 1", "Bộ 2", "Bộ 3"]) await k.create(n);
    await openAs(page, lutsQ(NOIR.title), c);
    await openSaveFromCard(page, NOIR.title);
    const d = saveDialog(page);
    await expect(d.getByRole("checkbox", { name: "Bộ 1", exact: true })).toBeVisible();
    await expect(d.getByLabel("Tên bộ sưu tập mới")).toHaveCount(0);
    await expect(d.getByText("Gói Miễn phí lưu được tối đa 3 bộ sưu tập.", { exact: true })).toBeVisible();
    await docShot(page, "06-het-luot-hop-thoai");
    await d.getByRole("link", { name: "Nâng cấp Pro" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(d).toBeHidden();
  });

  test("TC-28 trang chi tiết: \"Lưu vào bộ sưu tập\" đổi thành \"Đã lưu\"", async ({ page, request }) => {
    const c = await newCustomer(request);
    await coll(request, c).create("Ấm");
    await openAs(page, `/luts/${NOIR.slug}`, c, "h1");
    const save = page.getByRole("button", { name: "Lưu vào bộ sưu tập", exact: true });
    await expect(save).toBeVisible();
    await save.click();
    const d = saveDialog(page);
    await d.getByRole("checkbox", { name: "Ấm", exact: true }).click();
    await expect(toast(page, "Đã lưu vào “Ấm”")).toBeVisible();
    await d.getByRole("button", { name: "Xong" }).click();
    await expect(page.getByRole("button", { name: "Đã lưu", exact: true })).toBeVisible();
    await expect(save).toHaveCount(0);
    await docShot(page, "07-chi-tiet-da-luu");
  });

  test("TC-29 trang /bo-suu-tap có dữ liệu; vào bằng menu trái và menu tài khoản", async ({ page, request }) => {
    const c = await newCustomer(request, "Khách Xem Bộ");
    const k = coll(request, c);
    const am = await k.create("Ấm", NOIR.id);
    await k.add(am.id, XANH.id);
    await k.create("Lạnh");
    await openAs(page, "/luts", c);

    await page.getByRole("complementary", { name: "Menu chính" }).getByRole("link", { name: "Bộ sưu tập", exact: true }).click();
    await expect(page).toHaveURL(/\/bo-suu-tap$/);
    await expect(page.getByRole("heading", { level: 1, name: "Bộ sưu tập của tôi" })).toBeVisible();
    await expect(page).toHaveTitle("Bộ sưu tập của tôi | DownBeat");
    await expect(main(page)).toContainText("2 bộ sưu tập · Gói Miễn phí: tối đa 3 bộ");
    await expect(collCard(page, "Ấm")).toContainText("2 LUT");
    await expect(collCard(page, "Ấm").locator("img")).toHaveCount(2);
    await expect(collCard(page, "Lạnh")).toContainText("Chưa có LUT");
    await expect(collGrid(page).getByRole("link", { name: "Mở bộ sưu tập Ấm" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await docShot(page, "08-danh-sach-bo-suu-tap");

    await page.goto("/luts");
    await page.getByRole("button", { name: "Tài khoản Khách Xem Bộ" }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Bộ sưu tập của tôi" }).click();
    await expect(page).toHaveURL(/\/bo-suu-tap$/);
    await expect(collCard(page, "Ấm")).toBeVisible();
  });

  test("TC-30 tạo, đổi tên, xoá ở trang danh sách", async ({ page, request }) => {
    const c = await newCustomer(request);
    await openAs(page, "/bo-suu-tap", c);
    await expect(main(page).getByText("Chưa có bộ sưu tập nào", { exact: true })).toBeVisible();
    await expect(main(page)).toContainText("Lưu các LUT cùng gu vào một bộ để dùng lại cho cả dự án.");
    await expect(main(page).getByRole("link", { name: "Khám phá kho LUT" })).toBeVisible();
    await docShot(page, "09-danh-sach-trong");

    await main(page).getByRole("button", { name: "Tạo bộ sưu tập" }).first().click();
    const create = page.getByRole("dialog", { name: "Tạo bộ sưu tập" });
    await create.getByRole("button", { name: "Tạo", exact: true }).click();
    await expect(create.getByText("Nhập tên bộ sưu tập", { exact: true })).toBeVisible();
    await create.getByLabel("Tên bộ sưu tập").fill("Du lịch biển");
    await docShot(page, "10-tao-bo-suu-tap");
    await create.getByRole("button", { name: "Tạo", exact: true }).click();
    await expect(toast(page, "Đã tạo bộ sưu tập “Du lịch biển”")).toBeVisible();
    await expect(create).toBeHidden();
    await expect(collCard(page, "Du lịch biển")).toBeVisible();
    await expect(page).toHaveURL(/\/bo-suu-tap$/);

    await collCard(page, "Du lịch biển").hover();
    await page.getByRole("button", { name: "Tuỳ chọn cho Du lịch biển" }).click();
    await page.getByRole("menuitem", { name: "Đổi tên" }).click();
    const rename = page.getByRole("dialog", { name: "Đổi tên bộ sưu tập" });
    const input = rename.getByLabel("Tên bộ sưu tập");
    await expect(input).toHaveValue("Du lịch biển");
    await input.fill("Biển Nha Trang");
    await rename.getByRole("button", { name: "Lưu", exact: true }).click();
    await expect(toast(page, "Đã đổi tên bộ sưu tập")).toBeVisible();
    await expect(collCard(page, "Biển Nha Trang")).toBeVisible();
    await expect(collCard(page, "Du lịch biển")).toHaveCount(0);

    await collCard(page, "Biển Nha Trang").hover();
    await page.getByRole("button", { name: "Tuỳ chọn cho Biển Nha Trang" }).click();
    await page.getByRole("menuitem", { name: "Xoá" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Xoá bộ sưu tập “Biển Nha Trang”?" });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Không hoàn tác được.");
    await docShot(page, "11-xac-nhan-xoa");
    await confirm.getByRole("button", { name: "Xoá bộ sưu tập" }).click();
    await expect(toast(page, "Đã xoá bộ sưu tập “Biển Nha Trang”")).toBeVisible();
    await expect(main(page).getByText("Chưa có bộ sưu tập nào", { exact: true })).toBeVisible();
  });

  test("TC-31 băng hết lượt ở trang danh sách, xoá bớt thì mở lại", async ({ page, request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    const one = await k.create("Bộ 1", NOIR.id);
    await k.create("Bộ 2");
    await k.create("Bộ 3");
    await openAs(page, "/bo-suu-tap", c);
    const banner = main(page).getByText("Bạn đã dùng hết 3 bộ sưu tập của gói Miễn phí.", { exact: true });
    const createBtn = main(page).getByRole("button", { name: "Tạo bộ sưu tập" });
    await expect(banner).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Nâng cấp Pro" })).toHaveAttribute("href", /\/pricing$/);
    await expect(createBtn).toBeDisabled();
    await docShot(page, "12-het-luot-trang");

    await collCard(page, one.name).hover();
    await page.getByRole("button", { name: `Tuỳ chọn cho ${one.name}` }).click();
    await page.getByRole("menuitem", { name: "Xoá" }).click();
    const confirm = page.getByRole("alertdialog", { name: `Xoá bộ sưu tập “${one.name}”?` });
    await expect(confirm).toContainText("1 LUT trong bộ sẽ được bỏ lưu, LUT vẫn còn trong kho. Không hoàn tác được.");
    await confirm.getByRole("button", { name: "Xoá bộ sưu tập" }).click();
    await expect(toast(page, `Đã xoá bộ sưu tập “${one.name}”`)).toBeVisible();
    await expect(banner).toBeHidden();
    await expect(createBtn).toBeEnabled();
  });

  test("TC-32 khách Pro không thấy giới hạn", async ({ page, request }) => {
    const c = await proCustomer(request);
    const k = coll(request, c);
    for (const n of ["Bộ 1", "Bộ 2", "Bộ 3"]) await k.create(n);
    await openAs(page, "/bo-suu-tap", c);
    await expect(collCard(page, "Bộ 1")).toBeVisible();
    await expect(main(page)).toContainText("3 bộ sưu tập");
    await expect(main(page)).not.toContainText("tối đa");
    await expect(main(page).getByText("Bạn đã dùng hết 3 bộ sưu tập của gói Miễn phí.")).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Tạo bộ sưu tập" })).toBeEnabled();

    await openAs(page, `/luts/${NOIR.slug}`, c, "h1");
    await page.getByRole("button", { name: "Lưu vào bộ sưu tập", exact: true }).click();
    await expect(saveDialog(page).getByLabel("Tên bộ sưu tập mới")).toBeVisible();
  });

  test("TC-33 trang một bộ: bỏ LUT có hoàn tác", async ({ page, request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    const am = await k.create("Ấm", NOIR.id);
    await k.add(am.id, XANH.id);
    await openAs(page, "/bo-suu-tap", c);
    await collGrid(page).getByRole("link", { name: "Mở bộ sưu tập Ấm" }).click();
    await expect(page).toHaveURL(new RegExp(`/bo-suu-tap/${am.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Ấm" })).toBeVisible();
    await expect(main(page)).toContainText("2 LUT");
    await expect(page.getByRole("navigation", { name: "Đường dẫn" }).getByRole("link", { name: "Bộ sưu tập của tôi" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Thêm LUT từ kho" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await docShot(page, "13-trang-mot-bo");

    const noirCard = page.locator("li").filter({ has: page.getByRole("heading", { name: NOIR.title, exact: true }) });
    const removeNoir = page.getByRole("button", { name: `Bỏ ${NOIR.title} khỏi bộ sưu tập` });
    await noirCard.hover();
    await removeNoir.click();
    await expect(noirCard).toHaveCount(0);
    const t = toast(page, `Đã bỏ “${NOIR.title}” khỏi bộ sưu tập`);
    await expect(t).toBeVisible();
    await docShot(page, "14-bo-lut-hoan-tac");
    await t.getByRole("button", { name: "Hoàn tác" }).click();
    await expect(noirCard).toHaveCount(1);

    await noirCard.hover();
    await removeNoir.click();
    await expect(noirCard).toHaveCount(0);
    await expect(t).toBeVisible();
    await expect(t).toBeHidden({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole("heading", { name: XANH.title, exact: true })).toBeVisible();
    await expect(noirCard).toHaveCount(0);
    await expect(main(page)).toContainText("1 LUT");
  });

  test("TC-34 đổi tên / xoá ở trang một bộ", async ({ page, request }) => {
    const c = await newCustomer(request);
    const k = coll(request, c);
    const am = await k.create("Ấm", NOIR.id);
    await k.add(am.id, XANH.id);
    await openAs(page, `/bo-suu-tap/${am.id}`, c, "h1");
    await expect(page).toHaveTitle("Ấm – Bộ sưu tập | DownBeat");

    await main(page).getByRole("button", { name: "Đổi tên", exact: true }).click();
    const rename = page.getByRole("dialog", { name: "Đổi tên bộ sưu tập" });
    await rename.getByLabel("Tên bộ sưu tập").fill("Ấm áp");
    await rename.getByRole("button", { name: "Lưu", exact: true }).click();
    await expect(toast(page, "Đã đổi tên bộ sưu tập")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Ấm áp" })).toBeVisible();
    await expect(page).toHaveTitle("Ấm áp – Bộ sưu tập | DownBeat");

    await main(page).getByRole("button", { name: "Xoá", exact: true }).click();
    const confirm = page.getByRole("alertdialog", { name: "Xoá bộ sưu tập “Ấm áp”?" });
    await expect(confirm).toContainText("2 LUT trong bộ sẽ được bỏ lưu, LUT vẫn còn trong kho. Không hoàn tác được.");
    await confirm.getByRole("button", { name: "Xoá bộ sưu tập" }).click();
    await expect(page).toHaveURL(/\/bo-suu-tap$/);
    await expect(toast(page, "Đã xoá bộ sưu tập “Ấm áp”")).toBeVisible();
    await expect(main(page).getByText("Chưa có bộ sưu tập nào", { exact: true })).toBeVisible();
  });

  test("TC-35 bộ trống, bộ không có / của người khác / id sai → 404", async ({ page, request }) => {
    const c = await newCustomer(request);
    const lanh = await coll(request, c).create("Lạnh");
    const x = await coll(request, await newCustomer(request)).create("X");
    await openAs(page, `/bo-suu-tap/${lanh.id}`, c, "h1");
    await expect(main(page).getByText("Bộ sưu tập này chưa có LUT", { exact: true })).toBeVisible();
    await expect(main(page)).toContainText("Bấm nút + trên thẻ LUT trong kho để lưu vào đây.");
    await expect(main(page).getByRole("link", { name: "Khám phá kho LUT" })).toBeVisible();
    await docShot(page, "15-bo-trong");

    for (const id of ["999999", String(x.id), "abc"]) {
      await page.goto(`/bo-suu-tap/${id}`);
      await expect(main(page).getByText("Không tìm thấy bộ sưu tập", { exact: true })).toBeVisible();
      await expect(main(page)).toContainText("Bộ sưu tập này không tồn tại hoặc đã bị xoá.");
    }
    await docShot(page, "16-khong-tim-thay");
  });

  test("TC-36 chưa đăng nhập mở /bo-suu-tap → đăng nhập → thấy bộ, không tải lại trang", async ({ page, request }) => {
    const c = await newCustomer(request);
    await coll(request, c).create("Ấm");
    await openAs(page, "/bo-suu-tap");
    await expect(main(page).getByText("Đăng nhập để xem bộ sưu tập", { exact: true })).toBeVisible();
    await expect(main(page)).toContainText("Lưu các LUT cùng gu thành từng bộ để dùng cho cả dự án.");
    await expect(main(page).getByRole("button", { name: "Tạo tài khoản" })).toBeVisible();
    await docShot(page, "17-moi-dang-nhap");
    await page.evaluate(() => ((window as unknown as { __e2eNoReload: boolean }).__e2eNoReload = true));

    await main(page).getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await fillLogin(page.getByRole("dialog", { name: "Đăng nhập" }), c);
    await expect(collCard(page, "Ấm")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __e2eNoReload?: boolean }).__e2eNoReload)).toBe(true);
  });

  test("TC-37 đăng nhập từ nút lưu (chuyển đăng ký → đăng nhập) giữ đích là hộp thoại lưu", async ({ page, request }) => {
    const c = await newCustomer(request);
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await openAs(page, `/luts/${NOIR.slug}`, undefined, "h1");
    await page.getByRole("button", { name: "Lưu vào bộ sưu tập", exact: true }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản để lưu bộ sưu tập" });
    await expect(reg).toBeVisible();
    await reg.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    const login = page.getByRole("dialog", { name: "Đăng nhập" });
    await expect(login).toContainText("Đăng nhập để lưu LUT vào bộ sưu tập.");
    await fillLogin(login, c);
    const d = saveDialog(page);
    await expect(d).toBeVisible();
    await expect(d.getByText(NOIR.title, { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(downloaded).toBe(false);
  });

  test("TC-38 hồi quy: \"Tải miễn phí\" → đăng ký vẫn tải tiếp", async ({ page }) => {
    await openAs(page, `/luts/${NOIR.slug}`, undefined, "h1");
    await page.getByRole("button", { name: "Tải miễn phí" }).click();
    const reg = page.getByRole("dialog", { name: "Tạo tài khoản miễn phí để tải" });
    await expect(reg).toBeVisible();
    const dl = page.waitForEvent("download");
    await fillRegister(reg, "Khách Tải Hồi Quy");
    await skipPreferenceStep(page); // bước 2 sau đăng ký (plan ho-so-nguoi-dung §6.2)
    expect((await dl).suggestedFilename()).toBe("Noir-LUT-DownBeat.zip");
    await expect(page.getByRole("dialog", { name: "Đã tải xong" })).toBeVisible();
  });

  test("TC-39 điện thoại: không tràn ngang, nút luôn hiện, \"Xong\" thấy được sau khi cuộn", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const c = await newCustomer(request);
    const k = coll(request, c);
    const am = await k.create("Ấm", NOIR.id);
    await k.add(am.id, XANH.id);
    for (const n of ["Bộ 2", "Bộ 3"]) await k.create(n);

    await openAs(page, "/bo-suu-tap", c);
    await expect(collCard(page, "Ấm")).toBeVisible();
    expect(await findHorizontalOverflow(page)).toEqual([]);
    await expect(page.getByRole("button", { name: "Tuỳ chọn cho Ấm" })).toBeVisible();
    await docShot(page, "18-dien-thoai-danh-sach");

    await page.goto(`/bo-suu-tap/${am.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Ấm" })).toBeVisible();
    await expect(page.getByRole("button", { name: `Bỏ ${NOIR.title} khỏi bộ sưu tập` })).toBeVisible();
    expect(await findHorizontalOverflow(page)).toEqual([]);
    await docShot(page, "19-dien-thoai-mot-bo");

    await openAs(page, `/luts/${NOIR.slug}`, c, "h1");
    await page.getByRole("button", { name: /^(Lưu vào bộ sưu tập|Đã lưu)$/ }).click();
    const d = saveDialog(page);
    await expect(d.getByRole("checkbox", { name: "Ấm", exact: true })).toBeVisible();
    expect(await findHorizontalOverflow(page)).toEqual([]);
    await docShot(page, "20-dien-thoai-hop-thoai");
    const done = d.getByRole("button", { name: "Xong" });
    await done.scrollIntoViewIfNeeded();
    await expect(done).toBeInViewport();
  });
});
