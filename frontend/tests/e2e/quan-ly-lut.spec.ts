import type { APIRequestContext, APIResponse, Locator, Page } from "@playwright/test";
import { ACCOUNTS, API_URL, accountTokens, docShot, expect, signInAs, test } from "./support/fixtures";
import { newEmail } from "./support/shop";

/**
 * Nghiệm thu plan/quan-ly-lut.md (TC-09 → TC-32; TC-01 → TC-08 là JUnit của backend).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/quan-ly-lut.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/quan-ly-lut.spec.ts --headed --workers=1
 *
 * Mỗi test tự tạo LUT nó cần qua API (tiêu đề "E2E LUT …"), nên chạy lẻ được bằng -g "TC-xx".
 * afterAll ẩn rồi xoá mọi LUT có tiêu đề bắt đầu "E2E LUT " (kể cả rác của lần chạy trước), để
 * spec dac-trung-mau / kho-lut / shop-flows không bị lệch số liệu.
 */
test.describe.configure({ mode: "default" });

const PREFIX = "E2E LUT ";
const uid = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const ITEM_KEYS = [
  "id", "slug", "title", "creatorName", "style", "isPremium", "status", "downloadCount", "publishedTime", "updatedTime", "coverUrl"
];
const SAMPLE_CREATORS = ["Analog Lab", "DownBeat Studio", "Minh Color", "Mono Works", "Studio Kem", "Wander Grade", "Wedding Tone"];
const FORBIDDEN = (action: string) => `Bạn không có quyền thực hiện thao tác này! Path: /lut/, Action: ${action}`;
const MSG = {
  notFound: "Không tìm thấy LUT",
  previewMissing: "LUT chưa có đủ ảnh / video xem trước",
  fileMissing: "LUT chưa có file .cube đã đo đặc trưng màu",
  featureMissing: "LUT cần ít nhất 3 thẻ và 1 danh mục",
  size25: "File .cube không hợp lệ: kích thước 25 không được hỗ trợ (chỉ nhận 17, 33, 65)"
};

type Status = "DRAFT" | "PUBLISHED" | "HIDDEN";
interface LutDetail {
  id: number;
  slug: string;
  title: string;
  description?: string;
  creatorId: number;
  creatorName?: string;
  style: string;
  isPremium: number;
  status: Status;
  previewType: "BEFORE_AFTER" | "VIDEO";
  coverUrl?: string;
  beforeUrl?: string;
  afterUrl?: string;
  previewVideoUrl?: string;
  fileSizeKb?: number;
  lutSize?: number;
  downloadCount: number;
  publishedTime?: string;
  createdTime?: string;
  updatedTime?: string;
  tags: string[];
  categories: string[];
  colorFeature?: { lutId: number; brightness: number; contrast: number; saturation: number; warmth: number; isMono: number };
  [k: string]: unknown;
}
type LutItem = Pick<LutDetail, "id" | "slug" | "title" | "style" | "status" | "isPremium" | "downloadCount"> & Record<string, unknown>;
interface Paged<T> {
  total: number;
  page: number;
  items: T[];
}
interface Creator {
  id: number;
  name: string;
  slug: string;
  status: number;
}

// ───────────────────────── File mẫu ─────────────────────────

