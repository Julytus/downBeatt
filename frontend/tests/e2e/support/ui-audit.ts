import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * Bộ kiểm tra lỗi giao diện dùng chung cho các trang cửa hàng.
 * Mỗi hàm trả về danh sách lỗi dạng chuỗi (rỗng = đạt) để test in ra đầy đủ một lần.
 */

export const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  laptop: { width: 1280, height: 800 },
  desktop: { width: 1868, height: 990 }
} as const;
export type ViewportName = keyof typeof VIEWPORTS;

export const THEME_KEY = "downbeat-ui-theme";

/** Gom lỗi console, lỗi JS và request hỏng từ lúc gọi đến khi đọc. */
export function watchRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    // Huỷ request do điều hướng/đổi ảnh không phải lỗi giao diện
    if (r.failure()?.errorText.includes("ERR_ABORTED")) return;
    errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`);
  });
  page.on("response", (r) => r.status() >= 400 && errors.push(`http ${r.status()}: ${r.url()}`));
  return errors;
}

/** Cuộn hết vùng cuộn chính (root <main>) để ảnh lazy được tải, rồi về đầu trang. */
export async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    const sc = document.querySelector<HTMLElement>("#root > main") ?? document.scrollingElement!;
    for (let y = 0; y <= sc.scrollHeight; y += Math.round(sc.clientHeight * 0.8)) {
      sc.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  await page.waitForLoadState("networkidle");
}

export async function scrollToBottom(page: Page) {
  await page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>("#root > main") ?? document.scrollingElement!;
    sc.scrollTo(0, sc.scrollHeight);
  });
  await page.waitForTimeout(150);
}

/** Không có thanh cuộn ngang ở cả trang lẫn vùng cuộn chính. */
export async function findHorizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const issues: string[] = [];
    const vw = document.documentElement.clientWidth;
    const sc = document.querySelector<HTMLElement>("#root > main");
    if (document.documentElement.scrollWidth > vw + 1)
      issues.push(`trang rộng ${document.documentElement.scrollWidth}px > viewport ${vw}px`);
    if (sc && sc.scrollWidth > sc.clientWidth + 1)
      issues.push(`vùng cuộn rộng ${sc.scrollWidth}px > ${sc.clientWidth}px`);
    // Phần tử nào thò ra ngoài mép phải (bỏ qua phần tử trong vùng cuộn ngang có chủ đích)
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 && !el.closest("[data-scroll-x], [data-radix-popper-content-wrapper]")) {
        const clippedByParent = (() => {
          for (let p = el.parentElement; p; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (s.overflowX !== "visible" && p.getBoundingClientRect().right <= vw + 1) return true;
          }
          return false;
        })();
        if (!clippedByParent) {
          issues.push(`<${el.tagName.toLowerCase()} class="${el.className}"> tràn phải tới ${Math.round(r.right)}px`);
          if (issues.length > 8) break;
        }
      }
    }
    return issues;
  });
}

/**
 * Ảnh hỏng: tải lỗi hoặc không có kích thước. Gọi sau scrollThrough.
 * Ép tải ngay các ảnh lazy rồi chờ (tối đa 20s) để không nhầm "đang tải" là "hỏng".
 */
export async function findBrokenImages(page: Page) {
  return page.evaluate(async () => {
    const imgs = [...document.images].filter((img) => img.getBoundingClientRect().width > 0);
    imgs.forEach((img) => (img.loading = "eager"));
    await Promise.race([
      Promise.all(imgs.map((img) => img.decode().catch(() => undefined))),
      new Promise((r) => setTimeout(r, 20_000))
    ]);
    return imgs
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => `ảnh hỏng/chưa tải: ${img.currentSrc || img.src}`);
  });
}

/**
 * Chữ bị cắt mà không có dấu "…" (nút, link, nhãn bị tràn).
 * Phần tử cố ý cắt bằng `truncate` (text-overflow: ellipsis) không tính.
 */
export async function findClippedText(page: Page) {
  return page.evaluate(() => {
    const issues: string[] = [];
    const sel = "button, a, label, h1, h2, h3, p, span, li";
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || !el.innerText?.trim()) continue;
      const s = getComputedStyle(el);
      if (s.textOverflow === "ellipsis") continue;
      // Phần tử ẩn cho trình đọc màn hình (sr-only) cố ý bị cắt
      if (el.closest(".sr-only") || s.clip === "rect(0px, 0px, 0px, 0px)" || s.clipPath === "inset(50%)") continue;
      const hidesOverflow = s.overflow !== "visible" || s.overflowX !== "visible";
      if (hidesOverflow && el.scrollWidth > el.clientWidth + 1) {
        issues.push(`chữ bị cắt: "${el.innerText.trim().slice(0, 40)}" (${el.scrollWidth}>${el.clientWidth}px)`);
      }
      // Chữ xuống dòng trong nút một dòng (nút cao bất thường)
      if (el.tagName === "BUTTON" && s.whiteSpace !== "nowrap" && r.height > 48 && el.innerText.trim().split(/\s+/).length <= 3) {
        issues.push(`nút bị xuống dòng: "${el.innerText.trim()}" cao ${Math.round(r.height)}px`);
      }
    }
    return issues;
  });
}

/** Các phần tử con trực tiếp của một vùng không được đè lên nhau. */
export async function findOverlaps(page: Page, containerSelector: string) {
  return page.evaluate((selector) => {
    const issues: string[] = [];
    for (const box of document.querySelectorAll<HTMLElement>(selector)) {
      const kids = [...box.children]
        .map((el) => ({ el: el as HTMLElement, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      for (let i = 0; i < kids.length; i++)
        for (let j = i + 1; j < kids.length; j++) {
          const a = kids[i].r;
          const b = kids[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 1 && oy > 1)
            issues.push(
              `đè nhau trong ${selector}: "${kids[i].el.innerText.slice(0, 20) || kids[i].el.tagName}" ↔ "${kids[j].el.innerText.slice(0, 20) || kids[j].el.tagName}"`
            );
        }
    }
    return issues;
  }, containerSelector);
}

/**
 * Vùng bấm tối thiểu 24×24px (WCAG 2.2 – 2.5.8) cho phần tử tương tác đang hiện, có tính 2 ngoại lệ của chuẩn:
 * - Khoảng cách: vòng tròn đường kính 24px đặt giữa phần tử nhỏ không chạm phần tử bấm khác
 *   (hoặc vòng tròn của phần tử nhỏ khác).
 * - Nằm trong câu: link chữ xen giữa đoạn văn (cha có chữ ngoài link).
 */
export async function findSmallTargets(page: Page) {
  return page.evaluate(() => {
    const MIN = 24;
    const R = MIN / 2;
    const visible = [...document.querySelectorAll<HTMLElement>("button, a[href], input, [role=menuitem], [role=slider]")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.opacity !== "0" && !el.classList.contains("sr-only");
      })
      .map((el) => ({ el, r: el.getBoundingClientRect() }));
    const small = (r: DOMRect) => r.width < MIN - 0.5 || r.height < MIN - 0.5;
    const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    const distToRect = (p: { x: number; y: number }, r: DOMRect) =>
      Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));
    const inSentence = (el: HTMLElement) =>
      el.tagName === "A" &&
      [...(el.parentElement?.childNodes ?? [])].some((n) => n !== el && n.nodeType === Node.TEXT_NODE && n.textContent!.trim());

    const issues: string[] = [];
    for (const a of visible) {
      if (!small(a.r) || inSentence(a.el)) continue;
      const c = center(a.r);
      const crowded = visible.some((b) => {
        if (b === a || a.el.contains(b.el) || b.el.contains(a.el)) return false;
        return small(b.r) ? Math.hypot(c.x - center(b.r).x, c.y - center(b.r).y) < MIN : distToRect(c, b.r) < R;
      });
      if (crowded)
        issues.push(
          `vùng bấm nhỏ ${Math.round(a.r.width)}×${Math.round(a.r.height)} và sát phần tử khác: ${a.el.getAttribute("aria-label") ?? a.el.innerText.trim().slice(0, 30)}`
        );
    }
    return issues;
  });
}

/** Quét accessibility bằng axe (WCAG 2.1 AA). Trả về mô tả từng vi phạm kèm phần tử. */
export async function findA11yViolations(page: Page) {
  // Chờ các hiệu ứng có hồi kết (mở hộp thoại, fade…) chạy xong, kẻo axe đo màu lúc đang mờ dần
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    )
  );
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations.flatMap((v) =>
    v.nodes.slice(0, 5).map((n) => `[${v.impact}] ${v.id}: ${v.help} → ${n.target.join(" ")}`)
  );
}
