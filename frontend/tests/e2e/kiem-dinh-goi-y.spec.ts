import { readFile } from "node:fs/promises";
import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { ACCOUNTS, accountTokens, API_URL, docShot, expect, test } from "./support/fixtures";
import { newEmail } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/kiem-dinh-goi-y.md (TC-16 → TC-30; TC-01 → TC-12 là JUnit của backend, TC-13 → TC-15 Claude xem log).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/kiem-dinh-goi-y.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/kiem-dinh-goi-y.spec.ts --headed --workers=1
 *
 * Tiền điều kiện (plan §9.2): agy BE đã chạy S1, S2 (`--eval.seeds=42,7 --eval.luts=80 --eval.users=120
 * --eval.tune-trials=30`) rồi O (lệnh mặc định, 5 hạt giống). Spec tìm các lô qua `eval/batches`:
 *   O  = lô mới nhất có seeds [42, 7, 123, 2026, 4242] và lutCount 300;
 *   S2, S1 = hai lô mới nhất có seeds [42, 7] và lutCount 80 (S2 mới hơn);
 *   P1 = lô phần 1 (scenarios ["standard"], runCount 5, hasTests false);
 *   L2 = lô phần 2 `20261112-104314` nếu còn, không thì lô mới nhất có seeds [42], lutCount 300, runCount 28.
 * Spec không ghi gì vào DB.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const MSG = {
  forbiddenView: "Bạn không có quyền thực hiện thao tác này! Path: /recommend/, Action: VIEW",
  batchNotFound: "Không tìm thấy lô đánh giá"
};

const SEEDS_O = [42, 7, 123, 2026, 4242];
const L2_CODE = "20261112-104314";

const ALGOS = [
  "random",
  "popular",
  "popular-dd",
  "cbf-tag",
  "cbf-full",
  "m-mau",
  "m-the",
  "m-giam",
  "m-mmr",
  "m-kb",
  "m-tron",
  "m-mac-dinh"
] as const;
type Algo = (typeof ALGOS)[number];
const LABELS: Record<Algo, string> = {
  random: "B1 Ngẫu nhiên",
  popular: "B2 Phổ biến",
  "popular-dd": "B2-dd Phổ biến xen kẽ",
  "cbf-tag": "B3 CBF chỉ thẻ",
  "cbf-full": "M CBF đủ đặc trưng",
  "m-mau": "M-mau Bỏ khối màu",
  "m-the": "M-the Bỏ khối thẻ",
  "m-giam": "M-giam Bỏ suy giảm thời gian",
  "m-mmr": "M-mmr Bỏ MMR",
  "m-kb": "M-kb Bỏ sở thích khai báo",
  "m-tron": "M-tron Sự kiện cùng trọng số",
  "m-mac-dinh": "M-mac-dinh Tham số mặc định"
};
const SHORT: Record<Algo, string> = {
  random: "B1",
  popular: "B2",
  "popular-dd": "B2-dd",
  "cbf-tag": "B3",
  "cbf-full": "M",
  "m-mau": "M-mau",
  "m-the": "M-the",
  "m-giam": "M-giam",
  "m-mmr": "M-mmr",
  "m-kb": "M-kb",
  "m-tron": "M-tron",
  "m-mac-dinh": "M-mac-dinh"
};
const BASELINE_ALGOS: Algo[] = ["random", "popular", "popular-dd", "cbf-tag", "cbf-full"];
const VARIANTS: Algo[] = ["m-mau", "m-the", "m-giam", "m-mmr", "m-kb", "m-tron", "m-mac-dinh"];
const ABLATION_ALGOS: Algo[] = ["cbf-full", ...VARIANTS];
const COLD_ALGOS: Algo[] = ["popular", "cbf-tag", "cbf-full", "m-kb"];
const TEST_ORDER: Algo[] = ["popular", "cbf-tag", ...VARIANTS];
const COLD_N = [0, 1, 3, 5] as const;
const SCENARIOS_O = ["standard", ...COLD_N.map((n) => `cold-user-${n}`)];

const K_VALUES = ["5", "10", "20"] as const;
const METRIC_KEYS = [
  "precision",
  "recall",
  "ndcg",
  "hitRate",
  "ild",
  "styles",
  "coverage",
  "novelty",
  "newLutHit",
  "newLutRecall"
] as const;
type MetricKey = (typeof METRIC_KEYS)[number];
/** 8 cột đầu của EVAL_METRICS (Bảng 8.1 / card "So sánh với baseline"). */
const BASELINE_METRICS: { key: MetricKey; header: (k: string) => string; digits: number }[] = [
  { key: "precision", header: (k) => `P@${k}`, digits: 4 },
  { key: "recall", header: (k) => `R@${k}`, digits: 4 },
  { key: "ndcg", header: (k) => `NDCG@${k}`, digits: 4 },
  { key: "hitRate", header: (k) => `HitRate@${k}`, digits: 4 },
  { key: "ild", header: (k) => `ILD@${k}`, digits: 4 },
  { key: "styles", header: (k) => `Phong cách / ${k}`, digits: 2 },
  { key: "coverage", header: (k) => `Coverage@${k}`, digits: 4 },
  { key: "novelty", header: (k) => `Novelty@${k}`, digits: 2 }
];

