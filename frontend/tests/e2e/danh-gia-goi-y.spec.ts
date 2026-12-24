import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { ACCOUNTS, accountTokens, API_URL, docShot, expect, test } from "./support/fixtures";
import { newEmail } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/danh-gia-goi-y.md (TC-13 → TC-25; TC-01 → TC-11 là JUnit của backend, TC-12 Claude chạy tay).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/danh-gia-goi-y.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/danh-gia-goi-y.spec.ts --headed --workers=1
 *
 * Tiền điều kiện (plan §9.2): đã chạy HAI lần lệnh mặc định, mỗi lần một lô một hạt giống:
 *   java -jar backend/app/target/aeoc-backend.jar --spring.profiles.active=local,eval --eval.seeds=42
 * L2 = lô mới nhất, L1 = lô ngay trước nó; cả hai là lô mặc định (seed 42, 300 LUT, 500 người, 5 thuật toán).
 * Spec không ghi gì vào DB (không có API ghi), nên chạy lại bao nhiêu lần cũng được.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const MSG = {
  forbiddenView: "Bạn không có quyền thực hiện thao tác này! Path: /recommend/, Action: VIEW",
  notFound: "Không tìm thấy lần chạy đánh giá"
};

const ALGOS = ["random", "popular", "popular-dd", "cbf-tag", "cbf-full"] as const;
type Algo = (typeof ALGOS)[number];
const LABELS: Record<Algo, string> = {
  random: "B1 Ngẫu nhiên",
  popular: "B2 Phổ biến",
  "popular-dd": "B2-dd Phổ biến xen kẽ",
  "cbf-tag": "B3 CBF chỉ thẻ",
  "cbf-full": "M CBF đủ đặc trưng"
};
const K_VALUES = ["5", "10", "20"] as const;
const METRIC_KEYS = ["precision", "recall", "ndcg", "hitRate", "ild", "styles", "coverage", "novelty"] as const;
type MetricKey = (typeof METRIC_KEYS)[number];
const BLOCKS = ["tag", "color", "category", "style", "text", "creator"] as const;
const EVENT_KEYS = ["VIEW", "PREVIEW", "SEARCH", "FILTER_STYLE", "FAVORITE", "DOWNLOAD", "PURCHASE", "DISMISS"];

