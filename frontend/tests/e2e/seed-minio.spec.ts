import { inflateRawSync } from "node:zlib";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { API_URL, docShot, expect, test } from "./support/fixtures";
import { GRID, loadAllLuts, newEmail, openShop } from "./support/shop";

/**
 * Nghiệm thu plan/seed-minio.md (TC-16 → TC-20; TC-01 → TC-15 là JUnit của backend, TC-21 → TC-23 kiểm tay).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/seed-minio.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/seed-minio.spec.ts --headed --workers=1
 *
 * Plan không có endpoint mới: spec chỉ kiểm rằng mọi file mà 38 LUT mẫu trỏ tới đã có trên MinIO
 * (ảnh, video, .cube) và đặc trưng màu tính được, tức là SeedAssetLoader đã chạy xong.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface PublicLut {
  id: number;
  slug: string;
  title: string;
  previewType: "BEFORE_AFTER" | "VIDEO";
  coverUrl: string;
  beforeUrl?: string;
  afterUrl?: string;
  previewVideoUrl?: string;
}
interface FeatureItem {
  id: number;
  slug: string;
  colorFeature?: Record<string, unknown>;
  featureError?: string;
}
interface Paged<T> {
  total: number;
  page: number;
  items: T[];
}

async function ok<T>(res: APIResponse): Promise<T> {
  expect(res.status(), `${res.url()} → ${await res.text()}`).toBe(200);
  const body = await res.json();
  expect(body.code).toBe(200);
  return body.result as T;
}

/** Toàn bộ LUT công khai, duyệt hết các trang. */
async function allPublic(request: APIRequestContext) {
  const items: PublicLut[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await ok<Paged<PublicLut>>(await request.get(url("lut/public/list"), { params: { page, limit: 24 } }));
    items.push(...r.items);
    if (r.items.length === 0 || items.length >= r.total) break;
  }
  return items;
}

/** Đọc zip bằng central directory (Java ZipOutputStream ghi size ở data descriptor). */
function unzip(buf: Buffer) {
  expect(buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])), "body không phải zip").toBe(true);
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
  const entries: { name: string; data: Buffer }[] = [];
  for (let k = 0; k < count; k++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    entries.push({ name, data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-16 mọi LUT công khai có ảnh / video đọc được từ MinIO", async ({ request }) => {
    const luts = await allPublic(request);
    expect(luts.length, "số LUT công khai").toBeGreaterThanOrEqual(36);

    const broken: string[] = [];
    const check = async (slug: string, u: string | undefined, type: string, field: string) => {
      if (!u) {
        broken.push(`${slug}.${field}: thiếu URL`);
        return;
      }
      const res = await request.get(u);
      const ct = res.headers()["content-type"] ?? "";
      if (res.status() !== 200 || !ct.includes(type)) broken.push(`${slug}.${field}: ${res.status()} ${ct} ${u}`);
    };
    for (const l of luts) {
      await check(l.slug, l.coverUrl, "image/jpeg", "coverUrl");
      if (l.previewType === "VIDEO") {
        await check(l.slug, l.previewVideoUrl, "video/mp4", "previewVideoUrl");
      } else {
        await check(l.slug, l.beforeUrl, "image/jpeg", "beforeUrl");
        await check(l.slug, l.afterUrl, "image/jpeg", "afterUrl");
      }
    }
    expect(broken, "URL không đọc được").toEqual([]);
  });

  test("TC-17 khách Miễn phí tải LUT thường ra zip chứa .cube hợp lệ", async ({ request }) => {
    const email = newEmail();
    const c = await ok<{ token: string }>(
      await request.post(url("account/register"), { data: { name: "Khách Seed MinIO", email, plainPassword: "matkhau123" } })
    );
    const lut = await ok<PublicLut>(await request.get(url("lut/public/get"), { params: { slug: "xanh-dien-anh" } }));
    const r = await ok<{ fileName: string; url: string }>(
      await request.post(url("lut/download"), { data: { lutId: lut.id }, headers: bearer(c.token) })
    );
    expect(r.fileName).toBe("Xanh-Dien-Anh-LUT-DownBeat.zip");

    const res = await request.get(r.url);
    expect(res.status(), "GET link ký sẵn").toBe(200);
    const entries = unzip(await res.body());
    expect(entries.map((e) => e.name)).toEqual(["Xanh-Dien-Anh-LUT/Assets/Xanh-Dien-Anh.cube"]);
    const text = entries[0].data.toString("utf8");
    expect(text).toContain("LUT_3D_SIZE 33");
    expect(text.trimEnd().split("\n").length, "2 dòng đầu + 33³ dòng số").toBe(2 + 33 ** 3);
  });

  test("TC-18 đủ đặc trưng màu cho các LUT mẫu", async ({ api }) => {
    const r = await ok<Paged<FeatureItem>>(await api.get("lut/feature/list", { params: { page: 1, limit: 100 } }));
    const seeds = r.items.filter((i) => i.id >= 1 && i.id <= 38);
    expect(seeds.length, "số LUT mẫu còn trong DB").toBeGreaterThanOrEqual(36);
    const missing = seeds.filter((i) => !i.colorFeature || i.featureError).map((i) => `${i.id} ${i.slug}: ${i.featureError ?? "chưa có"}`);
    expect(missing, "LUT mẫu thiếu đặc trưng màu").toEqual([]);
  });
});

// ───────────────────────── Giao diện ─────────────────────────

test.describe("Giao diện", () => {
  // Lần chạy đầu Vite biên dịch nguội; TC-19 còn cuộn tải hết lưới và chờ ~40 ảnh
  test.describe.configure({ timeout: 90_000 });

  test("TC-19 kho LUT hiện đủ ảnh, không ảnh hỏng", async ({ page }) => {
    await openShop(page, "/luts");
    await loadAllLuts(page);
    // Ảnh lazy ngoài màn hình chưa tải: ép tải ngay rồi chờ từng ảnh xong
    const broken = await page.locator(`${GRID} img`).evaluateAll(async (imgs) => {
      const bad: string[] = [];
      for (const el of imgs as HTMLImageElement[]) {
        el.loading = "eager";
        if (!el.complete) {
          await new Promise<void>((done) => {
            el.addEventListener("load", () => done(), { once: true });
            el.addEventListener("error", () => done(), { once: true });
            setTimeout(done, 10_000);
          });
        }
        if (el.naturalWidth === 0) bad.push(el.currentSrc || el.src);
      }
      return bad;
    });
    expect(broken, "ảnh hỏng trong lưới").toEqual([]);
    await page.evaluate(() => window.scrollTo(0, 0));
    await docShot(page, "01-kho-lut-du-anh");
  });

  test("TC-20 trang chi tiết: ảnh trước / sau và video phát được", async ({ page }) => {
    await openShop(page, "/luts/xanh-dien-anh", { ready: "h1" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Xanh Điện Ảnh");
    const frame = page.getByRole("slider", { name: "Vị trí so sánh trước / sau" }).locator("..");
    for (const img of [frame.locator("img[data-graded]"), frame.locator("img:not([data-graded])").first()]) {
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);
    }
    await docShot(page, "02-chi-tiet-truoc-sau");

    await openShop(page, "/luts/chuan-dien-anh", { ready: "h1" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chuẩn Điện Ảnh");
    const video = page.locator("video").first();
    await expect(video).toHaveAttribute("src", /\/chuan-dien-anh\/preview\.mp4$/);
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);
    await docShot(page, "03-chi-tiet-video");
  });
});