const TEST_KEYS = [
  "scenario",
  "metric",
  "k",
  "algorithmA",
  "algorithmB",
  "seedCount",
  "pairCount",
  "nonZeroCount",
  "meanA",
  "meanB",
  "meanDiff",
  "ciLow",
  "ciHigh",
  "relChange",
  "wPlus",
  "z",
  "pValue",
  "pHolm",
  "conclusion",
  "params"
];
const TEST_PARAMS = {
  method: "wilcoxon-signed-rank",
  zeroMethod: "wilcox",
  tieCorrection: true,
  continuityCorrection: false,
  holmFamilySize: 9,
  alpha: 0.05,
  bootstrap: 1000,
  bootstrapSeed: 42,
  ciLevel: 0.95
};
const CONCLUSION: Record<string, string> = {
  better: "M tốt hơn",
  worse: "M kém hơn",
  "no-diff": "Không khác biệt có ý nghĩa"
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const BATCH_CODE = /^\d{8}-\d{6}$/;

// ───────────────────────── Kiểu dữ liệu ─────────────────────────

type MetricSet = Partial<Record<MetricKey, number>>;
interface EvalRun {
  id: number;
  batchCode: string;
  dataset: string;
  algorithm: string;
  scenario: string;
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
interface BatchInfo {
  batchCode: string;
  dataset: string;
  seeds: number[];
  runCount: number;
  scenarios: string[];
  lutCount: number;
  simUserCount: number;
  hasTests: boolean;
  createdTime: string;
}
interface BatchPage {
  total: number;
  page: number;
  items: BatchInfo[];
}
interface MetricStat {
  mean: number;
  std?: number;
}
interface AlgoSummary {
  algorithm: string;
  seedCount: number;
  metrics: Record<string, Partial<Record<MetricKey, MetricStat>>>;
}
interface ScenarioSummary {
  scenario: string;
  userCounts: number[];
  rows: AlgoSummary[];
}
interface EvalTest {
  scenario: string;
  metric: string;
  k: number;
  algorithmA: string;
  algorithmB: string;
  seedCount: number;
  pairCount: number;
  nonZeroCount: number;
  meanA: number;
  meanB: number;
  meanDiff: number;
  ciLow: number;
  ciHigh: number;
  relChange?: number;
  wPlus: number;
  z: number;
  pValue: number;
  pHolm: number;
  conclusion: string;
  params: Record<string, unknown>;
}
interface Summary {
  batchCode: string;
  dataset: string;
  seeds: number[];
  lutCount: number;
  simUserCount: number;
  kValues: number[];
  newLutDays?: number;
  scenarios: ScenarioSummary[];
  tests: EvalTest[];
}
interface Report {
  batchCode: string;
  fileName: string;
  markdown: string;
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

type Params = Record<string, string | number>;

/** API kiểm định; `token` null = không gửi Authorization. */
function evalApi(request: APIRequestContext, token: string | null) {
  const headers = token ? bearer(token) : {};
  const get = (path: string, params?: Params) =>
    request.get(url(`recommend/eval/${path}`), { ...(params ? { params } : {}), headers });
  return {
    listRes: (params: Params = {}) => get("list", params),
    batchesRes: (params: Params = {}) => get("batches", params),
    /** `batch` undefined = không gửi tham số. */
    summaryRes: (batch?: string) => get("summary", batch === undefined ? undefined : { batch }),
    reportRes: (batch?: string) => get("report", batch === undefined ? undefined : { batch })
  };
}

async function adminEval(request: APIRequestContext) {
  const { token } = await accountTokens(ACCOUNTS.admin);
  const a = evalApi(request, token);
  return {
    ...a,
    list: async (params: Params = {}) => ok<EvalPage>(await a.listRes(params)),
    batches: async (params: Params = {}) => ok<BatchPage>(await a.batchesRes(params)),
    summary: async (batch: string) => ok<Summary>(await a.summaryRes(batch)),
    report: async (batch: string) => ok<Report>(await a.reportRes(batch))
  };
}

/** Mọi dòng `rec_eval_run` của một lô, theo `id` tăng. */
async function runsOf(request: APIRequestContext, batch: string) {
  const a = await adminEval(request);
  const first = await a.list({ batch, page: 1, limit: 100 });
  const items = [...first.items];
  for (let p = 2; items.length < first.total; p++) {
    const next = await a.list({ batch, page: p, limit: 100 });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  expect(items).toHaveLength(first.total);
  return items;
}

/** Mọi lô (duyệt hết các trang, limit 100). */
async function allBatches(request: APIRequestContext) {
  const a = await adminEval(request);
  const first = await a.batches({ page: 1, limit: 100 });
  const items = [...first.items];
  for (let p = 2; items.length < first.total; p++) {
    const next = await a.batches({ page: p, limit: 100 });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { total: first.total, items };
}

const sameSeeds = (b: BatchInfo, seeds: number[]) => JSON.stringify(b.seeds) === JSON.stringify(seeds);

/** Các lô của §9.2. */
async function lots(request: APIRequestContext) {
  const { total, items } = await allBatches(request);
  const O = items.find((b) => sameSeeds(b, SEEDS_O) && b.lutCount === 300);
  expect(O, "cần lô O (lệnh mặc định 5 hạt giống, plan §7 mục 11)").toBeTruthy();
  const small = items.filter((b) => sameSeeds(b, [42, 7]) && b.lutCount === 80);
  expect(small.length, "cần hai lô S1, S2 (`--eval.seeds=42,7 --eval.luts=80 …`)").toBeGreaterThanOrEqual(2);
  const P1 = items.find(
    (b) => JSON.stringify(b.scenarios) === '["standard"]' && b.runCount === 5 && !b.hasTests
  );
  expect(P1, "cần một lô của phần 1 (5 dòng, chỉ standard)").toBeTruthy();
  const L2 =
    items.find((b) => b.batchCode === L2_CODE) ??
    items.find((b) => sameSeeds(b, [42]) && b.lutCount === 300 && b.runCount === 28);
  return { total, items, O: O!, S2: small[0], S1: small[1], P1: P1!, L2 };
}

// ───────────────────────── Helper số ─────────────────────────

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
function sampleStd(xs: number[]) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
/** Holm như plan §7 mục 3: sắp tăng (ổn định), max tích luỹ của min(1, (m − j + 1)·p), trả về thứ tự gốc. */
function holm(p: number[]) {
  const m = p.length;
  const order = p.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v || x.i - y.i);
  const out = new Array<number>(m);
  let running = 0;
  order.forEach(({ v, i }, j) => {
    running = Math.max(running, Math.min(1, (m - j) * v));
    out[i] = running;
  });
  return out;
}
/** Sai số cho phép khi so hai số đã làm tròn 4 chữ số. */
const TOL4 = 1e-4 + 1e-9;

/** Bỏ `elapsedMs` ở mọi cấp. */
function withoutElapsed(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutElapsed);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => k !== "elapsedMs")
        .map(([k, x]) => [k, withoutElapsed(x)])
    );
  }
  return v;
}

// Định dạng Markdown (§5.3): dấu phẩy thập phân, không phân cách hàng nghìn.
const md = (x: number, d: number) => x.toFixed(d).replace(".", ",");
const mdSigned = (x: number, d: number) => {
  const r = Number(x.toFixed(d));
  if (r > 0) return `+${md(r, d)}`;
  if (r < 0) return md(r, d);
  return md(0, d);
};
const mdPct = (x: number) => {
  const r = Number(x.toFixed(1));
  if (r > 0) return `+${md(r, 1)}%`;
  if (r < 0) return `${md(r, 1)}%`;
  return "0,0%";
};
const mdP = (p: number) => (p < 0.001 ? "< 0,001" : md(p, 3));
const mdCell = (s: MetricStat | undefined, d: number) =>
  s ? (s.std === undefined ? md(s.mean, d) : `${md(s.mean, d)} (${md(s.std, d)})`) : "—";