const COMMON_PARAMS = [
  "seed",
  "phase",
  "lutCount",
  "simUserCount",
  "kValues",
  "generatorVersion",
  "catalogStart",
  "elapsedMs"
];
const CBF_PARAMS = [
  "weights",
  "eventWeights",
  "halfLifeDays",
  "coldStartK",
  "mmrLambda",
  "candidateTop",
  "historyDays",
  "historyMaxPairs",
  "popularDays"
];
const PARAM_KEYS: Record<Algo, string[]> = {
  random: [...COMMON_PARAMS, "repeats"],
  popular: [...COMMON_PARAMS, "popularWindow"],
  "popular-dd": [...COMMON_PARAMS, "popularDays"],
  "cbf-tag": [...COMMON_PARAMS, ...CBF_PARAMS],
  "cbf-full": [...COMMON_PARAMS, ...CBF_PARAMS]
};
/** Khoá `params` của cbf ↔ khoá `GET /recommend/config` → `params`. */
const CBF_CONFIG_KEYS: Record<string, string> = {
  halfLifeDays: "half-life-days",
  coldStartK: "cold-start-k",
  mmrLambda: "mmr-lambda",
  candidateTop: "candidate-top",
  historyDays: "history-days",
  historyMaxPairs: "history-max-pairs",
  popularDays: "popular-days"
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const BATCH_CODE = /^\d{8}-\d{6}$/;

type MetricSet = Record<MetricKey, number>;
interface EvalRun {
  id: number;
  batchCode: string;
  dataset: string;
  algorithm: string;
  userCount: number;
  createdTime: string;
  params: Record<string, unknown>;
  metrics: Record<string, MetricSet>;
}
interface EvalPage {
  total: number;
  page: number;
  items: EvalRun[];
}
interface Config {
  normalizedWeights: Record<string, number>;
  eventWeights: Record<string, number>;
  params: Record<string, number | string>;
}

// ───────────────────────── Helper chung ─────────────────────────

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

/** API đánh giá; `token` null = không gửi Authorization. */
function evalApi(request: APIRequestContext, token: string | null) {
  const headers = token ? bearer(token) : {};
  return {
    listRes: (params: Record<string, string | number> = {}) =>
      request.get(url("recommend/eval/list"), { params, headers }),
    getRes: (id?: number) =>
      request.get(url("recommend/eval/get"), { ...(id === undefined ? {} : { params: { id } }), headers })
  };
}

async function adminEval(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const a = evalApi(request, token);
  return {
    ...a,
    list: async (params: Record<string, string | number> = {}) => ok<EvalPage>(await a.listRes(params)),
    get: async (id: number) => ok<EvalRun>(await a.getRes(id)),
    config: async () => ok<Config>(await request.get(url("recommend/config"), { headers: bearer(token) }))
  };
}

/** Mọi lần chạy, đúng thứ tự của API (batch DESC, id ASC). */
async function allRuns(request: APIRequestContext) {
  const a = await adminEval(request);
  const first = await a.list({ page: 1, limit: 100 });
  const items = [...first.items];
  for (let p = 2; items.length < first.total; p++) {
    const next = await a.list({ page: p, limit: 100 });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { total: first.total, items };
}

/**
 * Lô L2 và L1 của PHẦN 1 (dòng `params` không có `excludeSeen`): L2 = lô phần 1 mới nhất, L1 = lô phần 1 ngay trước.
 * Từ lát `tinh-chinh-goi-y`, lô mới nhất có 28 dòng (12 thuật toán × kịch bản) nên không còn là lô của phần 1.
 */
async function batches(request: APIRequestContext) {
  const { total, items } = await allRuns(request);
  const codes = [...new Set(items.filter((r) => !("excludeSeen" in r.params)).map((r) => r.batchCode))];
  expect(
    codes.length,
    "cần ít nhất 2 lô đánh giá: chạy 2 lần `--spring.profiles.active=local,eval --eval.seeds=42` (plan §9.2)"
  ).toBeGreaterThanOrEqual(2);
  const pick = (code: string) => {
    const rows = items.filter((r) => r.batchCode === code && r.params.seed === 42);
    const byAlgo = Object.fromEntries(rows.map((r) => [r.algorithm, r])) as Record<Algo, EvalRun>;
    for (const algo of ALGOS) expect(byAlgo[algo], `lô ${code} thiếu ${algo} seed 42`).toBeTruthy();
    return { code, rows, byAlgo };
  };
  return { total, items, L2: pick(codes[0]), L1: pick(codes[1]) };
}

/**
 * Cho phần giao diện: thẻ "Đánh giá" mặc định lọc `scenario=standard`, trang 1 là lô mới nhất (lô phần 2).
 * 5 dòng đầu của lô đó vẫn là random → cbf-full theo đúng thứ tự, nên dùng lô này để kiểm giao diện phần 1.
 */
async function latestStd(request: APIRequestContext) {
  const a = await adminEval(request);
  const first = await a.list({ scenario: "standard", limit: 20 });
  const code = first.items[0].batchCode;
  // Từ `kiem-dinh-goi-y`, lô mới nhất có nhiều hạt giống: chỉ lấy các dòng hạt giống 42 (được ghi trước).
  const byAlgo = Object.fromEntries(
    first.items.filter((r) => r.batchCode === code && r.params.seed === 42).map((r) => [r.algorithm, r])
  ) as Record<Algo, EvalRun>;
  for (const algo of ALGOS) expect(byAlgo[algo], `lô mới nhất ${code} thiếu ${algo}`).toBeTruthy();
  return { total: first.total, L2: { code, byAlgo } };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Ô "Thuật toán": nhãn, có thể kèm badge "tinh chỉnh" (lát tinh-chinh-goi-y). */
const algoCell = (label: string) => new RegExp(`^${esc(label)}\\s*(tinh chỉnh)?$`);

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
const withoutElapsed = (params: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(params).filter(([key]) => key !== "elapsedMs"));

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-13 phân quyền: khách mới và noaccess 403 VIEW, không token 401", async ({ request }) => {
    const { L2 } = await batches(request);
    const someId = L2.byAlgo["cbf-full"].id;
    const customer = await ok<{ token: string }>(
      await request.post(url("account/register"), {
        data: { name: "Khách Đánh Giá Gợi Ý", email: newEmail(), plainPassword: "matkhau123" }
      })
    );
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    for (const token of [customer.token, noaccess.token]) {
      const a = evalApi(request, token);
      await fail(await a.listRes(), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.getRes(someId), 403, MSG.forbiddenView, "FORBIDDEN");
    }
    const anon = evalApi(request, null);
    for (const res of [await anon.listRes(), await anon.getRes(someId)]) {
      expect(res.status(), res.url()).toBe(401);
    }
  });

  test("TC-14 list lô mới nhất: 5 thuật toán đúng thứ tự, params đúng khoá, trọng số cbf", async ({ request }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);
    const page = await a.list({ batch: L2.code, limit: 5 });
    expect(page.total).toBe(5);
    expect(page.page).toBe(1);
    expect(page.items).toHaveLength(5);
    expect(page.items.map((r) => r.batchCode)).toEqual(Array(5).fill(L2.code));
    expect(page.items.map((r) => r.algorithm)).toEqual([...ALGOS]);
    const ids = page.items.map((r) => r.id);
    expect(ids, "id tăng dần trong lô").toEqual([...ids].sort((x, y) => x - y));

    const userCount = page.items[0].userCount;
    expect(userCount).toBeGreaterThanOrEqual(1);
    expect(userCount).toBeLessThanOrEqual(500);
    const config = await a.config();

    for (const r of page.items) {
      const algo = r.algorithm as Algo;
      expect(r.dataset).toBe("D1-sim");
      expect(r.batchCode).toMatch(BATCH_CODE);
      expect(r.createdTime).toMatch(ISO_TIME);
      expect(r.userCount, `${algo} userCount`).toBe(userCount);
      expect(Object.keys(r.params), `${algo} khoá params đúng thứ tự §5.1`).toEqual(PARAM_KEYS[algo]);
      expect(r.params.seed).toBe(42);
      expect(r.params.phase).toBe("test");
      expect(r.params.lutCount).toBe(300);
      expect(r.params.simUserCount).toBe(500);
      expect(r.params.kValues).toEqual([5, 10, 20]);
      expect(r.params.generatorVersion).toBe(1);
      expect(r.params.catalogStart).toBe("2026-01-01T00:00:00");
      expect(typeof r.params.elapsedMs).toBe("number");
      expect(r.params.elapsedMs as number).toBeGreaterThanOrEqual(0);
    }
    const by = Object.fromEntries(page.items.map((r) => [r.algorithm, r])) as Record<Algo, EvalRun>;
    expect(by.random.params.repeats).toBe(20);
    expect(by.popular.params.popularWindow).toBe("before-t0");
    expect(by["popular-dd"].params.popularDays).toBe(config.params["popular-days"]);

    const tagW = by["cbf-tag"].params.weights as Record<string, number>;
    expect(Object.keys(tagW)).toEqual([...BLOCKS]);
    expect(tagW).toEqual({ tag: 1, color: 0, category: 0, style: 0, text: 0, creator: 0 });

    const fullW = by["cbf-full"].params.weights as Record<string, number>;
    expect(Object.keys(fullW)).toEqual([...BLOCKS]);
    for (const b of BLOCKS) {
      expect(fullW[b], `cbf-full weights.${b} = config.normalizedWeights (4 chữ số)`).toBe(
        round4(config.normalizedWeights[b])
      );
    }
    for (const algo of ["cbf-tag", "cbf-full"] as const) {
      const p = by[algo].params;
      expect(Object.keys(p.eventWeights as object)).toEqual(EVENT_KEYS);
      expect(p.eventWeights).toEqual(config.eventWeights);
      for (const [key, cfgKey] of Object.entries(CBF_CONFIG_KEYS)) {
        expect(Number(p[key]), `${algo} params.${key} = config ${cfgKey}`).toBe(Number(config.params[cfgKey]));
      }
    }
  });

  test("TC-15 metrics đủ 3 K × 8 trường, khoảng hợp lệ, kiểm tra hợp lý giữa thuật toán", async ({ request }) => {
    const { L2 } = await batches(request);
    const by = L2.byAlgo;
    for (const algo of ALGOS) {
      const m = by[algo].metrics;
      expect(Object.keys(m), `${algo} khoá metrics`).toEqual([...K_VALUES]);
      for (const k of K_VALUES) {
        const s = m[k];
        expect(Object.keys(s).sort(), `${algo}@${k} 8 trường`).toEqual([...METRIC_KEYS].sort());
        for (const key of METRIC_KEYS) {
          expect(Number.isFinite(s[key]), `${algo}@${k}.${key} hữu hạn`).toBe(true);
          expect(s[key], `${algo}@${k}.${key} làm tròn 4 chữ số`).toBeCloseTo(round4(s[key]), 9);
        }
        for (const key of ["precision", "recall", "ndcg", "hitRate", "coverage"] as const) {
          expect(s[key], `${algo}@${k}.${key} ≥ 0`).toBeGreaterThanOrEqual(0);
          expect(s[key], `${algo}@${k}.${key} ≤ 1`).toBeLessThanOrEqual(1);
        }
        expect(s.ild, `${algo}@${k}.ild`).toBeGreaterThanOrEqual(0);
        expect(s.ild, `${algo}@${k}.ild`).toBeLessThanOrEqual(6);
        expect(s.styles, `${algo}@${k}.styles`).toBeGreaterThanOrEqual(0);
        expect(s.styles, `${algo}@${k}.styles ≤ min(K, 8)`).toBeLessThanOrEqual(Math.min(Number(k), 8));
        expect(s.novelty, `${algo}@${k}.novelty`).toBeGreaterThanOrEqual(0);
      }
      for (const key of ["recall", "hitRate"] as const) {
        expect(m["10"][key], `${algo} ${key}@10 ≥ @5`).toBeGreaterThanOrEqual(m["5"][key]);
        expect(m["20"][key], `${algo} ${key}@20 ≥ @10`).toBeGreaterThanOrEqual(m["10"][key]);
      }
    }
    const at10 = (algo: Algo) => by[algo].metrics["10"];
    expect(at10("random").coverage, "coverage@10 random > popular").toBeGreaterThan(at10("popular").coverage);
    expect(at10("popular-dd").styles, "styles@10 popular-dd ≥ popular").toBeGreaterThanOrEqual(at10("popular").styles);
    expect(at10("cbf-full").ndcg, "ndcg@10 cbf-full > random").toBeGreaterThan(at10("random").ndcg);
    expect(at10("cbf-full").recall, "recall@10 cbf-full > random").toBeGreaterThan(at10("random").recall);
  });

  test("TC-16 NFR-08 chạy lại cùng hạt giống ra đúng kết quả (L1 = L2 trừ elapsedMs)", async ({ request }) => {
    const { L1, L2 } = await batches(request);
    expect(L1.code < L2.code, `L1 ${L1.code} cũ hơn L2 ${L2.code}`).toBe(true);
    for (const algo of ALGOS) {
      const a = L1.byAlgo[algo];
      const b = L2.byAlgo[algo];
      expect(b.userCount, `${algo} userCount`).toBe(a.userCount);
      expect(b.metrics, `${algo} metrics`).toEqual(a.metrics);
      expect(withoutElapsed(b.params), `${algo} params trừ elapsedMs`).toEqual(withoutElapsed(a.params));
      expect(b.dataset).toBe(a.dataset);
    }
  });

  test("TC-17 lọc theo thuật toán / lô, phân trang, chuẩn hoá limit, giá trị không có, trim", async ({ request }) => {
    const a = await adminEval(request);
    const { L1, L2 } = await batches(request);

    const full = await a.list({ algorithm: "cbf-full" });
    expect(full.items.length).toBeGreaterThan(0);
    expect(full.items.every((r) => r.algorithm === "cbf-full")).toBe(true);
    const fullL2 = await a.list({ algorithm: "cbf-full", batch: L2.code });
    expect(fullL2.total).toBe(1);
    expect(fullL2.items[0].id).toBe(L2.byAlgo["cbf-full"].id);

    const b1 = await a.list({ batch: L1.code });
    expect(b1.total).toBe(5);
    expect(b1.items.map((r) => r.batchCode)).toEqual(Array(5).fill(L1.code));
    expect(b1.items.map((r) => r.algorithm)).toEqual([...ALGOS]);

    const four = await a.list({ limit: 4 });
    const p2 = await a.list({ limit: 2, page: 2 });
    expect(p2.page).toBe(2);
    expect(p2.items.map((r) => r.id)).toEqual(four.items.slice(2, 4).map((r) => r.id));

    const big = await a.list({ limit: 500 });
    expect(big.items.length).toBeLessThanOrEqual(100);
    expect(big.items.length).toBe(Math.min(big.total, 100));

    const def = await a.list({ page: 0, limit: 0 });
    expect(def.page, "page 0 → 1").toBe(1);
    expect(def.items.length, "limit 0 → 20").toBe(Math.min(def.total, 20));

    const none = await a.list({ algorithm: "khong-co" });
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);
    const noneBatch = await a.list({ batch: "19990101-000000" });
    expect(noneBatch.total).toBe(0);
    expect(noneBatch.items).toEqual([]);

    const trimmed = await a.list({ algorithm: " cbf-full " });
    expect(trimmed.total).toBe(full.total);
    expect(trimmed.items.map((r) => r.id)).toEqual(full.items.map((r) => r.id));
  });

  test("TC-18 get: bằng đúng item của list; id không có / thiếu id → 404", async ({ request }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);
    const fromList = L2.byAlgo["cbf-full"];
    expect(await a.get(fromList.id)).toEqual(fromList);
    await fail(await a.getRes(999999), 404, MSG.notFound, "DATA_NOT_FOUND");
    await fail(await a.getRes(), 404, MSG.notFound, "DATA_NOT_FOUND");
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const card = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) });
const runsCard = (page: Page) => card(page, "Các lần chạy");
const compareCard = (page: Page) => card(page, "So sánh hai lần chạy");
const runRows = (page: Page) => runsCard(page).locator("tbody tr");
const checkboxOf = (page: Page, id: number) =>
  page.getByRole("checkbox", { name: `Chọn lần chạy #${id}`, exact: true });
