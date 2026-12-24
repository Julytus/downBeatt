// Quay video demo luồng khách: chọn LUT → xem trước → đăng ký → mua gói → cấp quyền → tải file .cube.
//   node scripts/ai/quay-demo.mjs [thư mục ra, mặc định docs/video]
// Cần: frontend :4500, backend :9500, MySQL/MinIO local, ffmpeg, khoá payOS trong backend/.env.
// Không có giao dịch tiền thật: bước trả tiền được thay bằng webhook do script tự ký (có ghi chú trên video).
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(path.join(ROOT, "frontend/package.json"))("@playwright/test");
const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:4500";
const API = process.env.DEMO_API_URL ?? "http://localhost:9500/api";
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, "docs/video"));
const TMP = path.join(os.tmpdir(), `downbeat-demo-${Date.now()}`);
mkdirSync(OUT, { recursive: true });
const size = { width: 1280, height: 720 };

const env = readFileSync(path.join(ROOT, "backend/.env"), "utf8");
const KEY = env.match(/^PAYOS_CHECKSUM_KEY=(.*)$/m)?.[1].trim();
if (!KEY) throw new Error("backend/.env thiếu PAYOS_CHECKSUM_KEY");

function webhook(orderCode, amount) {
  const data = {
    orderCode, amount, description: "DownBeat", accountNumber: "12345678", reference: `DEMO${orderCode}`,
    transactionDateTime: "2026-12-24 10:00:00", currency: "VND", paymentLinkId: "demo", code: "00", desc: "success",
    counterAccountBankId: "", counterAccountBankName: "", counterAccountName: null, counterAccountNumber: null,
    virtualAccountName: "", virtualAccountNumber: ""
  };
  const raw = Object.keys(data).sort().map((k) => `${k}=${data[k] ?? ""}`).join("&");
  return { code: "00", desc: "success", success: true, data, signature: createHmac("sha256", KEY).update(raw).digest("hex") };
}

const browser = await chromium.launch({ slowMo: 120 });
const ctx = await browser.newContext({ viewport: size, locale: "vi-VN", acceptDownloads: true, recordVideo: { dir: TMP, size } });
await ctx.addInitScript(() => localStorage.setItem("downbeat-ui-theme", "dark"));
const page = await ctx.newPage();

let caption = "";
const draw = () =>
  page.evaluate((t) => {
    let el = document.getElementById("demo-cap");
    if (!el) {
      el = document.createElement("div");
      el.id = "demo-cap";
      el.style.cssText =
        "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);width:max-content;z-index:2147483647;pointer-events:none;max-width:1100px;" +
        "padding:10px 20px;border-radius:8px;background:rgba(0,0,0,.86);color:#fff;font:600 19px/1.4 'Segoe UI',sans-serif;text-align:center";
      document.body.append(el);
    }
    el.textContent = t;
  }, caption);
const say = async (t, ms = 2600) => {
  caption = t;
  await draw();
  await page.waitForTimeout(ms);
};
const go = async (p) => {
  await page.goto(BASE + p);
  await page.locator("h1, #shop-main").first().waitFor();
  await page.waitForTimeout(700);
};