// Định dạng giao diện (§6.3): Intl vi-VN như formatMetricValue.
const fmt = (x: number, d: number) =>
  new Intl.NumberFormat("vi-VN", { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
const uiMeanStd = (s: MetricStat | undefined, d: number) =>
  s ? (s.std === undefined ? fmt(s.mean, d) : `${fmt(s.mean, d)} ± ${fmt(s.std, d)}`) : "—";
const uiSignedDiff = (x: number, d: number) => {
  const r = Math.round(x * 10 ** d) / 10 ** d;
  if (r > 0) return `+${fmt(r, d)}`;
  if (r < 0) return `-${fmt(Math.abs(r), d)}`;
  return fmt(0, d);
};
const uiPct = (r: number | undefined) => {
  if (r === undefined) return "—";
  const v = Math.round(r * 10) / 10;
  const body = fmt(Math.abs(v), 1);
  return v > 0 ? `+${body}%` : v < 0 ? `-${body}%` : `${body}%`;
};
/** formatSignedPercentChange(a, b) của thẻ "Đánh giá". */
const uiPctChange = (a: number, b: number) => (a === 0 ? "—" : uiPct(((b - a) / a) * 100));
const uiP = (p: number) => (p < 0.001 ? "< 0,001" : fmt(p, 3));

const scen = (s: Summary, name: string) => s.scenarios.find((x) => x.scenario === name);
const rowOf = (s: Summary, scenario: string, algo: string) =>
  scen(s, scenario)?.rows.find((r) => r.algorithm === algo);
const stat = (s: Summary, scenario: string, algo: string, k: string, key: MetricKey) =>
  rowOf(s, scenario, algo)?.metrics[k]?.[key];

/** Các dòng Markdown của một mục `## …` (không gồm tiêu đề), tới mục kế tiếp. */
function section(markdown: string, heading: string) {
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  expect(start, `có tiêu đề "${heading}"`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return end < 0 ? rest : rest.slice(0, end);
}
/** Các dòng dữ liệu của bảng trong mục (bỏ dòng tiêu đề và dòng `|---|`). */
const tableRows = (lines: string[]) => lines.filter((l) => l.startsWith("|")).slice(2);
const cells = (line: string) =>
  line
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-16 phân quyền: khách mới và noaccess 403 VIEW, không token 401", async ({ request }) => {
    const { O } = await lots(request);
    const customer = await ok<{ token: string }>(
      await request.post(url("account/register"), {
        data: { name: "Khách Kiểm Định Gợi Ý", email: newEmail(), plainPassword: "matkhau123" }
      })
    );
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    for (const token of [customer.token, noaccess.token]) {
      const a = evalApi(request, token);
      await fail(await a.batchesRes(), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.summaryRes(O.batchCode), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.reportRes(O.batchCode), 403, MSG.forbiddenView, "FORBIDDEN");
    }
    const anon = evalApi(request, null);
    for (const res of [
      await anon.batchesRes(),
      await anon.summaryRes(O.batchCode),
      await anon.reportRes(O.batchCode)
    ]) {
      expect(res.status(), res.url()).toBe(401);
    }
  });

  test("TC-17 eval/batches: thứ tự, trường của O / S1 / S2 / P1, phân trang", async ({ request }) => {
    const a = await adminEval(request);
    const { total, items, O, S1, S2, P1 } = await lots(request);

    // (1) limit=100, duyệt hết các trang.
    const codes = items.map((b) => b.batchCode);
    expect(codes, "batchCode giảm dần").toEqual([...codes].sort().reverse());
    expect(new Set(codes).size, "không trùng lô").toBe(codes.length);
    expect(total, "total = số lô").toBe(codes.length);
    for (const b of items) {
      expect(Object.keys(b).sort(), `${b.batchCode} khoá`).toEqual(
        [
          "batchCode",
          "createdTime",
          "dataset",
          "hasTests",
          "lutCount",
          "runCount",
          "scenarios",
          "seeds",
          "simUserCount"
        ].sort()
      );
      expect(b.batchCode).toMatch(BATCH_CODE);
      expect(b.createdTime).toMatch(ISO_TIME);
      expect(b.dataset).toBe("D1-sim");
    }

    expect(O.seeds).toEqual(SEEDS_O);
    expect(O.runCount).toBe(140);
    expect(O.scenarios, "O: scenarios đúng thứ tự §5.1").toEqual(SCENARIOS_O);
    expect(O.lutCount).toBe(300);
    expect(O.simUserCount).toBe(500);
    expect(O.hasTests).toBe(true);
    expect(O.batchCode, "O là lô chạy cuối (mới nhất)").toBe(codes[0]);

    expect(S2.batchCode > S1.batchCode, "S2 mới hơn S1").toBe(true);
    for (const S of [S1, S2]) {
      expect(S.seeds).toEqual([42, 7]);
      expect(S.runCount, `${S.batchCode} runCount`).toBe(56);
      expect(S.lutCount).toBe(80);
      expect(S.simUserCount).toBe(120);
      expect(S.scenarios).toEqual(SCENARIOS_O);
      expect(S.hasTests, `${S.batchCode} hasTests`).toBe(true);
    }

    expect(P1.seeds).toEqual([42]);
    expect(P1.runCount).toBe(5);
    expect(P1.scenarios).toEqual(["standard"]);
    expect(P1.hasTests).toBe(false);
    // createdTime = created_time nhỏ nhất; dataset / lutCount / simUserCount từ dòng id nhỏ nhất.
    const p1Runs = await runsOf(request, P1.batchCode);
    expect(P1.createdTime).toBe([...p1Runs.map((r) => r.createdTime)].sort()[0]);
    expect(P1.lutCount).toBe(p1Runs[0].params.lutCount);
    expect(P1.simUserCount).toBe(p1Runs[0].params.simUserCount);

    // (2) limit=1.
    const one = await a.batches({ page: 1, limit: 1 });
    expect(one.items).toHaveLength(1);
    expect(one.total).toBe(total);
    expect(one.items[0]).toEqual(items[0]);
    // (3) limit=0 → mặc định 20; page=0 → trang 1.
    const def = await a.batches({ limit: 0 });
    expect(def.items).toHaveLength(Math.min(total, 20));
    const p0 = await a.batches({ page: 0, limit: 5 });
    expect(p0.page).toBe(1);
    expect(p0.items.map((b) => b.batchCode)).toEqual(codes.slice(0, 5));
    // limit > 100 → 100.
    const big = await a.batches({ limit: 500 });
    expect(big.items.length).toBe(Math.min(total, 100));
    // (4) trang quá xa.
    const far = await a.batches({ page: 9999, limit: 20 });
    expect(far.items).toEqual([]);
    expect(far.total).toBe(total);
  });

  test("TC-18 summary của O: thứ tự, userCounts, mean / std khớp eval/list", async ({ request }) => {
    test.setTimeout(60_000);
    const a = await adminEval(request);
    const { O } = await lots(request);
    const s = await a.summary(O.batchCode);
    const runs = await runsOf(request, O.batchCode);
    expect(runs).toHaveLength(140);

    expect(s.batchCode).toBe(O.batchCode);
    expect(s.dataset).toBe("D1-sim");
    expect(s.seeds).toEqual(SEEDS_O);
    expect(s.lutCount).toBe(300);
    expect(s.simUserCount).toBe(500);
    expect(s.kValues).toEqual([5, 10, 20]);
    expect(s.newLutDays).toBe(14);
    expect(s.scenarios.map((x) => x.scenario), "thứ tự kịch bản §5.2").toEqual(SCENARIOS_O);

    for (const sc of s.scenarios) {
      const expectedAlgos = sc.scenario === "standard" ? [...ALGOS] : COLD_ALGOS;
      expect(sc.rows.map((r) => r.algorithm), `${sc.scenario} rows theo ALGORITHM_ORDER`).toEqual(expectedAlgos);
      // userCounts: userCount của dòng id nhỏ nhất (hạt giống, kịch bản), theo thứ tự seeds.
      const expectedCounts = SEEDS_O.map((seed) => {
        const first = runs.find((r) => r.scenario === sc.scenario && r.params.seed === seed);
        expect(first, `có dòng ${sc.scenario} seed ${seed}`).toBeTruthy();
        return first!.userCount;
      });
      expect(sc.userCounts, `${sc.scenario} userCounts`).toEqual(expectedCounts);

      for (const row of sc.rows) {
        const tag = `${sc.scenario}/${row.algorithm}`;
        const rs = runs.filter((r) => r.scenario === sc.scenario && r.algorithm === row.algorithm);
        expect(rs.map((r) => r.params.seed), `${tag} đủ 5 hạt giống`).toEqual(SEEDS_O);
        expect(row.seedCount, `${tag} seedCount`).toBe(5);
        expect(Object.keys(row.metrics), `${tag} K`).toEqual([...K_VALUES]);
        for (const k of K_VALUES) {
          expect(Object.keys(row.metrics[k]), `${tag}@${k} 10 trường đúng thứ tự`).toEqual([...METRIC_KEYS]);
          for (const mk of METRIC_KEYS) {
            const st = row.metrics[k][mk]!;
            const xs = rs.map((r) => r.metrics[k][mk]!);
            expect(Object.keys(st), `${tag}@${k}.${mk} khoá`).toEqual(["mean", "std"]);
            expect(Math.abs(st.mean - round4(mean(xs))), `${tag}@${k}.${mk} mean`).toBeLessThanOrEqual(TOL4);
            expect(Math.abs(st.std! - round4(sampleStd(xs))), `${tag}@${k}.${mk} std`).toBeLessThanOrEqual(TOL4);
            expect(st.mean, `${tag}@${k}.${mk} mean 4 chữ số`).toBeCloseTo(round4(st.mean), 9);
          }
        }
      }
    }
    expect(s.tests).toHaveLength(9);
  });

  test("TC-19 kiểm định của O: 9 phép so sánh, Holm, CI, kết luận", async ({ request }) => {
    const a = await adminEval(request);
    const { O } = await lots(request);
    const s = await a.summary(O.batchCode);
    const runs = await runsOf(request, O.batchCode);
    const tests = s.tests;
    expect(tests.map((t) => t.algorithmB), "thứ tự §5.5").toEqual(TEST_ORDER);

    const pairCount = scen(s, "standard")!.userCounts.reduce((x, y) => x + y, 0);
    const full = runs.filter((r) => r.scenario === "standard" && r.algorithm === "cbf-full");
    const weighted =
      full.reduce((acc, r) => acc + r.userCount * r.metrics["10"].ndcg!, 0) /
      full.reduce((acc, r) => acc + r.userCount, 0);
    const pHolm = holm(tests.map((t) => t.pValue));

    for (const [i, t] of tests.entries()) {
      const tag = `M với ${t.algorithmB}`;
      const keys = TEST_KEYS.filter((k) => k !== "relChange" || t.meanB !== 0);
      expect(Object.keys(t), `${tag} khoá đúng thứ tự §5.2`).toEqual(keys);
      expect(t.scenario).toBe("standard");
      expect(t.metric).toBe("ndcg");
      expect(t.k).toBe(10);
      expect(t.algorithmA).toBe("cbf-full");
      expect(t.seedCount).toBe(5);
      expect(t.pairCount, `${tag} pairCount = Σ userCounts standard`).toBe(pairCount);
      expect(t.nonZeroCount).toBeGreaterThanOrEqual(0);
      expect(t.nonZeroCount).toBeLessThanOrEqual(t.pairCount);
      expect(t.ciLow, `${tag} ciLow ≤ meanDiff`).toBeLessThanOrEqual(t.meanDiff + TOL4);
      expect(t.meanDiff, `${tag} meanDiff ≤ ciHigh`).toBeLessThanOrEqual(t.ciHigh + TOL4);
      expect(Math.abs(t.meanDiff - (t.meanA - t.meanB)), `${tag} meanDiff = meanA − meanB`).toBeLessThanOrEqual(
        TOL4
      );
      for (const v of [t.meanA, t.meanB, t.meanDiff, t.ciLow, t.ciHigh, t.z]) {
        expect(v, `${tag} làm tròn 4 chữ số`).toBeCloseTo(round4(v), 9);
      }
      if (t.meanB !== 0) {
        // meanA, meanB đã làm tròn 4 chữ số → sai số của tỉ lệ tính lại phụ thuộc meanB (plan ghi ± 0.1).
        const tol = 0.05 + (100 * 1e-4 * (1 + Math.abs(t.meanA / t.meanB))) / Math.abs(t.meanB);
        expect(
          Math.abs(t.relChange! - ((t.meanA - t.meanB) / t.meanB) * 100),
          `${tag} relChange`
        ).toBeLessThanOrEqual(Math.max(0.1, tol));
        expect(t.relChange!, `${tag} relChange 1 chữ số`).toBeCloseTo(Math.round(t.relChange! * 10) / 10, 9);
      }
      expect(Number.isInteger(t.wPlus * 2), `${tag} wPlus bội số 0.5`).toBe(true);
      expect(t.pValue).toBeGreaterThanOrEqual(0);
      expect(t.pValue).toBeLessThanOrEqual(1);
      expect(t.pHolm, `${tag} pHolm ≥ pValue`).toBeGreaterThanOrEqual(t.pValue);
      expect(t.pHolm).toBeLessThanOrEqual(1);
      const relErr = Math.abs(t.pHolm - pHolm[i]) / Math.max(pHolm[i], Number.MIN_VALUE);
      expect(relErr, `${tag} pHolm khớp Holm tính lại (${pHolm[i]})`).toBeLessThanOrEqual(1e-9);
      const expected = t.pHolm < 0.05 ? (t.z > 0 ? "better" : t.z < 0 ? "worse" : "no-diff") : "no-diff";
      expect(t.conclusion, `${tag} conclusion`).toBe(expected);
      expect(Math.abs(t.meanA - weighted), `${tag} meanA ≈ TB có trọng số userCount`).toBeLessThanOrEqual(1e-3);
      expect(t.params, `${tag} params`).toEqual(TEST_PARAMS);
      expect(Object.keys(t.params), `${tag} params đúng thứ tự`).toEqual(Object.keys(TEST_PARAMS));
      // Không kiểm hướng kết luận: chỉ ghi số đo cho báo cáo.
      test.info().annotations.push({
        type: tag,
        description: `diff ${t.meanDiff} [${t.ciLow}; ${t.ciHigh}] rel ${t.relChange}% pHolm ${t.pHolm} → ${t.conclusion}`
      });
    }
  });

  test("TC-20 hạt giống 42 của O trùng lô phần 2 L2 (số liệu cũ không đổi)", async ({ request }) => {
    const { O, L2 } = await lots(request);
    expect(L2, `cần lô phần 2 (${L2_CODE} hoặc seeds [42], 300 LUT, 28 dòng)`).toBeTruthy();
    const o42 = (await runsOf(request, O.batchCode)).filter((r) => r.params.seed === 42);
    const l2 = await runsOf(request, L2!.batchCode);
    expect(o42).toHaveLength(28);
    expect(l2).toHaveLength(28);
    const key = (r: EvalRun) => `${r.scenario}|${r.algorithm}`;
    expect(o42.map(key), "cùng 28 (kịch bản, thuật toán) đúng thứ tự").toEqual(l2.map(key));
    for (const [i, x] of l2.entries()) {
      const y = o42[i];
      expect(y.userCount, `${key(x)} userCount`).toBe(x.userCount);
      expect(y.metrics, `${key(x)} metrics`).toEqual(x.metrics);
      expect(withoutElapsed(y.params), `${key(x)} params trừ elapsedMs`).toEqual(withoutElapsed(x.params));
    }
  });

  test("TC-21 NFR-08: S1 và S2 cho đúng một kết quả", async ({ request }) => {
    const a = await adminEval(request);
    const { S1, S2 } = await lots(request);
    const [r1, r2] = [await runsOf(request, S1.batchCode), await runsOf(request, S2.batchCode)];
    expect(r1).toHaveLength(56);
    expect(r2).toHaveLength(56);
    for (const [i, x] of r1.entries()) {
      const y = r2[i];
      const tag = `#${i} ${x.params.seed}|${x.scenario}|${x.algorithm}`;
      expect([y.params.seed, y.scenario, y.algorithm], tag).toEqual([x.params.seed, x.scenario, x.algorithm]);
      expect(y.userCount, tag).toBe(x.userCount);
      expect(y.metrics, `${tag} metrics`).toEqual(x.metrics);
      expect(withoutElapsed(y.params), `${tag} params`).toEqual(withoutElapsed(x.params));
    }

    const [s1, s2] = [await a.summary(S1.batchCode), await a.summary(S2.batchCode)];
    expect(s1.tests).toHaveLength(9);
    const strip = (s: Summary) => ({ ...s, batchCode: undefined });
    expect(strip(s2), "summary giống hệt (trừ batchCode)").toEqual(strip(s1));
    expect(s2.tests, "9 test giống hệt mọi trường").toEqual(s1.tests);

    const [m1, m2] = [await a.report(S1.batchCode), await a.report(S2.batchCode)];
    expect(m2.markdown, "markdown S2 = S1 sau khi thay mã lô").toBe(m1.markdown.split(S1.batchCode).join(S2.batchCode));
  });

  test("TC-22 report: bố cục, Bảng 8.2 khớp tests, ô NDCG của M, lô một hạt giống", async ({ request }) => {
    const a = await adminEval(request);
    const { O, P1 } = await lots(request);
    const s = await a.summary(O.batchCode);
    const r = await a.report(O.batchCode);
    expect(r.batchCode).toBe(O.batchCode);
    expect(r.fileName).toBe(`ket-qua-danh-gia-${O.batchCode}.md`);
    const text = r.markdown;
    expect(text.endsWith("\n") && !text.endsWith("\n\n"), "kết thúc bằng đúng một \\n").toBe(true);
    expect(text.includes("\r"), "xuống dòng \\n").toBe(false);
    const lines = text.split("\n");
    expect(lines[0]).toBe(`# Kết quả đánh giá gợi ý · lô ${O.batchCode}`);
    expect(lines).toContain(
      "D1-sim · 300 LUT · 500 người mô phỏng · 5 hạt giống (42, 7, 123, 2026, 4242) · K = 10"
    );
    expect(lines).toContain("Số liệu là trung bình trên các hạt giống, độ lệch chuẩn trong ngoặc.");
    expect(lines.filter((l) => l.startsWith("## ")), "6 tiêu đề đúng thứ tự").toEqual([
      "## Bảng 8.1. So sánh với baseline (K = 10)",
      "## Bảng 8.2. Kiểm định (NDCG@10)",
      "## Bảng 8.3. Bỏ bớt thành phần (K = 10)",
      "## Bảng 8.4. Người mới (NDCG@10 theo số sự kiện n)",
      "## Bảng 8.5. LUT mới (K = 10)",
      "## Tinh chỉnh theo hạt giống"
    ]);

    // Bảng 8.1: 5 baseline, ô NDCG@10 của M = mean (std) của summary.
    const b81 = section(text, "## Bảng 8.1. So sánh với baseline (K = 10)");
    const rows81 = tableRows(b81);
    expect(rows81.map((l) => cells(l)[0])).toEqual(BASELINE_ALGOS.map((x) => LABELS[x]));
    const mRow = cells(rows81.find((l) => cells(l)[0] === LABELS["cbf-full"])!);
    expect(mRow[3], "ô NDCG@10 của M").toBe(mdCell(stat(s, "standard", "cbf-full", "10", "ndcg"), 4));
    expect(mRow[6], "ô Phong cách của M (2 chữ số)").toBe(mdCell(stat(s, "standard", "cbf-full", "10", "styles"), 2));
    expect(b81).toContain(`Người được tính mỗi hạt giống: ${scen(s, "standard")!.userCounts.join(", ")}.`);

    // Bảng 8.2: 9 dòng theo tests.
    const b82 = section(text, "## Bảng 8.2. Kiểm định (NDCG@10)");
    const t0 = s.tests[0];
    expect(b82).toContain(
      `Wilcoxon có dấu theo cặp trên ${t0.pairCount} cặp (hạt giống, người dùng), hiệu chỉnh Holm cho 9 phép so sánh, mức ý nghĩa 0,05; khoảng tin cậy 95% bằng bootstrap 1000 lần.`
    );
    const rows82 = tableRows(b82);
    expect(rows82).toHaveLength(9);
    for (const [i, t] of s.tests.entries()) {
      const expected = [
        `M với ${SHORT[t.algorithmB as Algo]}`,
        mdSigned(t.meanDiff, 4),
        `[${mdSigned(t.ciLow, 4)}; ${mdSigned(t.ciHigh, 4)}]`,
        t.relChange === undefined ? "—" : mdPct(t.relChange),
        mdP(t.pHolm),
        CONCLUSION[t.conclusion]
      ];
      expect(cells(rows82[i]), `Bảng 8.2 dòng ${i + 1}`).toEqual(expected);
    }

    // Bảng 8.3: M + 7 biến thể, p từ test.
    const rows83 = tableRows(section(text, "## Bảng 8.3. Bỏ bớt thành phần (K = 10)"));
    expect(rows83.map((l) => cells(l)[0])).toEqual(ABLATION_ALGOS.map((x) => SHORT[x]));
    expect(cells(rows83[0]).slice(2)).toEqual(["—", mdCell(stat(s, "standard", "cbf-full", "10", "ild"), 4), "—"]);
    const mau = cells(rows83[1]);
    const mauTest = s.tests.find((t) => t.algorithmB === "m-mau")!;
    expect(mau[4], "p (Holm) của M-mau").toBe(mdP(mauTest.pHolm));

    // Bảng 8.4: 4 cột n, 4 dòng nhãn ngắn.
    const b84 = section(text, "## Bảng 8.4. Người mới (NDCG@10 theo số sự kiện n)");
    const head84 = cells(b84.find((l) => l.startsWith("|"))!);
    expect(head84).toEqual(["Thuật toán", "n = 0", "n = 1", "n = 3", "n = 5"]);
    expect(tableRows(b84).map((l) => cells(l)[0])).toEqual(COLD_ALGOS.map((x) => SHORT[x]));

    // Bảng 8.5.
    const rows85 = tableRows(section(text, "## Bảng 8.5. LUT mới (K = 10)"));
    expect(rows85.map((l) => cells(l)[0])).toEqual(BASELINE_ALGOS.map((x) => LABELS[x]));

    // Tinh chỉnh theo hạt giống: 5 dòng theo seeds.
    const tune = tableRows(section(text, "## Tinh chỉnh theo hạt giống"));
    expect(tune.map((l) => cells(l)[0])).toEqual(SEEDS_O.map(String));
    for (const l of tune) expect(cells(l), "13 cột").toHaveLength(13);

    // P1: một hạt giống, chỉ Bảng 8.1.
    const p = await a.report(P1.batchCode);
    expect(p.fileName).toBe(`ket-qua-danh-gia-${P1.batchCode}.md`);
    const pl = p.markdown.split("\n");
    expect(pl).toContain("Lô chỉ có 1 hạt giống nên không có độ lệch chuẩn.");
    expect(pl.filter((l) => l.startsWith("## "))).toEqual(["## Bảng 8.1. So sánh với baseline (K = 10)"]);
    expect(p.markdown.endsWith("\n") && !p.markdown.endsWith("\n\n")).toBe(true);
  });

  test("TC-23 lỗi 404 và trim batch", async ({ request }) => {
    const a = await adminEval(request);
    const { O } = await lots(request);
    await fail(await a.summaryRes("khong-co"), 404, MSG.batchNotFound, "DATA_NOT_FOUND");
    await fail(await a.summaryRes(), 404, MSG.batchNotFound, "DATA_NOT_FOUND");
    await fail(await a.summaryRes("  "), 404, MSG.batchNotFound, "DATA_NOT_FOUND");
    await fail(await a.reportRes("khong-co"), 404, MSG.batchNotFound, "DATA_NOT_FOUND");
    await fail(await a.reportRes(), 404, MSG.batchNotFound, "DATA_NOT_FOUND");
    expect(await a.summary(` ${O.batchCode} `)).toEqual(await a.summary(O.batchCode));
    expect((await a.report(` ${O.batchCode} `)).fileName).toBe(`ket-qua-danh-gia-${O.batchCode}.md`);
  });
});