const rowById = (page: Page, id: number) => runRows(page).filter({ has: checkboxOf(page, id) });
/** Hàng trong bảng có ô chứa đúng `text` (ô đầu là tên chỉ số / tham số). */
const rowByName = (table: Locator, text: string) =>
  table.locator("tbody tr").filter({ has: table.page().getByText(text, { exact: true }) });
const tableWithHeader = (scope: Locator, header: string) =>
  scope.locator("table").filter({ has: scope.page().getByRole("columnheader", { name: header, exact: true }) });

const fmt = (x: number, digits: number) =>
  new Intl.NumberFormat("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
const fmt4 = (x: number) => fmt(x, 4);
/** "+0,0412" / "-0,0031" / "0,0000" (chấp nhận cả dấu trừ U+2212). */
function signedPattern(d: number, digits: number) {
  const r = Math.round(d * 10 ** digits) / 10 ** digits;
  const body = fmt(Math.abs(r), digits).replace(/[.,]/g, (c) => `\\${c}`);
  if (r > 0) return new RegExp(`^\\+${body}$`);
  if (r < 0) return new RegExp(`^[-−]${body}$`);
  return new RegExp(`^${body}$`);
}
/** "+12,3%" → 12.3 */
const parsePct = (s: string) => Number(s.replace("−", "-").replace("%", "").replace(/\./g, "").replace(",", "."));

const metricHeaders = (k: string) => [
  `P@${k}`,
  `R@${k}`,
  `NDCG@${k}`,
  `HitRate@${k}`,
  `ILD@${k}`,
  `Phong cách / ${k}`,
  `Coverage@${k}`,
  `Novelty@${k}`
];
/** Từ lát tinh-chinh-goi-y: thêm cột "Kịch bản" sau "Thuật toán" và 2 cột LUT mới cuối bảng. */
const tableHeaders = (k: string) => [
  "Lô",
  "Thời điểm",
  "Thuật toán",
  "Kịch bản",
  "Hạt giống",
  "Người dùng",
  ...metricHeaders(k),
  `LUT mới@${k}`,
  `R LUT mới@${k}`
];

function countRequests(page: Page, method: string, path: string) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === method && r.url().includes(`/api/${path}`)) reqs.push(r);
  });
  return reqs;
}
const isApi = (path: string) => (u: string) => u.includes(`/api/${path}`);