/** .cube identity, N = 17 (r chạy nhanh nhất). */
function identityCube(n = 17) {
  const lines = ['TITLE "E2E identity"', `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) lines.push(`${(r / (n - 1)).toFixed(6)} ${(g / (n - 1)).toFixed(6)} ${(b / (n - 1)).toFixed(6)}`);
  return Buffer.from(lines.join("\n") + "\n");
}
const CUBE_OK = identityCube();
const CUBE_NO_SIZE = Buffer.from('TITLE "x"\n0 0 0\n1 1 1\n');
const CUBE_SIZE_25 = Buffer.from('TITLE "x"\nLUT_3D_SIZE 25\n0 0 0\n');
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]), Buffer.alloc(64)]);

type Kind = "CUBE" | "COVER" | "BEFORE" | "AFTER" | "VIDEO" | string;
type FilePart = { name: string; mimeType: string; buffer: Buffer };
const cubeFile = (buffer = CUBE_OK, name = "e2e.cube"): FilePart => ({ name, mimeType: "application/octet-stream", buffer });
const pngFile = (name = "e2e.png", buffer = PNG_1PX): FilePart => ({ name, mimeType: "image/png", buffer });
const mp4File = (name = "v.mp4"): FilePart => ({ name, mimeType: "video/mp4", buffer: MP4 });

// ───────────────────────── Helper API ─────────────────────────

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

const getLut = async (api: APIRequestContext, id: number) => ok<LutDetail>(await api.get("lut/get", { params: { id } }));
const listLuts = async (api: APIRequestContext, params: Record<string, string | number> = {}) =>
  ok<Paged<LutItem>>(await api.get("lut/list", { params }));
const upsert = (api: APIRequestContext, data: Record<string, unknown>) => api.post("lut/update", { data });
const upload = (api: APIRequestContext, id: number | string, kind: Kind, file: FilePart) =>
  api.post("lut/upload", { multipart: { id: String(id), kind, file } });
const publish = (api: APIRequestContext, id: number) => api.post(`lut/publish/${id}`);
const hide = (api: APIRequestContext, id: number) => api.post(`lut/hide/${id}`);
const del = (api: APIRequestContext, id: number) => api.post(`lut/delete/${id}`);

let creatorCache: Creator[] | undefined;
async function creators(api: APIRequestContext) {
  creatorCache ??= await ok<Creator[]>(await api.get("lut/creators"));
  return creatorCache;
}
async function analogLabId(api: APIRequestContext) {
  const c = (await creators(api)).find((x) => x.name === "Analog Lab");
  expect(c, "thiếu tác giả Analog Lab").toBeTruthy();
  return c!.id;
}

async function idBySlug(api: APIRequestContext, slug: string) {
  const r = await listLuts(api, { keyword: slug, limit: 100 });
  const item = r.items.find((i) => i.slug === slug);
  expect(item, `không thấy LUT ${slug}`).toBeTruthy();
  return item!.id;
}

async function createDraft(api: APIRequestContext, title = `${PREFIX}${uid()}`) {
  return ok<LutDetail>(await upsert(api, { title, creatorId: await analogLabId(api), style: "phim-nhua" }));
}

/** Body đầy đủ cho `update` (form luôn gửi đủ khoá). */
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

const READY_INFO = { tags: ["grain", "kodak", "phim"], categories: ["phim-nhua", "chan-dung", "premiere-pro"] };

async function uploadImages(api: APIRequestContext, id: number) {
  for (const kind of ["COVER", "BEFORE", "AFTER"]) await ok(await upload(api, id, kind, pngFile()));
}

/** LUT nháp đủ 5 điều kiện xuất bản (dạng ảnh trước / sau). */
async function createReady(api: APIRequestContext, title?: string) {
  const lut = await createDraft(api, title);
  await uploadImages(api, lut.id);
  await ok(await upload(api, lut.id, "CUBE", cubeFile()));
  return ok<LutDetail>(await upsert(api, fullBody(lut, READY_INFO)));
}

async function createPublished(api: APIRequestContext, title?: string) {
  const lut = await createReady(api, title);
  return ok<LutDetail>(await publish(api, lut.id));
}

test.afterAll(async ({ playwright }) => {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const api = await playwright.request.newContext({
    baseURL: `${API_URL}/`,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` }
  });
  try {
    const res = await api.get("lut/list", { params: { keyword: PREFIX.trim(), limit: 100 } });
    if (!res.ok()) return; // chức năng chưa có
    const items = ((await res.json()).result as Paged<LutItem>).items.filter((i) => i.title.startsWith(PREFIX));
    for (const item of items) {
      if (item.status === "PUBLISHED") await hide(api, item.id);
      await del(api, item.id);
    }
  } finally {
    await api.dispose();
  }
});

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-09 tạo nháp: slug sinh từ tiêu đề, bỏ field server, trùng thêm -2", async ({ api }) => {
    const title = `${PREFIX}${uid()}`;
    const creatorId = await analogLabId(api);
    const body = { title, creatorId, style: "phim-nhua", status: "PUBLISHED", slug: "hack", downloadCount: 99 };
    const lut = await ok<LutDetail>(await upsert(api, body));
    expect(lut).toMatchObject({
      title,
      creatorId,
      creatorName: "Analog Lab",
      style: "phim-nhua",
      status: "DRAFT",
      slug: slugOf(title),
      downloadCount: 0,
      isPremium: 0,
      previewType: "BEFORE_AFTER",
      tags: [],
      categories: []
    });
    expect(lut.id).toBeGreaterThan(0);
    for (const k of ["fileKey", "lutSize", "fileSizeKb", "colorFeature", "publishedTime"]) {
      expect(lut[k], `không được có khoá ${k}`).toBeUndefined();
    }

    const second = await ok<LutDetail>(await upsert(api, body));
    expect(second.id).not.toBe(lut.id);
    expect(second.slug).toBe(`${slugOf(title)}-2`);
    expect(second.status).toBe("DRAFT");
  });

  test("TC-10 sửa thông tin, chuẩn hoá thẻ, bỏ trùng danh mục, slug không đổi", async ({ api }) => {
    const lut = await createDraft(api);
    const updated = await ok<LutDetail>(
      await upsert(api, {
        id: lut.id,
        title: `${lut.title} sửa`,
        description: "Mô tả",
        creatorId: lut.creatorId,
        style: "lanh",
        isPremium: 1,
        previewType: "BEFORE_AFTER",
        tags: [" Grain ", "grain", "Hoàng   Hôn", "phim"],
        categories: ["lanh", "du-lich", "lanh"]
      })
    );
    expect(updated).toMatchObject({
      id: lut.id,
      title: `${lut.title} sửa`,
      description: "Mô tả",
      slug: lut.slug,
      style: "lanh",
      isPremium: 1,
      status: "DRAFT",
      tags: ["grain", "hoàng hôn", "phim"],
      categories: ["lanh", "du-lich"]
    });
    const got = await getLut(api, lut.id);
    expect(got).toMatchObject({
      title: updated.title,
      slug: lut.slug,
      style: "lanh",
      isPremium: 1,
      tags: updated.tags,
      categories: updated.categories
    });
  });

  test("TC-11 tác giả / danh mục không tồn tại, id không tồn tại", async ({ api }) => {
    const creatorId = await analogLabId(api);
    const base = { title: `${PREFIX}${uid()}`, creatorId, style: "phim-nhua" };
    await fail(await upsert(api, { ...base, creatorId: 999999 }), 400, "Tác giả không tồn tại", "BAD_REQUEST");
    await fail(await upsert(api, { ...base, categories: ["khong-co"] }), 400, "Danh mục không tồn tại: khong-co", "BAD_REQUEST");
    expect((await listLuts(api, { keyword: base.title })).total, "lỗi thì không được tạo LUT").toBe(0);
    await fail(await upsert(api, { ...base, id: 999999 }), 404, MSG.notFound, "DATA_NOT_FOUND");
    await fail(await api.get("lut/get", { params: { id: 999999 } }), 404, MSG.notFound, "DATA_NOT_FOUND");
  });

  test("TC-12 upload .cube hợp lệ: đo đặc trưng màu ngay", async ({ api }) => {
    const lut = await createDraft(api);
    const r = await ok<LutDetail>(await upload(api, lut.id, "CUBE", cubeFile()));
    expect(r.lutSize).toBe(17);
    expect(r.fileSizeKb).toBeGreaterThan(0);
    expect(r.fileKey).toBeUndefined();
    const f = r.colorFeature!;
    expect(f, "thiếu colorFeature sau khi upload .cube").toBeTruthy();
    expect(f.lutId).toBe(lut.id);
    expect(Math.abs(f.brightness)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(f.contrast - 1)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(f.saturation - 1)).toBeLessThanOrEqual(0.01);

    const feat = await ok<Paged<{ slug: string; colorFeature?: unknown }>>(
      await api.get("lut/feature/list", { params: { keyword: lut.slug } })
    );
    const item = feat.items.find((i) => i.slug === lut.slug);
    expect(item?.colorFeature, "trang Đặc trưng màu chưa thấy LUT mới").toBeTruthy();
  });

  test("TC-13 upload .cube hỏng / sai đuôi / rỗng: không đổi file cũ", async ({ api }) => {
    const lut = await createDraft(api);
    const first = await ok<LutDetail>(await upload(api, lut.id, "CUBE", cubeFile()));

    await fail(await upload(api, lut.id, "CUBE", cubeFile(CUBE_NO_SIZE)), 400, "File .cube không hợp lệ: thiếu LUT_3D_SIZE", "LUT_FILE_INVALID");
    await fail(await upload(api, lut.id, "CUBE", cubeFile(CUBE_SIZE_25)), 400, MSG.size25, "LUT_FILE_INVALID");
    await fail(await upload(api, lut.id, "CUBE", cubeFile(CUBE_OK, "e2e.txt")), 415, "Chỉ nhận file .cube", "FILE_TYPE_NOT_ALLOWED");
    await fail(await upload(api, lut.id, "CUBE", cubeFile(Buffer.alloc(0))), 400, "File rỗng", "FILE_EMPTY");

    const got = await getLut(api, lut.id);
    expect(got.lutSize).toBe(17);
    expect(got.fileSizeKb).toBe(first.fileSizeKb);
    expect(got.colorFeature).toMatchObject({ brightness: first.colorFeature!.brightness, contrast: first.colorFeature!.contrast });
  });

  test("TC-14 upload ảnh bìa / trước / sau và video", async ({ api, request }) => {
    const lut = await createDraft(api);
    await ok(await upload(api, lut.id, "COVER", pngFile("bia.png")));
    await ok(await upload(api, lut.id, "BEFORE", pngFile("truoc.png")));
    const r = await ok<LutDetail>(await upload(api, lut.id, "AFTER", pngFile("sau.png")));
    expect(r.coverUrl).toContain(`/lut/${lut.id}/cover-`);
    expect(r.beforeUrl).toContain(`/lut/${lut.id}/before-`);
    expect(r.afterUrl).toContain(`/lut/${lut.id}/after-`);
    expect(new Set([r.coverUrl, r.beforeUrl, r.afterUrl]).size).toBe(3);

    const img = await request.get(r.coverUrl!); // không token
    expect(img.status(), r.coverUrl).toBe(200);
    expect(img.headers()["content-type"]).toContain("image/png");

    const v = await ok<LutDetail>(await upload(api, lut.id, "VIDEO", mp4File()));
    expect(v.previewVideoUrl).toContain(`/lut/${lut.id}/video-`);
    expect(v.coverUrl).toBe(r.coverUrl);
  });

  test("TC-15 upload ảnh / video sai: đuôi, nội dung, dung lượng, kind, id", async ({ api }) => {
    const lut = await createDraft(api);
    const big = Buffer.concat([PNG_SIG, Buffer.alloc(Math.round(10.5 * 1024 * 1024))]);
    const IMG_EXT = "Chỉ nhận ảnh .jpg, .jpeg, .png, .webp";
    await fail(await upload(api, lut.id, "COVER", { name: "a.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") }), 415, IMG_EXT, "FILE_TYPE_NOT_ALLOWED");
    await fail(await upload(api, lut.id, "COVER", pngFile("a.png", Buffer.from("<html></html>"))), 415, "Nội dung file không khớp định dạng .png", "FILE_TYPE_NOT_ALLOWED");
    await fail(await upload(api, lut.id, "COVER", pngFile("a.png", big)), 413, "File vượt quá dung lượng cho phép (10MB)", "FILE_TOO_LARGE");
    await fail(await upload(api, lut.id, "VIDEO", { name: "v.mov", mimeType: "video/quicktime", buffer: MP4 }), 415, "Chỉ nhận video .mp4, .webm", "FILE_TYPE_NOT_ALLOWED");
    await fail(await upload(api, lut.id, "LOGO", pngFile()), 400, "Loại file không hợp lệ", "BAD_REQUEST");
    await fail(await upload(api, 999999, "COVER", pngFile()), 404, MSG.notFound, "DATA_NOT_FOUND");

    const got = await getLut(api, lut.id);
    for (const k of ["coverUrl", "previewVideoUrl"]) expect(got[k], `lỗi thì không được ghi ${k}`).toBeUndefined();
  });

  test("TC-16 xuất bản: kiểm lần lượt từng điều kiện", async ({ api }) => {
    const lut = await createDraft(api);
    await fail(await publish(api, lut.id), 400, MSG.previewMissing, "PREVIEW_MISSING");

    await uploadImages(api, lut.id);
    await fail(await publish(api, lut.id), 400, MSG.fileMissing, "LUT_FILE_MISSING");

    await ok(await upload(api, lut.id, "CUBE", cubeFile()));
    await fail(await publish(api, lut.id), 400, MSG.featureMissing, "LUT_FEATURE_MISSING");

    const cur = await getLut(api, lut.id);
    await ok(await upsert(api, fullBody(cur, { tags: ["a", "b", "c"], categories: ["premiere-pro"] })));
    await fail(await publish(api, lut.id), 400, MSG.featureMissing, "LUT_FEATURE_MISSING");

    await ok(await upsert(api, fullBody(cur, { tags: ["a", "b", "c"], categories: ["premiere-pro", "lanh"] })));
    const pub = await ok<LutDetail>(await publish(api, lut.id));
    expect(pub.status).toBe("PUBLISHED");
    expect(pub.publishedTime).toBeTruthy();
  });

  test("TC-17 LUT đã xuất bản hiện ở cửa hàng; xuất bản lại không đổi gì", async ({ api, request }) => {
    const lut = await createPublished(api);
    const pub = await request.get(`${API_URL}/lut/public/get`, { params: { slug: lut.slug } });
    const shop = await ok<LutDetail>(pub);
    expect(shop.title).toBe(lut.title);
    expect(await pub.text()).not.toContain('"fileKey"');

    const newest = await ok<Paged<LutItem>>(await request.get(`${API_URL}/lut/public/list`, { params: { sort: "newest", limit: 1 } }));
    expect(newest.items[0]?.slug).toBe(lut.slug);

    const again = await ok<LutDetail>(await publish(api, lut.id));
    expect(again.status).toBe("PUBLISHED");
    expect(again.publishedTime).toBe(lut.publishedTime);
  });

  test("TC-18 kiểu xem trước video cần có video", async ({ api }) => {
    const ready = await createReady(api);
    await ok(await upsert(api, fullBody(ready, { previewType: "VIDEO" })));
    await fail(await publish(api, ready.id), 400, MSG.previewMissing, "PREVIEW_MISSING");
    await ok(await upload(api, ready.id, "VIDEO", mp4File()));
    const pub = await ok<LutDetail>(await publish(api, ready.id));
    expect(pub).toMatchObject({ status: "PUBLISHED", previewType: "VIDEO" });
  });

  test("TC-19 sửa LUT đang xuất bản phải giữ đủ điều kiện", async ({ api }) => {
    const lut = await createPublished(api);
    await fail(
      await upsert(api, fullBody(lut, { title: `${lut.title} đổi`, tags: ["grain", "kodak"] })),
      400,
      MSG.featureMissing,
      "LUT_FEATURE_MISSING"
    );
    await fail(await upsert(api, fullBody(lut, { previewType: "VIDEO" })), 400, MSG.previewMissing, "PREVIEW_MISSING");
    const got = await getLut(api, lut.id);
    expect(got).toMatchObject({ title: lut.title, tags: lut.tags, previewType: "BEFORE_AFTER", status: "PUBLISHED" });
  });

  test("TC-20 ẩn và xuất bản lại giữ published_time", async ({ api, request }) => {
    const lut = await createPublished(api);
    const t = lut.publishedTime;

    const hidden = await ok<LutDetail>(await hide(api, lut.id));
    expect(hidden.status).toBe("HIDDEN");
    const shop = await request.get(`${API_URL}/lut/public/get`, { params: { slug: lut.slug } });
    expect(shop.status()).toBe(404);
    expect((await ok<LutDetail>(await hide(api, lut.id))).status).toBe("HIDDEN");

    const again = await ok<LutDetail>(await publish(api, lut.id));
    expect(again.status).toBe("PUBLISHED");
    expect(again.publishedTime).toBe(t);

    const draft = await createDraft(api);
    await fail(await hide(api, draft.id), 400, "Chỉ ẩn được LUT đang xuất bản", "BAD_REQUEST");
  });

  test("TC-21 xoá: chỉ nháp / đã ẩn chưa có lượt tải", async ({ api }) => {
    const draft = await createDraft(api);
    const published = await createPublished(api);

    await fail(await del(api, published.id), 400, "LUT đang xuất bản, hãy ẩn trước khi xoá", "BAD_REQUEST");
    const oldId = await idBySlug(api, "hoang-hon-cu"); // HIDDEN, 99999 lượt tải
    await fail(await del(api, oldId), 400, "LUT đã có lượt tải, chỉ ẩn được, không xoá được", "BAD_REQUEST");
    await fail(await del(api, 999999), 404, MSG.notFound, "DATA_NOT_FOUND");

    expect(await ok<number>(await del(api, draft.id))).toBe(draft.id);
    await fail(await api.get("lut/get", { params: { id: draft.id } }), 404, MSG.notFound, "DATA_NOT_FOUND");
    expect((await listLuts(api, { keyword: draft.slug })).total).toBe(0);

    await ok(await hide(api, published.id));
    expect(await ok<number>(await del(api, published.id))).toBe(published.id);
    const feat = await ok<Paged<unknown>>(await api.get("lut/feature/list", { params: { keyword: published.slug } }));
    expect(feat.total, "đặc trưng màu phải xoá theo LUT").toBe(0);
  });

  test("TC-22 danh sách: khoá item, lọc, phân trang, thứ tự; danh sách tác giả", async ({ api }) => {
    const a = await createDraft(api);
    const b = await createDraft(api);

    const mine = await listLuts(api, { keyword: a.title });
    expect(mine.total).toBe(1);
    expect(mine.items[0]).toMatchObject({ id: a.id, slug: a.slug, title: a.title, creatorName: "Analog Lab", status: "DRAFT", downloadCount: 0, isPremium: 0 });

    const recent = await listLuts(api, { keyword: PREFIX.trim(), limit: 100 });
    const ids = recent.items.map((i) => i.id);
    expect(ids.indexOf(b.id), "mới cập nhật xếp trước").toBeLessThan(ids.indexOf(a.id));
    const times = recent.items.map((i) => String(i.updatedTime));
    expect(times).toEqual([...times].sort().reverse());

    const all = await listLuts(api, { limit: 100 });
    expect(all.total).toBeGreaterThanOrEqual(38);
    for (const item of all.items) {
      for (const k of Object.keys(item)) expect(ITEM_KEYS, `khoá lạ "${k}" ở ${item.slug}`).toContain(k);
    }
    const raw = JSON.stringify(all);
    for (const k of ["description", "tags", "categories", "colorFeature", "fileKey"]) expect(raw).not.toContain(`"${k}"`);

    const hidden = await listLuts(api, { status: "HIDDEN", limit: 100 });
    expect(hidden.items.length).toBeGreaterThan(0);
    expect(hidden.items.every((i) => i.status === "HIDDEN")).toBe(true);
    expect(hidden.items.map((i) => i.slug)).toContain("hoang-hon-cu");

    const cold = await listLuts(api, { style: "lanh", limit: 100 });
    expect(cold.items.length).toBeGreaterThan(0);
    expect(cold.items.every((i) => i.style === "lanh")).toBe(true);

    const p2 = await listLuts(api, { limit: 5, page: 2 });
    expect(p2.page).toBe(2);
    expect(p2.items).toHaveLength(5);
    expect(p2.items[0].id).toBe(all.items[5].id);

    const def = await listLuts(api);
    expect(def.page).toBe(1);
    expect(def.items).toHaveLength(10);

    const cs = await ok<Creator[]>(await api.get("lut/creators"));
    expect(cs.map((c) => c.name)).toEqual(SAMPLE_CREATORS);
    for (const c of cs) expect(Object.keys(c).sort()).toEqual(["id", "name", "slug", "status"]);
    expect(cs[0]).toMatchObject({ name: "Analog Lab", slug: "analog-lab", status: 1 });
  });

  test("TC-23 quyền: noaccess, khách hàng 403; không token 401", async ({ apiAs, request }) => {
    const customer = { email: newEmail(), password: "matkhau123" };
    await ok(
      await request.post(`${API_URL}/account/register`, {
        data: { name: "Khách E2E quản lý LUT", email: customer.email, plainPassword: customer.password }
      })
    );

    const calls: [string, (c: APIRequestContext) => Promise<APIResponse>][] = [
      ["VIEW", (c) => c.get("lut/list")],
      ["VIEW", (c) => c.get("lut/get", { params: { id: 1 } })],
      ["VIEW", (c) => c.get("lut/creators")],
      ["ADD", (c) => upsert(c, { title: `${PREFIX}${uid()}` })],
      ["UPDATE", (c) => upsert(c, { id: 1, title: "Không được sửa" })],
      ["UPDATE", (c) => upload(c, 1, "COVER", pngFile())],
      ["UPDATE", (c) => publish(c, 1)],
      ["UPDATE", (c) => hide(c, 1)],
      ["DELETE", (c) => del(c, 1)]
    ];
    for (const account of [ACCOUNTS.noaccess, customer]) {
      const ctx = await apiAs(account);
      for (const [action, call] of calls) await fail(await call(ctx), 403, FORBIDDEN(action), "FORBIDDEN");
    }

    const anon = (path: string) => `${API_URL}/${path}`;
    await fail(await request.get(anon("lut/list")), 401, "Chưa đăng nhập");
    await fail(await request.get(anon("lut/creators")), 401, "Chưa đăng nhập");
    await fail(await request.post(anon("lut/update"), { data: { title: "x" } }), 401, "Chưa đăng nhập");
    await fail(await request.post(anon("lut/publish/1")), 401, "Chưa đăng nhập");
    await fail(await request.post(anon("lut/delete/1")), 401, "Chưa đăng nhập");
  });
});