// ───────────────────────── Helper giao diện ─────────────────────────

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CARD_TITLES = ["So sánh với baseline", "Kiểm định thống kê", "Bỏ bớt thành phần", "Người mới", "LUT mới"];
const card = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({
    has: page.locator('[data-slot="card-title"]').filter({ hasText: new RegExp(`^${esc(title)}$`) })
  });
const tableIn = (scope: Locator) => scope.locator("table").first();

async function headersOf(table: Locator) {
  return (await table.getByRole("columnheader").allTextContents()).map((t) => t.trim());
}
/** Bảng dạng chữ: mỗi dòng tbody là mảng text của các ô. */
async function bodyOf(table: Locator) {
  const rows = await table.locator("tbody tr").all();
  return Promise.all(rows.map(async (r) => (await r.locator("td").allTextContents()).map((t) => t.trim())));
}

const isApi = (path: string) => (u: string) => u.includes(`/api/${path}`);
function countRequests(page: Page, path: string) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === "GET" && isApi(path)(r.url())) reqs.push(r);
  });
  return reqs;
}
const BATCHES = "recommend/eval/batches";
const SUMMARY = "recommend/eval/summary";
const REPORT = "recommend/eval/report";

async function openGoiY(page: Page, search?: string) {
  await page.goto(`/admin/goi-y${search ? `?${search}` : ""}`);
  await expect(page.getByRole("heading", { level: 1, name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
}

async function waitCards(page: Page) {
  await expect(card(page, "So sánh với baseline")).toBeVisible({ timeout: 30_000 });
}

async function pickSelect(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

const searchParam = (page: Page, k: string) => new URL(page.url()).searchParams.get(k);
const batchLabel = (b: BatchInfo) =>
  `${b.batchCode} · ${b.seeds.length} hạt giống${b.hasTests ? " · có kiểm định" : ""}`;
function subLine(s: Summary) {
  const base = `${s.dataset} · ${s.lutCount} LUT · ${s.simUserCount} người mô phỏng · hạt giống ${s.seeds.join(", ")}`;
  return s.seeds.length >= 2
    ? `${base} · trung bình ± độ lệch chuẩn qua ${s.seeds.length} hạt giống`
    : `${base} · 1 hạt giống, chưa có độ lệch chuẩn`;
}

/** Kiểm cả bảng "So sánh với baseline" theo K. */
async function expectBaseline(page: Page, s: Summary, k: string) {
  const c = card(page, "So sánh với baseline");
  const table = tableIn(c);
  expect(await headersOf(table)).toEqual(["Thuật toán", ...BASELINE_METRICS.map((m) => m.header(k))]);
  const algos = BASELINE_ALGOS.filter((x) => rowOf(s, "standard", x));
  const expected = algos.map((x) => [
    LABELS[x],
    ...BASELINE_METRICS.map((m) => uiMeanStd(stat(s, "standard", x, k, m.key), m.digits))
  ]);
  await expect.poll(() => bodyOf(table), { message: `bảng baseline K = ${k}` }).toEqual(expected);
}

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện — thẻ Tổng hợp", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-24 mở thẻ Tổng hợp: tự chọn O, dòng phụ, 5 card, bảng baseline", async ({ authedPage: page, request }) => {
    test.setTimeout(60_000);
    const { O } = await lots(request);
    const s = await (await adminEval(request)).summary(O.batchCode);
    const batchReqs = countRequests(page, BATCHES);
    const summaryReqs = countRequests(page, SUMMARY);

    await openGoiY(page);
    await page.getByRole("tab", { name: "Tổng hợp" }).click();
    await expect(page).toHaveURL(/[?&]tab=tong-hop/);
    await waitCards(page);
    expect(searchParam(page, "batch"), "URL không tự thêm batch").toBeNull();

    await expect(page.getByRole("combobox", { name: "Lô đánh giá" })).toHaveText(batchLabel(O));
    await expect(page.getByRole("combobox", { name: "Số gợi ý" })).toHaveText("K = 10");
    await expect(page.getByText(subLine(s), { exact: true })).toBeVisible();
    expect(subLine(s)).toBe(
      "D1-sim · 300 LUT · 500 người mô phỏng · hạt giống 42, 7, 123, 2026, 4242 · trung bình ± độ lệch chuẩn qua 5 hạt giống"
    );
    await expect(page.getByRole("button", { name: "Sao chép Markdown" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tải .md" })).toBeVisible();

    const titles = (await page.locator('[data-slot="card-title"]').allTextContents()).map((t) => t.trim());
    expect(titles.filter((t) => CARD_TITLES.includes(t)), "5 card đúng thứ tự §6.3").toEqual(CARD_TITLES);

    const c1 = card(page, "So sánh với baseline");
    await expect(
      c1.getByText(
        `Kịch bản chính, K = 10. Người được tính mỗi hạt giống: ${scen(s, "standard")!.userCounts.join(", ")}.`,
        { exact: true }
      )
    ).toBeVisible();
    await expectBaseline(page, s, "10");
    const mCell = uiMeanStd(stat(s, "standard", "cbf-full", "10", "ndcg"), 4);
    expect(mCell).toMatch(/^\d+,\d{4} ± \d+,\d{4}$/);
    await docShot(page, "01-tong-hop");

    expect(batchReqs, "đúng 1 request eval/batches").toHaveLength(1);
    const q = new URL(batchReqs[0].url()).searchParams;
    expect(q.get("page")).toBe("1");
    expect(q.get("limit")).toBe("50");
    expect(summaryReqs, "đúng 1 request eval/summary").toHaveLength(1);
    expect(new URL(summaryReqs[0].url()).searchParams.get("batch")).toBe(O.batchCode);
  });

  test("TC-25 card Kiểm định thống kê: mô tả, 9 dòng, badge, tooltip p (Holm)", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const { O } = await lots(request);
    const s = await (await adminEval(request)).summary(O.batchCode);
    await openGoiY(page, "tab=tong-hop");
    await waitCards(page);

    const c = card(page, "Kiểm định thống kê");
    const t0 = s.tests[0];
    await expect(
      c.getByText(
        `NDCG@10, Wilcoxon có dấu theo cặp trên ${t0.pairCount} cặp (hạt giống, người dùng), hiệu chỉnh Holm cho 9 phép so sánh, mức ý nghĩa 0,05. Khoảng tin cậy 95% bằng bootstrap 1000 lần.`,
        { exact: true }
      )
    ).toBeVisible();
    const table = tableIn(c);
    expect(await headersOf(table)).toEqual([
      "So sánh",
      "Chênh lệch trung bình",
      "Khoảng tin cậy 95%",
      "Thay đổi tương đối",
      "p (Holm)",
      "Kết luận"
    ]);
    const expected = s.tests.map((t) => [
      `M với ${LABELS[t.algorithmB as Algo]}`,
      uiSignedDiff(t.meanDiff, 4),
      `[${uiSignedDiff(t.ciLow, 4)}; ${uiSignedDiff(t.ciHigh, 4)}]`,
      uiPct(t.relChange),
      uiP(t.pHolm),
      CONCLUSION[t.conclusion]
    ]);
    expect(expected.map((r) => r[0])).toEqual(TEST_ORDER.map((x) => `M với ${LABELS[x]}`));
    expect(await bodyOf(table)).toEqual(expected);
    for (const [i, t] of s.tests.entries()) {
      const badge = table.locator("tbody tr").nth(i).locator('[data-slot="badge"]');
      await expect(badge, `dòng ${i + 1} badge`).toHaveText(CONCLUSION[t.conclusion]);
    }

    await table.getByRole("columnheader", { name: "p (Holm)" }).getByText("p (Holm)", { exact: true }).hover();
    await expect(page.getByRole("tooltip")).toContainText(
      "Giá trị p của kiểm định Wilcoxon sau hiệu chỉnh Holm; nhỏ hơn mức ý nghĩa thì chênh lệch có ý nghĩa thống kê"
    );
    await c.scrollIntoViewIfNeeded();
    await docShot(page, "02-kiem-dinh");
  });

  test("TC-26 ba card còn lại và đổi K = 5 không gọi lại summary", async ({ authedPage: page, request }) => {
    test.setTimeout(90_000);
    const { O } = await lots(request);
    const s = await (await adminEval(request)).summary(O.batchCode);
    const testOf = (algo: string) => s.tests.find((t) => t.algorithmB === algo);

    await openGoiY(page, "tab=tong-hop");
    await waitCards(page);

    const ablation = async (k: string) => {
      const c = card(page, "Bỏ bớt thành phần");
      await expect(
        c.getByText(
          `Kịch bản chính, K = ${k}. Thay đổi tính trên NDCG trung bình so với M; p lấy từ kiểm định NDCG@10.`,
          { exact: true }
        )
      ).toBeVisible();
      const table = tableIn(c);
      expect(await headersOf(table)).toEqual(["Biến thể", `NDCG@${k}`, "Thay đổi so với M", `ILD@${k}`, "p (Holm)"]);
      const mMean = stat(s, "standard", "cbf-full", k, "ndcg")!.mean;
      const expected = ABLATION_ALGOS.map((x) => {
        const nd = stat(s, "standard", x, k, "ndcg");
        const t = testOf(x);
        return [
          LABELS[x],
          uiMeanStd(nd, 4),
          x === "cbf-full" ? "—" : uiPctChange(mMean, nd!.mean),
          uiMeanStd(stat(s, "standard", x, k, "ild"), 4),
          x === "cbf-full" || !t ? "—" : uiP(t.pHolm)
        ];
      });
      await expect.poll(() => bodyOf(table), { message: `Bỏ bớt thành phần K = ${k}` }).toEqual(expected);
    };

    const cold = async (k: string) => {
      const c = card(page, "Người mới");
      await expect(
        c.getByText(
          `NDCG@${k} khi người dùng chỉ có sở thích khai báo và n sự kiện đầu tiên. Người có khai báo được tính mỗi hạt giống: ${scen(s, "cold-user-0")!.userCounts.join(", ")}.`,
          { exact: true }
        )
      ).toBeVisible();
      const table = tableIn(c);
      expect(await headersOf(table)).toEqual(["Thuật toán", ...COLD_N.map((n) => `n = ${n}`)]);
      const expected = COLD_ALGOS.map((x) => [
        LABELS[x],
        ...COLD_N.map((n) => uiMeanStd(stat(s, `cold-user-${n}`, x, k, "ndcg"), 4))
      ]);
      await expect.poll(() => bodyOf(table), { message: `Người mới K = ${k}` }).toEqual(expected);
    };

    const newLut = async (k: string) => {
      const c = card(page, "LUT mới");
      await expect(
        c.getByText(`Kịch bản chính, K = ${k}. LUT mới là LUT xuất bản trong 14 ngày trước t0.`, { exact: true })
      ).toBeVisible();
      const table = tableIn(c);
      expect(await headersOf(table)).toEqual(["Thuật toán", "Tỉ lệ danh sách có LUT mới", `Recall@${k} trên LUT mới`]);
      const expected = BASELINE_ALGOS.map((x) => [
        LABELS[x],
        uiMeanStd(stat(s, "standard", x, k, "newLutHit"), 4),
        uiMeanStd(stat(s, "standard", x, k, "newLutRecall"), 4)
      ]);
      await expect.poll(() => bodyOf(table), { message: `LUT mới K = ${k}` }).toEqual(expected);
    };

    await ablation("10");
    await cold("10");
    await newLut("10");
    await card(page, "Bỏ bớt thành phần").scrollIntoViewIfNeeded();
    await docShot(page, "03-bo-bot-thanh-phan");
    await card(page, "LUT mới").scrollIntoViewIfNeeded();
    await docShot(page, "04-nguoi-moi-lut-moi");

    const testsBefore = await bodyOf(tableIn(card(page, "Kiểm định thống kê")));
    const summaryReqs = countRequests(page, SUMMARY);
    await pickSelect(page, "Số gợi ý", "K = 5");
    await expect(page).toHaveURL(/[?&]k=5/);
    await expect(page.getByRole("combobox", { name: "Số gợi ý" })).toHaveText("K = 5");
    await expectBaseline(page, s, "5");
    await ablation("5");
    await cold("5");
    await newLut("5");
    expect(await bodyOf(tableIn(card(page, "Kiểm định thống kê"))), "card kiểm định không đổi theo K").toEqual(
      testsBefore
    );
    await expect(card(page, "Kiểm định thống kê").getByText(/^NDCG@10, Wilcoxon/)).toBeVisible();
    expect(summaryReqs, "đổi K không gọi lại summary").toHaveLength(0);
  });

  test("TC-27 đổi lô: S1 rồi P1; mở link có batch và k", async ({ authedPage: page, request }) => {
    test.setTimeout(90_000);
    const { S1, P1 } = await lots(request);
    const a = await adminEval(request);
    const s1 = await a.summary(S1.batchCode);
    const p1 = await a.summary(P1.batchCode);

    await openGoiY(page, "tab=tong-hop");
    await waitCards(page);

    const req1 = page.waitForRequest(
      (r) => isApi(SUMMARY)(r.url()) && new URL(r.url()).searchParams.get("batch") === S1.batchCode
    );
    await pickSelect(page, "Lô đánh giá", batchLabel(S1));
    await req1;
    await expect(page).toHaveURL(new RegExp(`[?&]batch=${S1.batchCode}`));
    await expect(page.getByText(subLine(s1), { exact: true })).toBeVisible({ timeout: 15_000 });
    expect(subLine(s1)).toContain("hạt giống 42, 7");
    await expectBaseline(page, s1, "10");
    expect(uiMeanStd(stat(s1, "standard", "cbf-full", "10", "ndcg"), 4)).toContain("±");

    const req2 = page.waitForRequest(
      (r) => isApi(SUMMARY)(r.url()) && new URL(r.url()).searchParams.get("batch") === P1.batchCode
    );
    await pickSelect(page, "Lô đánh giá", batchLabel(P1));
    await req2;
    await expect(page).toHaveURL(new RegExp(`[?&]batch=${P1.batchCode}`));
    await expect(page.getByText(subLine(p1), { exact: true })).toBeVisible({ timeout: 15_000 });
    expect(subLine(p1).endsWith("· 1 hạt giống, chưa có độ lệch chuẩn")).toBe(true);
    await expectBaseline(page, p1, "10");
    const baselineText = (await bodyOf(tableIn(card(page, "So sánh với baseline")))).flat().join(" ");
    expect(baselineText, "lô 1 hạt giống không có ±").not.toContain("±");
    await expect(page.getByText("Lô này chưa có kiểm định thống kê.", { exact: true })).toBeVisible();
    await expect(page.getByText("Lô này không có biến thể bỏ bớt.", { exact: true })).toBeVisible();
    await expect(page.getByText("Lô này không có kịch bản người mới.", { exact: true })).toBeVisible();
    const lut = await bodyOf(tableIn(card(page, "LUT mới")));
    expect(lut.length).toBeGreaterThan(0);
    for (const row of lut) expect(row.slice(1), `LUT mới ${row[0]} toàn "—"`).toEqual(["—", "—"]);
    await docShot(page, "05-lo-mot-hat-giong");

    // A4: link có batch và k.
    await openGoiY(page, `tab=tong-hop&batch=${S1.batchCode}&k=20`);
    await waitCards(page);
    await expect(page.getByRole("combobox", { name: "Lô đánh giá" })).toHaveText(batchLabel(S1));
    await expect(page.getByRole("combobox", { name: "Số gợi ý" })).toHaveText("K = 20");
    await expectBaseline(page, s1, "20");
  });

  test.describe("clipboard", () => {
    test.use({ permissions: ["clipboard-read", "clipboard-write"] });

    test("TC-28 sao chép và tải Markdown đúng nội dung eval/report", async ({ authedPage: page, request }) => {
      test.setTimeout(60_000);
      const { O } = await lots(request);
      const report = await (await adminEval(request)).report(O.batchCode);
      await openGoiY(page, "tab=tong-hop");
      await waitCards(page);

      const reportRes = page.waitForResponse((r) => isApi(REPORT)(r.url()));
      await page.getByRole("button", { name: "Sao chép Markdown" }).click();
      expect(new URL((await reportRes).url()).searchParams.get("batch")).toBe(O.batchCode);
      await expect(page.getByText("Đã sao chép bảng Markdown", { exact: true })).toBeVisible({ timeout: 15_000 });
      // Chrome trên Windows đổi "\n" thành "\r\n" khi ghi clipboard, nên chuẩn hoá trước khi so.
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      expect(clip.replace(/\r\n/g, "\n"), "clipboard = markdown của eval/report").toBe(report.markdown);
      await docShot(page, "06-da-sao-chep");

      const downloadEvt = page.waitForEvent("download");
      await page.getByRole("button", { name: "Tải .md" }).click();
      const download = await downloadEvt;
      expect(download.suggestedFilename()).toBe(`ket-qua-danh-gia-${O.batchCode}.md`);
      const content = await readFile((await download.path())!, "utf-8");
      expect(content, "file tải = markdown của eval/report").toBe(report.markdown);
    });
  });

  test("TC-29 lô không có, chưa có lô, lỗi 500, report lỗi", async ({ authedPage: page, request }) => {
    test.setTimeout(120_000);
    const { O } = await lots(request);

    // (a) batch không có.
    await openGoiY(page, "tab=tong-hop&batch=khong-co");
    await expect(page.getByText("Không tìm thấy lô đánh giá", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Lô khong-co không có trong dữ liệu đánh giá.", { exact: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Lô đánh giá" }), "thanh công cụ vẫn hiện").toBeVisible();
    await docShot(page, "07-khong-tim-thay-lo");
    await page.getByRole("button", { name: "Xem lô mới nhất" }).click();
    await waitCards(page);
    expect(searchParam(page, "batch"), "bỏ batch khỏi URL").toBeNull();
    await expect(page.getByRole("combobox", { name: "Lô đánh giá" })).toHaveText(batchLabel(O));

    // (b) chưa có lô nào.
    const empty = { code: 200, message: "OK", result: { total: 0, page: 1, items: [] } };
    await page.route("**/api/recommend/eval/batches*", (route) => route.fulfill({ json: empty }));
    await openGoiY(page, "tab=tong-hop");
    await expect(page.getByText("Chưa có lô đánh giá nào", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByText(
        "Chạy trình đánh giá offline (profile eval) để có bảng tổng hợp và kiểm định thống kê.",
        { exact: true }
      )
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Lô đánh giá" })).toHaveCount(0);
    await docShot(page, "08-chua-co-lo");
    await page.unroute("**/api/recommend/eval/batches*");

    // (c) summary 500 → Thử lại.
    const err = { path: "/recommend/eval/summary", code: 500, errorCode: "INTERNAL", message: "Lỗi" };
    await page.route("**/api/recommend/eval/summary*", (route) => route.fulfill({ status: 500, json: err }));
    await openGoiY(page, "tab=tong-hop");
    await expect(page.getByText("Không tải được dữ liệu", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.unroute("**/api/recommend/eval/summary*");
    await page.getByRole("button", { name: "Thử lại" }).click();
    await waitCards(page);
    const titles = (await page.locator('[data-slot="card-title"]').allTextContents()).map((t) => t.trim());
    expect(titles.filter((t) => CARD_TITLES.includes(t))).toEqual(CARD_TITLES);

    // (d) report 500 → toast lỗi khi sao chép và khi tải.
    await page.route("**/api/recommend/eval/report*", (route) =>
      route.fulfill({ status: 500, json: { ...err, path: "/recommend/eval/report" } })
    );
    await page.getByRole("button", { name: "Sao chép Markdown" }).click();
    await expect(page.getByText("Không sao chép được bảng Markdown", { exact: true })).toBeVisible({
      timeout: 30_000
    });
    await page.getByRole("button", { name: "Tải .md" }).click();
    await expect(page.getByText("Không tải được bảng Markdown", { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.unroute("**/api/recommend/eval/report*");
  });
});

test.describe("giao diện — điện thoại", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-30 điện thoại: không tràn ngang, bảng cuộn trong khung, thanh công cụ hiện đủ", async ({
    authedPage: page
  }) => {
    test.setTimeout(60_000);
    await openGoiY(page, "tab=tong-hop");
    await waitCards(page);
    expect(await findHorizontalOverflow(page)).toEqual([]);
    const controls = [
      page.getByRole("combobox", { name: "Lô đánh giá" }),
      page.getByRole("combobox", { name: "Số gợi ý" }),
      page.getByRole("button", { name: "Sao chép Markdown" }),
      page.getByRole("button", { name: "Tải .md" })
    ];
    for (const c of controls) {
      await c.scrollIntoViewIfNeeded();
      const box = await c.boundingBox();
      expect(box, "điều khiển hiện").not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    }
    const scrolls = await tableIn(card(page, "So sánh với baseline")).evaluate((el) => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(n).overflowX)) return n.scrollWidth > n.clientWidth;
      }
      return false;
    });
    expect(scrolls, 'bảng "So sánh với baseline" cuộn ngang trong khung riêng').toBe(true);
    await docShot(page, "09-dien-thoai");
  });
});