async function openGoiY(page: Page, search?: string) {
  await page.goto(`/admin/goi-y${search ? `?${search}` : ""}`);
  // Lần đầu vite dev biên dịch route mới có thể quá 5s
  await expect(page.getByRole("heading", { level: 1, name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
}

async function headerTexts(page: Page) {
  const texts = (await runsCard(page).getByRole("columnheader").allTextContents()).map((t) => t.trim());
  return texts.slice(-tableHeaders("10").length);
}

/** Ô của cột `header` trong hàng `row` của bảng "Các lần chạy". */
async function cellOf(page: Page, row: Locator, header: string) {
  const texts = (await runsCard(page).getByRole("columnheader").allTextContents()).map((t) => t.trim());
  const idx = texts.indexOf(header);
  expect(idx, `cột "${header}" có trong bảng`).toBeGreaterThanOrEqual(0);
  return row.locator("td").nth(idx);
}

async function pickSelect(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

const searchParam = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện — thẻ Đánh giá", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-19 UI-06 bảng các lần chạy: 1 request list, cột K = 10, nhãn thuật toán, NDCG, tooltip", async ({
    authedPage: page,
    request
  }) => {
    const { total, L2 } = await latestStd(request);
    const lists = countRequests(page, "GET", "recommend/eval/list");
    await openGoiY(page);
    const listRes = page.waitForResponse((r) => isApi("recommend/eval/list")(r.url()));
    await page.getByRole("tab", { name: "Đánh giá" }).click();
    await expect(page).toHaveURL(/tab=danh-gia/);
    await listRes;

    await expect(runsCard(page)).toBeVisible();
    await expect(
      runsCard(page).getByText(
        "Mỗi dòng là một thuật toán chạy trên bộ D1 mô phỏng với một hạt giống. Chỉ số càng cao càng tốt.",
        { exact: true }
      )
    ).toBeVisible();
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    expect(await headerTexts(page)).toEqual(tableHeaders("10"));

    await expect(page.getByRole("combobox", { name: "Thuật toán" })).toHaveText("Tất cả thuật toán");
    await expect(page.getByRole("combobox", { name: "Số gợi ý" })).toHaveText("K = 10");
    await expect(page.getByText("Đã chọn 0/2", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "So sánh" })).toBeDisabled();
    await expect(runRows(page)).toHaveCount(Math.min(total, 20));
    await expect(page.getByText(`Trang 1/${Math.ceil(total / 20)}`, { exact: true })).toBeVisible();

    for (const [i, algo] of ALGOS.entries()) {
      const run = L2.byAlgo[algo];
      const row = runRows(page).nth(i);
      await expect(row.getByRole("checkbox", { name: `Chọn lần chạy #${run.id}`, exact: true })).toBeVisible();
      await expect(await cellOf(page, row, "Thuật toán")).toHaveText(algoCell(LABELS[algo]));
      await expect(await cellOf(page, row, "Lô")).toHaveText(L2.code);
      await expect(await cellOf(page, row, "Hạt giống")).toHaveText("42");
      await expect(await cellOf(page, row, "Người dùng")).toHaveText(String(run.userCount));
    }
    const m = L2.byAlgo["cbf-full"];
    const mRow = rowById(page, m.id);
    await expect(await cellOf(page, mRow, "NDCG@10")).toHaveText(fmt4(m.metrics["10"].ndcg));
    await expect(await cellOf(page, mRow, "Phong cách / 10")).toHaveText(fmt(m.metrics["10"].styles, 2));
    await expect(await cellOf(page, mRow, "Novelty@10")).toHaveText(fmt(m.metrics["10"].novelty, 2));

    await runsCard(page).getByRole("columnheader", { name: "NDCG@10" }).getByText("NDCG@10", { exact: true }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Chất lượng thứ hạng: gợi ý đúng càng ở trên càng tốt");
    await docShot(page, "01-bang-cac-lan-chay");

    expect(lists, "đúng 1 request eval/list").toHaveLength(1);
    const q = new URL(lists[0].url()).searchParams;
    expect(q.get("page")).toBe("1");
    expect(q.get("limit")).toBe("20");
  });

  test("TC-20 đổi K = 5: cột và giá trị đổi ngay, URL k=5, không gọi lại list", async ({
    authedPage: page,
    request
  }) => {
    const { L2 } = await latestStd(request);
    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    const lists = countRequests(page, "GET", "recommend/eval/list");

    await pickSelect(page, "Số gợi ý", "K = 5");
    await expect(page).toHaveURL(/[?&]k=5/);
    expect(await headerTexts(page)).toEqual(tableHeaders("5"));
    const m = L2.byAlgo["cbf-full"];
    await expect(await cellOf(page, rowById(page, m.id), "NDCG@5")).toHaveText(fmt4(m.metrics["5"].ndcg));
    await expect(await cellOf(page, rowById(page, m.id), "P@5")).toHaveText(fmt4(m.metrics["5"].precision));
    await page.waitForTimeout(500);
    expect(lists, "đổi K không gọi lại eval/list").toHaveLength(0);
  });

  test("TC-21 lọc thuật toán: request có algorithm=cbf-full&page=1, mọi dòng là M", async ({
    authedPage: page,
    request
  }) => {
    // Thẻ "Đánh giá" mặc định lọc scenario=standard (lát tinh-chinh-goi-y).
    const fullCount = (await (await adminEval(request)).list({ algorithm: "cbf-full", scenario: "standard" })).total;
    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });

    const req = page.waitForRequest(
      (r) => isApi("recommend/eval/list")(r.url()) && new URL(r.url()).searchParams.get("algorithm") === "cbf-full"
    );
    await pickSelect(page, "Thuật toán", LABELS["cbf-full"]);
    const q = new URL((await req).url()).searchParams;
    expect(q.get("page")).toBe("1");
    await expect(page).toHaveURL(/[?&]algo=cbf-full/);
    await expect(runRows(page)).toHaveCount(Math.min(fullCount, 20));
    const algoTexts = await Promise.all(
      (await runRows(page).all()).map(async (row) => (await cellOf(page, row, "Thuật toán")).textContent())
    );
    for (const t of algoTexts) expect(t?.trim()).toMatch(algoCell(LABELS["cbf-full"]));
    expect(algoTexts).toHaveLength(Math.min(fullCount, 20));
  });

  test("TC-22 so sánh B2 với M của lô L2: chênh lệch, % thay đổi, tham số khác, tải lại, đóng", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const { L2 } = await latestStd(request);
    const pop = L2.byAlgo.popular;
    const m = L2.byAlgo["cbf-full"];
    const other = L2.byAlgo.random;

    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    const compareBtn = page.getByRole("button", { name: "So sánh" });
    await checkboxOf(page, pop.id).check();
    await expect(page.getByText("Đã chọn 1/2", { exact: true })).toBeVisible();
    await expect(compareBtn).toBeDisabled();
    await checkboxOf(page, m.id).check();
    await expect(page.getByText("Đã chọn 2/2", { exact: true })).toBeVisible();
    await expect(checkboxOf(page, other.id)).toBeDisabled();
    await expect(compareBtn).toBeEnabled();

    const gets = countRequests(page, "GET", "recommend/eval/get");
    await compareBtn.click();
    await expect(page).toHaveURL(new RegExp(`[?&]a=${pop.id}(&|$)`));
    await expect(page).toHaveURL(new RegExp(`[?&]b=${m.id}(&|$)`));

    const cmp = compareCard(page);
    await expect(cmp).toBeVisible({ timeout: 15_000 });
    await expect(
      cmp.getByText(`A: #${pop.id} ${LABELS.popular} · lô ${L2.code} · hạt giống 42`, { exact: true })
    ).toBeVisible();
    await expect(
      cmp.getByText(`B: #${m.id} ${LABELS["cbf-full"]} · lô ${L2.code} · hạt giống 42`, { exact: true })
    ).toBeVisible();

    const metricsTable = tableWithHeader(cmp, "Chỉ số");
    await expect(metricsTable).toBeVisible();
    const headers = (await metricsTable.getByRole("columnheader").allTextContents()).map((t) => t.trim());
    expect(headers).toEqual(["Chỉ số", "A", "B", "Chênh lệch (B − A)", "Thay đổi"]);
    // Lát tinh-chinh-goi-y thêm 2 dòng LUT mới ở cuối bảng "Chỉ số".
    await expect(metricsTable.locator("tbody tr")).toHaveCount(11);
    const firstCells = (await metricsTable.locator("tbody tr td:first-child").allTextContents()).map((t) => t.trim());
    expect(firstCells).toEqual(["Người dùng được tính", ...metricHeaders("10"), "LUT mới@10", "R LUT mới@10"]);

    const ndcgRow = rowByName(metricsTable, "NDCG@10");
    const A = pop.metrics["10"].ndcg;
    const B = m.metrics["10"].ndcg;
    const cells = ndcgRow.locator("td");
    await expect(cells.nth(1)).toHaveText(fmt4(A));
    await expect(cells.nth(2)).toHaveText(fmt4(B));
    await expect(cells.nth(3)).toHaveText(signedPattern(B - A, 4));
    const change = (await cells.nth(4).textContent())!.trim();
    if (A === 0) {
      expect(change).toBe("—");
    } else {
      expect(change).toMatch(/^[+\-−]?\d[\d.]*,\d%$/);
      expect(Math.abs(parsePct(change) - ((B - A) / A) * 100)).toBeLessThanOrEqual(0.051);
    }
    const diffHtml = await cells.nth(3).evaluate((el) => el.outerHTML);
    if (round4(B - A) > 0) expect(diffHtml, "chênh lệch dương chữ xanh").toContain("text-emerald-600");
    if (round4(B - A) < 0) expect(diffHtml, "chênh lệch âm chữ đỏ").toContain("text-destructive");
    const usersRow = rowByName(metricsTable, "Người dùng được tính").locator("td");
    await expect(usersRow.nth(1)).toHaveText(String(pop.userCount));
    await expect(usersRow.nth(4)).toHaveText("—");

    const paramsTable = tableWithHeader(cmp, "Tham số");
    await expect(paramsTable).toBeVisible();
    const tagRow = rowByName(paramsTable, "weights.tag");
    await expect(tagRow.locator("td").nth(1)).toHaveText(/—/);
    // cbf-full của lô mới nhất dùng trọng số đã tinh chỉnh, không còn cố định 0,3.
    await expect(tagRow.locator("td").nth(2)).toHaveText(/^\d+(,\d+)?$/);
    await expect(tagRow.getByText("khác", { exact: true })).toBeVisible();
    const seedRow = rowByName(paramsTable, "seed");
    await expect(seedRow).toHaveCount(1);
    await expect(seedRow.getByText("khác", { exact: true })).toHaveCount(0);
    await expect(rowByName(paramsTable, "kValues").locator("td").nth(1)).toHaveText(/5, 10, 20/);
    await expect(rowByName(paramsTable, "elapsedMs")).toHaveCount(0);
    await expect(rowByName(paramsTable, "eventWeights.VIEW")).toHaveCount(1);
    await docShot(page, "02-so-sanh-hai-lan-chay");
    expect(gets.length, "2 request eval/get").toBe(2);

    await page.reload();
    await expect(compareCard(page)).toBeVisible({ timeout: 15_000 });
    await expect(tableWithHeader(compareCard(page), "Chỉ số")).toBeVisible();
    await expect(checkboxOf(page, pop.id)).toBeChecked();
    await expect(checkboxOf(page, m.id)).toBeChecked();

    await compareCard(page).getByRole("button", { name: "Đóng so sánh" }).click();
    await expect(compareCard(page)).toHaveCount(0);
    expect(searchParam(page, "a")).toBeNull();
    expect(searchParam(page, "b")).toBeNull();
  });

  test("TC-23 so sánh với id không có: báo không tìm thấy, không có bảng Chỉ số", async ({
    authedPage: page,
    request
  }) => {
    const { L2 } = await latestStd(request);
    await openGoiY(page, `tab=danh-gia&a=999999&b=${L2.byAlgo["cbf-full"].id}`);
    const cmp = compareCard(page);
    await expect(cmp).toBeVisible({ timeout: 15_000 });
    await expect(cmp.getByText("Không tìm thấy lần chạy đánh giá #999999", { exact: true })).toBeVisible({
      timeout: 15_000
    });
    await expect(cmp.getByRole("columnheader", { name: "Chỉ số", exact: true })).toHaveCount(0);
    await docShot(page, "03-so-sanh-khong-tim-thay");
  });

  test("TC-24 rỗng không lọc, rỗng có lọc, lỗi 5xx rồi \"Thử lại\"", async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    const empty = { code: 200, message: "OK", result: { total: 0, page: 1, items: [] } };
    await page.route("**/api/recommend/eval/list*", (route) => route.fulfill({ json: empty }));
    await openGoiY(page, "tab=danh-gia");
    await expect(page.getByText("Chưa có lần chạy đánh giá nào", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText(
        "Chạy trình đánh giá offline (profile eval) để có Precision, Recall, NDCG và độ đa dạng của từng thuật toán.",
        { exact: true }
      )
    ).toBeVisible();
    await docShot(page, "04-chua-co-lan-chay");

    await openGoiY(page, "tab=danh-gia&algo=cbf-full");
    await expect(page.getByText("Không có lần chạy nào khớp bộ lọc.", { exact: true })).toBeVisible({
      timeout: 15_000
    });
    await expect(page.getByText("Chưa có lần chạy đánh giá nào", { exact: true })).toHaveCount(0);
    await page.unroute("**/api/recommend/eval/list*");

    await page.route("**/api/recommend/eval/list*", (route) =>
      route.fulfill({ status: 500, json: { code: 500, errorCode: "INTERNAL_ERROR", message: "Lỗi máy chủ" } })
    );
    await openGoiY(page, "tab=danh-gia");
    await expect(page.getByText("Không tải được dữ liệu", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.unroute("**/api/recommend/eval/list*");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Không tải được dữ liệu", { exact: true })).toHaveCount(0);
  });
});

test.describe("giao diện — điện thoại", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-25 điện thoại: không tràn ngang, bảng cuộn trong khung, so sánh đủ 9 dòng chỉ số", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const { L2 } = await latestStd(request);
    await openGoiY(page, `tab=danh-gia&a=${L2.byAlgo.popular.id}&b=${L2.byAlgo["cbf-full"].id}`);
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    const metricsTable = tableWithHeader(compareCard(page), "Chỉ số");
    await expect(metricsTable.locator("tbody tr")).toHaveCount(11, { timeout: 15_000 });
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const scrolls = await runsCard(page)
      .locator("table")
      .first()
      .evaluate((el) => {
        for (let n = el.parentElement; n; n = n.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(n).overflowX)) return n.scrollWidth > n.clientWidth;
        }
        return false;
      });
    expect(scrolls, "bảng \"Các lần chạy\" cuộn ngang trong khung riêng").toBe(true);
    await docShot(page, "05-dien-thoai");
  });
});