try {
  await go("/luts");
  await say("1. Kho LUT: 36 LUT, lọc và tìm kiếm bằng tiếng Việt", 3000);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(1500);

  await go("/luts/kodak-400");
  await say("2. Xem trước: kéo thanh giữa để so ảnh trước / sau khi áp LUT", 1500);
  const slider = page.getByRole("slider").first();
  const box = await slider.locator("..").boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  for (const f of [0.2, 0.8, 0.35, 0.5]) await page.mouse.move(box.x + box.width * f, y, { steps: 18 });
  await page.mouse.up();
  await page.getByRole("heading", { name: /Có thể bạn cũng thích/ }).scrollIntoViewIfNeeded();
  await say("3. Gợi ý LUT tương đồng, tính từ màu đo trong file .cube, thẻ và danh mục", 3200);

  await page.evaluate(() => scrollTo({ top: 0 }));
  await page.locator("#root header").first().getByRole("button", { name: "Đăng ký", exact: true }).click();
  const reg = page.getByRole("dialog");
  await reg.getByLabel("Họ tên").fill("Khách Demo");
  await reg.getByLabel("Email").fill(`demo-${Date.now()}@downbeat.local`);
  await reg.getByLabel("Mật khẩu", { exact: true }).fill("matkhau123");
  await reg.getByRole("checkbox", { name: /Tôi đồng ý/ }).check();
  await say("4. Đăng ký tài khoản khách", 1800);
  await reg.locator('button[type="submit"]').click();
  await page.getByRole("dialog", { name: "Bạn thích phong cách màu nào?" }).waitFor();
  await say("5. Chọn phong cách màu yêu thích (xử lý khởi đầu lạnh), có thể bỏ qua", 2800);
  await page.getByRole("button", { name: "Bỏ qua" }).click();
  await say("6. Khách bấm tải một LUT Premium", 1500);

  await page.getByRole("button", { name: "Tải LUT Premium" }).click();
  await page.getByRole("dialog", { name: "Nâng cấp để tải LUT Premium" }).waitFor();
  await say("7. Tài khoản Miễn phí không tải được LUT Premium: máy chủ chặn, giao diện mời nâng cấp", 3400);
  await page.getByRole("button", { name: "Mua gói Pro" }).click();
  await page.getByRole("dialog", { name: "Mua gói Pro" }).waitFor();
  await say("8. Chọn chu kỳ thanh toán; số tiền do máy chủ tính", 2600);
  const created = new Promise((resolve, reject) => {
    void page.route("**/api/order/create", async (route) => {
      try {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: body });
        resolve(body.result);
      } catch (e) { reject(e); }
    }, { times: 1 });
  });
  // Trang payOS có thông tin tài khoản nhận tiền của kênh thanh toán nên không quay lại nội dung của nó.
  await page.route(/pay\.payos\.vn/, (r) =>
    r.request().isNavigationRequest()
      ? r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: "<body style=\"margin:0;height:100vh;display:grid;place-items:center;background:#11151b;color:#fff;font:22px/1.6 'Segoe UI';text-align:center\"><div><b style='font-size:30px'>Trang thanh toán payOS (QR chuyển khoản)</b><br>Nội dung được che trong video vì có thông tin tài khoản nhận tiền</div></body>"
        })
      : r.abort()
  );
  await page.getByRole("button", { name: /^Thanh toán/ }).click();
  const order = await created;
  await page.waitForURL(/pay\.payos\.vn/, { timeout: 30_000 });
  await say("9. Đơn và link payOS đã tạo thật. Bước trả tiền dưới đây là GIẢ LẬP: webhook do script tự ký, không có tiền thật", 5000);
  const hook = await ctx.request.post(`${API}/payment/payos/webhook`, { data: webhook(Number(order.code.slice(2)), order.amount) });
  if (hook.status() !== 200) throw new Error(`webhook ${hook.status()}`);

  await go(`/thanh-toan/ket-qua/${order.code}`);
  await page.getByRole("heading", { name: "Thanh toán thành công" }).waitFor();
  await say("10. Webhook hợp lệ → đơn PAID, gói Pro được kích hoạt", 3400);
  await page.getByRole("link", { name: /Quay lại LUT/ }).click();
  await page.getByRole("button", { name: "Tải LUT Premium" }).waitFor();
  await say("11. Tải lại đúng LUT Premium vừa bị chặn", 1600);
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải LUT Premium" }).click();
  const file = await dl;
  const saved = path.join(TMP, "lut.zip");
  await file.saveAs(saved);
  const zip = readFileSync(saved);
  if (zip.toString("latin1", 0, 2) !== "PK" || !zip.includes("Kodak-400.cube")) throw new Error("gói tải về không có file .cube");
  await say(`12. Đã tải ${file.suggestedFilename()} (${Math.round(statSync(saved).size / 1024)} KB), bên trong có file .cube`, 3600);
} finally {
  await ctx.close();
  await browser.close();
}
const mp4 = path.join(OUT, "demo-downbeat.mp4");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", await page.video().path(), "-c:v", "libx264", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4]);
rmSync(TMP, { recursive: true, force: true });
console.log("xong:", mp4, `${Math.round(statSync(mp4).size / 1024)} KB`);