// ───────────────────────── Giao diện ─────────────────────────

const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const cardOf = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) });
const checklist = (page: Page) => cardOf(page, "Điều kiện xuất bản").getByRole("listitem");
const fileInput = (page: Page, label: string) => page.locator(`input[type="file"][aria-label="${label}"]`);
const tagBox = (page: Page) => page.getByRole("textbox", { name: "Thẻ", exact: true });
const chips = (page: Page) => page.getByRole("button", { name: /^Xoá thẻ / });

async function expectRow(page: Page, text: string, state: "Đạt" | "Chưa đạt") {
  const row = checklist(page).filter({ hasText: text });
  await expect(row, `dòng điều kiện "${text}"`).toHaveCount(1);
  if (state === "Đạt") {
    await expect(row).toContainText("Đạt");
    await expect(row).not.toContainText("Chưa đạt");
  } else {
    await expect(row).toContainText("Chưa đạt");
  }
}

async function openDetail(page: Page, lut: LutDetail) {
  await page.goto(`/admin/luts/${lut.id}`);
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { name: lut.title, exact: true })).toBeVisible({ timeout: 20_000 });
}

async function pick(scope: Page | Locator, page: Page, label: string, option: string) {
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function openList(page: Page) {
  await page.goto("/admin/luts");
  await expect(page.getByRole("heading", { name: "LUT", exact: true })).toBeVisible({ timeout: 20_000 });
}

async function search(page: Page, keyword: string) {
  const input = page.getByLabel("Tìm kiếm");
  if (!(await input.isVisible())) await page.getByRole("button", { name: "Bộ lọc" }).click();
  await expect(input).toHaveAttribute("placeholder", "Tìm theo tên hoặc slug LUT");
  await input.fill(keyword);
}

const rowOf = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });

test.describe("Giao diện", () => {
  test("TC-24 thêm LUT nháp từ danh sách", async ({ authedPage: page }) => {
    const title = `${PREFIX}${uid()}`;
    await page.goto("/admin");
    await page.getByRole("link", { name: "LUT", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/luts$/);
    await expect(page.getByRole("heading", { name: "LUT", exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Thêm LUT mới, tải file .cube và ảnh xem trước, xuất bản hoặc ẩn khỏi cửa hàng.")).toBeVisible();
    for (const h of ["LUT", "Tác giả", "Phong cách", "Gói", "Trạng thái", "Lượt tải", "Cập nhật"]) {
      await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
    }
    await docShot(page, "01-danh-sach");

    await page.getByRole("button", { name: "Thêm LUT" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Thêm LUT" })).toBeVisible();
    await expect(dialog.getByText("Tạo bản nháp, sau đó điền thông tin và tải file ở trang chi tiết.")).toBeVisible();
    await expect(dialog.getByLabel("Tiêu đề")).toBeFocused();
    await dialog.getByRole("button", { name: "Tạo mới" }).click();
    for (const m of ["Vui lòng nhập tiêu đề", "Vui lòng chọn tác giả", "Vui lòng chọn phong cách"]) {
      await expect(dialog.getByText(m)).toBeVisible();
    }
    await docShot(page, "02-them-lut-loi");

    await dialog.getByLabel("Tiêu đề").fill(title);
    await pick(dialog, page, "Tác giả", "Analog Lab");
    await pick(dialog, page, "Phong cách", "Phim nhựa");
    await docShot(page, "03-them-lut");
    await dialog.getByRole("button", { name: "Tạo mới" }).click();

    await expect(toast(page, "Đã tạo LUT nháp")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/luts\/\d+$/);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Nháp", { exact: true })).toBeVisible();
    await expect(page.getByText(`/luts/${slugOf(title)}`)).toBeVisible();
    await expect(checklist(page)).toHaveCount(5);
    await expect(checklist(page).filter({ hasText: "Chưa đạt" })).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Xuất bản" })).toBeDisabled();
    await docShot(page, "04-chi-tiet-nhap");
  });

  test("TC-25 điền thông tin, thẻ, danh mục rồi lưu", async ({ authedPage: page, api }) => {
    const lut = await createDraft(api);
    await openDetail(page, lut);

    await page.getByLabel("Mô tả").fill("Mô tả E2E");
    await expect(page.getByText("9/1000")).toBeVisible();
    await page.getByRole("switch", { name: "LUT Premium" }).click();
    await expect(page.getByText("Cần ít nhất 3 thẻ để xuất bản")).toBeVisible();

    const box = tagBox(page);
    await expect(box).toHaveAttribute("placeholder", "Gõ thẻ rồi nhấn Enter");
    await box.fill("Grain");
    await box.press("Enter");
    await box.fill("grain");
    await box.press("Enter");
    await box.fill("phim");
    await box.press("Enter");
    await box.pressSequentially("kodak,");
    await box.fill("a".repeat(51));
    await box.press("Enter");
    await expect(page.getByText("Mỗi thẻ tối đa 50 ký tự")).toBeVisible();
    await expect(chips(page)).toHaveCount(3);
    for (const t of ["grain", "phim", "kodak"]) await expect(page.getByRole("button", { name: `Xoá thẻ ${t}`, exact: true })).toBeVisible();

    await expect(page.getByText("Cần ít nhất 1 danh mục ngoài nhóm Phần mềm để xuất bản")).toBeVisible();
    for (const g of ["Phong cách", "Tông màu", "Dịp", "Phần mềm"]) await expect(page.getByText(g, { exact: true }).first()).toBeVisible();
    await page.getByRole("checkbox", { name: "Phim nhựa", exact: true }).click();
    await page.getByRole("checkbox", { name: "Chân dung", exact: true }).click();
    await docShot(page, "05-dien-thong-tin");

    await expectRow(page, "Có ít nhất 3 thẻ", "Chưa đạt"); // theo dữ liệu đã lưu
    await page.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(toast(page, "Đã lưu LUT")).toBeVisible();
    await expectRow(page, "Có ít nhất 3 thẻ", "Đạt");
    await expectRow(page, "Có ít nhất 1 danh mục ngoài nhóm Phần mềm", "Đạt");

    const saved = await getLut(api, lut.id);
    expect(saved).toMatchObject({ description: "Mô tả E2E", isPremium: 1, categories: ["phim-nhua", "chan-dung"] });
    expect([...saved.tags].sort()).toEqual(["grain", "kodak", "phim"]);
  });

  test("TC-26 tải .cube, ảnh; đặc trưng màu hiện; đủ điều kiện thì bật Xuất bản", async ({ authedPage: page, api }) => {
    const draft = await createDraft(api);
    const lut = await ok<LutDetail>(await upsert(api, fullBody(draft, READY_INFO)));
    await openDetail(page, lut);
    let uploads = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/lut/upload")) uploads++;
    });

    await expect(cardOf(page, "File LUT (.cube)").getByText("Chưa có file .cube")).toBeVisible();
    await expect(page.getByText("Chưa có đặc trưng màu")).toBeVisible();
    await expect(page.getByText("Tải file .cube để đo đặc trưng màu.")).toBeVisible();
    await expect(page.getByText("Chọn file là tải lên ngay, không cần bấm Lưu thay đổi.")).toBeVisible();

    await fileInput(page, "Chọn file .cube").setInputFiles({ name: "sai.txt", mimeType: "text/plain", buffer: CUBE_OK });
    await expect(page.getByText("Chỉ nhận file .cube", { exact: true })).toBeVisible();
    expect(uploads, "sai đuôi thì không được gọi API").toBe(0);

    await fileInput(page, "Chọn file .cube").setInputFiles(cubeFile());
    await expect(toast(page, "Đã tải lên file .cube")).toBeVisible();
    await expect(cardOf(page, "File LUT (.cube)").getByText(/^LUT 17³ · \d+ KB$/)).toBeVisible();
    await expect(page.getByRole("meter", { name: "Nhiệt độ", exact: true })).toHaveAttribute("aria-valuetext", "0,0");
    await expect(page.getByRole("button", { name: "Thay file .cube" })).toBeVisible();

    for (const slot of ["Ảnh bìa", "Ảnh trước", "Ảnh sau"]) {
      await fileInput(page, `Chọn file ${slot}`).setInputFiles(pngFile());
      await expect(toast(page, `Đã tải lên ${slot}`)).toBeVisible();
    }
    await expect(page.getByRole("img", { name: "Ảnh bìa", exact: true })).toBeVisible();
    await expect(checklist(page).filter({ hasText: "Chưa đạt" })).toHaveCount(0);
    for (const text of ["Có ảnh bìa", "Có ảnh trước và ảnh sau", "Có file .cube đã đo đặc trưng màu", "Có ít nhất 3 thẻ", "Có ít nhất 1 danh mục ngoài nhóm Phần mềm"]) {
      await expectRow(page, text, "Đạt");
    }
    await expect(page.getByRole("button", { name: "Xuất bản" })).toBeEnabled();
    await docShot(page, "06-du-dieu-kien");
  });

  test("TC-27 .cube hỏng: toast lỗi backend, giữ file cũ", async ({ authedPage: page, api }) => {
    const lut = await createDraft(api);
    await ok(await upload(api, lut.id, "CUBE", cubeFile()));
    await openDetail(page, lut);
    await expect(cardOf(page, "File LUT (.cube)").getByText(/^LUT 17³/)).toBeVisible();

    await fileInput(page, "Chọn file .cube").setInputFiles(cubeFile(CUBE_SIZE_25, "hong.cube"));
    await expect(toast(page, MSG.size25)).toBeVisible();
    await docShot(page, "07-cube-hong");
    await expect(cardOf(page, "File LUT (.cube)").getByText(/^LUT 17³/)).toBeVisible();
  });

  test("TC-28 xuất bản, xem ở cửa hàng, ẩn", async ({ authedPage: page, api }) => {
    const lut = await createReady(api);
    await openDetail(page, lut);

    await page.getByRole("button", { name: "Xuất bản" }).click();
    await expect(toast(page, "Đã xuất bản LUT")).toBeVisible();
    await expect(page.getByText("Đã xuất bản", { exact: true })).toBeVisible();
    await docShot(page, "08-da-xuat-ban");

    const [shop] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("link", { name: "Xem ở cửa hàng" }).or(page.getByRole("button", { name: "Xem ở cửa hàng" })).click()
    ]);
    await expect(shop).toHaveURL(new RegExp(`/luts/${lut.slug}$`));
    await expect(shop.getByRole("heading", { name: lut.title })).toBeVisible({ timeout: 20_000 });
    await shop.close();

    await page.getByRole("button", { name: "Ẩn", exact: true }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByRole("heading", { name: `Ẩn LUT ${lut.title}?` })).toBeVisible();
    await expect(confirm.getByText("LUT biến khỏi cửa hàng ngay. Bạn có thể xuất bản lại sau.")).toBeVisible();
    await docShot(page, "09-xac-nhan-an");
    await confirm.getByRole("button", { name: "Ẩn", exact: true }).click();
    await expect(toast(page, "Đã ẩn LUT")).toBeVisible();
    await expect(page.getByText("Đã ẩn", { exact: true })).toBeVisible();

    await page.goto(`/luts/${lut.slug}`);
    await expect(page.getByText("Không tìm thấy LUT", { exact: true })).toBeVisible({ timeout: 20_000 });
  });

  test("TC-29 đổi kiểu xem trước sang video", async ({ authedPage: page, api }) => {
    const lut = await createDraft(api);
    await openDetail(page, lut);
    const preview = cardOf(page, "Ảnh và video xem trước");
    await expect(preview.getByText("Ảnh trước", { exact: true })).toBeVisible();

    await page.getByRole("radio", { name: "Video" }).click();
    await expect(preview.getByText("Video xem trước", { exact: true })).toBeVisible();
    await expect(preview.getByText("Ảnh trước", { exact: true })).toHaveCount(0);
    await expect(preview.getByText("Ảnh sau", { exact: true })).toHaveCount(0);
    await expect(preview.getByText("Ảnh bìa", { exact: true })).toBeVisible();
    await expect(fileInput(page, "Chọn file Video xem trước")).toHaveAttribute("accept", /mp4/);
    await expectRow(page, "Có ảnh trước và ảnh sau", "Chưa đạt"); // chưa lưu
    await docShot(page, "10-kieu-video");

    await page.getByRole("button", { name: "Lưu thay đổi" }).click();
    await expect(toast(page, "Đã lưu LUT")).toBeVisible();
    await expectRow(page, "Có video xem trước", "Chưa đạt");
    await expect(checklist(page).filter({ hasText: "Có ảnh trước và ảnh sau" })).toHaveCount(0);
  });

  test("TC-30 danh sách: lọc, menu theo trạng thái, xoá", async ({ authedPage: page, api }) => {
    const hiddenLut = await createPublished(api);
    await ok(await hide(api, hiddenLut.id));
    const draft = await createDraft(api);

    await openList(page);
    await search(page, hiddenLut.title);
    await pick(page, page, "Trạng thái", "Đã ẩn");
    const hRow = rowOf(page, hiddenLut.title);
    await expect(hRow).toHaveCount(1);
    await expect(hRow).toContainText("Đã ẩn");
    await expect(hRow).toContainText("Miễn phí");
    await page.getByRole("button", { name: `Thao tác ${hiddenLut.title}` }).click();
    await expect(page.getByRole("menuitem", { name: "Chỉnh sửa" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Xuất bản" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Xóa" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Ẩn", exact: true })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Xem ở cửa hàng" })).toHaveCount(0);
    await docShot(page, "11-menu-da-an");
    await page.keyboard.press("Escape");

    await search(page, "Kodak 400");
    await pick(page, page, "Trạng thái", "Đã xuất bản");
    const kRow = rowOf(page, "Kodak 400");
    await expect(kRow).toHaveCount(1);
    await expect(kRow).toContainText("Premium");
    // Lượt tải lấy từ DB thật (số trong ví dụ §5.1 chỉ minh hoạ), kiểm định dạng vi-VN
    const kodak = (await listLuts(api, { keyword: "kodak-400" })).items.find((i) => i.slug === "kodak-400")!;
    await expect(kRow).toContainText(kodak.downloadCount.toLocaleString("vi-VN"));
    await page.getByRole("button", { name: "Thao tác Kodak 400" }).click();
    await expect(page.getByRole("menuitem", { name: "Ẩn", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Xem ở cửa hàng" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Xóa" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Xuất bản" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await pick(page, page, "Trạng thái", "Tất cả");
    await search(page, draft.title);
    await expect(rowOf(page, draft.title)).toHaveCount(1);
    await page.getByRole("button", { name: `Thao tác ${draft.title}` }).click();
    await page.getByRole("menuitem", { name: "Xóa" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByRole("heading", { name: "Xóa LUT" })).toBeVisible();
    await confirm.getByRole("button", { name: "Xóa", exact: true }).click();
    await expect(toast(page, "Đã xoá LUT")).toBeVisible();
    await expect(rowOf(page, draft.title)).toHaveCount(0);
    await fail(await api.get("lut/get", { params: { id: draft.id } }), 404, MSG.notFound);
  });

  test("TC-31 LUT không tồn tại", async ({ authedPage: page }) => {
    for (const id of ["999999", "abc"]) {
      await page.goto(`/admin/luts/${id}`);
      await expect(page.getByText("Không tìm thấy LUT", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("link", { name: "Về danh sách LUT" })).toBeVisible();
    }
    await docShot(page, "12-khong-tim-thay");
    await page.getByRole("link", { name: "Về danh sách LUT" }).click();
    await expect(page).toHaveURL(/\/admin\/luts$/);
  });

  test("TC-32 tài khoản không quyền", async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signInAs(page, ACCOUNTS.noaccess);
      await page.goto("/admin");
      await expect(page.getByText("Chọn chức năng ở thanh bên để bắt đầu.")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("link", { name: "LUT", exact: true })).toHaveCount(0);
      for (const url of ["/admin/luts", "/admin/luts/1"]) {
        await page.goto(url);
        await expect(page.getByRole("heading", { name: "Truy cập bị từ chối" })).toBeVisible({ timeout: 20_000 });
      }
    } finally {
      await context.close();
    }
  });
});
