import type { APIRequestContext, APIResponse, Locator, Page, Request } from "@playwright/test";
import { ACCOUNTS, accountTokens, API_URL, docShot, expect, test } from "./support/fixtures";
import { newEmail } from "./support/shop";
import { findHorizontalOverflow } from "./support/ui-audit";

/**
 * Nghiệm thu plan/tinh-chinh-goi-y.md (TC-16 → TC-28; TC-01 → TC-12 là JUnit của backend, TC-13 → TC-15 Claude chạy tay).
 *   Chỉ API:  E2E_SKIP_WEBSERVER=1 pnpm test:e2e tests/e2e/tinh-chinh-goi-y.spec.ts -g "API" --reporter=line
 *   Có UI:    E2E_SLOWMO=400 pnpm test:e2e tests/e2e/tinh-chinh-goi-y.spec.ts --headed --workers=1
 *
 * Tiền điều kiện (plan §9.2): đã chạy HAI lần lệnh mặc định (tune, exclude-seen, 2 kịch bản):
 *   java -jar backend/app/target/aeoc-backend.jar --spring.profiles.active=local,eval --eval.seeds=42
 * L2 = lô mới nhất có `m-mac-dinh`, L1 = lô liền trước (tìm qua eval/list?algorithm=m-mac-dinh&scenario=standard).
 * Vẫn còn lô của phần 1 (dòng có `params` không có `excludeSeen`). Spec không ghi gì vào DB.
 */
test.describe.configure({ mode: "default" });

const url = (path: string) => `${API_URL}/${path}`;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const MSG = {
  forbiddenView: "Bạn không có quyền thực hiện thao tác này! Path: /recommend/, Action: VIEW",
  notFound: "Không tìm thấy lần chạy đánh giá"
};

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
const BASELINES: Algo[] = ["random", "popular", "popular-dd"];
const CBF_ALGOS = ALGOS.filter((a) => !BASELINES.includes(a));
/** 8 dòng có badge "tinh chỉnh" (tuned = true). */
const TUNED: Algo[] = ["cbf-tag", "cbf-full", "m-mau", "m-the", "m-giam", "m-mmr", "m-kb", "m-tron"];
const COLD_ALGOS = ["popular", "cbf-tag", "cbf-full", "m-kb"] as const;
const COLD_N = [0, 1, 3, 5] as const;
const coldHint = (n: number) =>
  `Người dùng mới chỉ có sở thích khai báo và ${n} sự kiện đầu tiên; chỉ số đo trên các LUT họ tải hoặc yêu thích sau đó.`;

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
const UNIT_METRICS = ["precision", "recall", "ndcg", "hitRate", "coverage", "newLutHit", "newLutRecall"] as const;
const BLOCKS = ["tag", "color", "category", "style", "text", "creator"] as const;
const EVENT_KEYS = ["VIEW", "PREVIEW", "SEARCH", "FILTER_STYLE", "FAVORITE", "DOWNLOAD", "PURCHASE", "DISMISS"];
const TUNING_KEYS = [
  "validUserCount",
  "weightTrials",
  "validNdcgDefault",
  "validNdcgWeights",
  "validNdcgLambda",
  "validNdcgFinal",
  "validIldBase",
  "elapsedMs"
];

const COMMON_HEAD = [
  "seed",
  "phase",
  "lutCount",
  "simUserCount",
  "kValues",
  "generatorVersion",
  "catalogStart",
  "excludeSeen",
  "newLutDays",
  "newLutUserCount"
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
  "popularDays",
  "useDeclared",
  "tuned"
];
/** Khoá `params` đúng thứ tự §5.1 (CANONICAL_PARAM_ORDER mở rộng). */
function paramKeys(algo: string, scenario: string) {
  const cold = scenario !== "standard";
  const head = [...COMMON_HEAD, ...(cold ? ["historyEvents"] : []), "elapsedMs"];
  if (algo === "random") return [...head, "repeats"];
  if (algo === "popular") return [...head, "popularWindow"];
  if (algo === "popular-dd") return [...head, "popularDays"];
  const withTuning = !cold && (algo === "cbf-tag" || algo === "cbf-full");
  return [...head, ...CBF_PARAMS, ...(withTuning ? ["tuning"] : [])];
}
/** Khoá `params` của cbf ↔ khoá `GET /recommend/config` → `params`. */
const CBF_CONFIG_KEYS: Record<string, string> = {
  halfLifeDays: "half-life-days",
  coldStartK: "cold-start-k",
  mmrLambda: "mmr-lambda"
};
const FIXED_CONFIG_KEYS: Record<string, string> = {
  candidateTop: "candidate-top",
  historyDays: "history-days",
  historyMaxPairs: "history-max-pairs",
  popularDays: "popular-days"
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const BATCH_CODE = /^\d{8}-\d{6}$/;

type MetricSet = Partial<Record<MetricKey, number>>;
type Weights = Record<string, number>;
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
    batches: async () =>
      ok<{ total: number; items: BatchInfo[] }>(
        await request.get(url("recommend/eval/batches"), { params: { page: 1, limit: 100 }, headers: bearer(token) })
      ),
    config: async () => ok<Config>(await request.get(url("recommend/config"), { headers: bearer(token) }))
  };
}

/** Mọi dòng khớp bộ lọc, đúng thứ tự của API (batch DESC, id ASC). */
async function listAll(request: APIRequestContext, filter: Record<string, string> = {}) {
  const a = await adminEval(request);
  const first = await a.list({ ...filter, page: 1, limit: 100 });
  const items = [...first.items];
  for (let p = 2; items.length < first.total; p++) {
    const next = await a.list({ ...filter, page: p, limit: 100 });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  return { total: first.total, items };
}

const key = (r: EvalRun) => `${r.scenario}|${r.algorithm}`;

interface Batch {
  code: string;
  rows: EvalRun[];
  /** Kịch bản `standard`: thuật toán → dòng. */
  std: Record<Algo, EvalRun>;
  /** `cold-user-{n}|algorithm` → dòng. */
  byKey: Record<string, EvalRun>;
}

function toBatch(code: string, rows: EvalRun[]): Batch {
  const byKey = Object.fromEntries(rows.map((r) => [key(r), r]));
  const std = Object.fromEntries(
    rows.filter((r) => r.scenario === "standard").map((r) => [r.algorithm, r])
  ) as Record<Algo, EvalRun>;
  for (const algo of ALGOS) expect(std[algo], `lô ${code} thiếu ${algo} standard`).toBeTruthy();
  return { code, rows, std, byKey };
}

interface BatchInfo {
  batchCode: string;
  seeds: number[];
  runCount: number;
  lutCount: number;
}

/**
 * L2 = lô mới nhất có `seeds` [42], `lutCount` 300, `runCount` 28 (lô của phần 2), L1 = lô liền trước.
 * Từ lát `kiem-dinh-goi-y` (plan §10), lô mới nhất là lô 5 hạt giống nên chọn qua `eval/batches`.
 */
async function batches(request: APIRequestContext): Promise<{ L1: Batch; L2: Batch }> {
  const a = await adminEval(request);
  const list = await a.batches();
  const heads = list.items.filter(
    (b) => b.seeds.length === 1 && b.seeds[0] === 42 && b.lutCount === 300 && b.runCount === 28
  );
  expect(
    heads.length,
    "cần 2 lô phần 2: chạy 2 lần `--spring.profiles.active=local,eval --eval.seeds=42` (plan §9.2)"
  ).toBeGreaterThanOrEqual(2);
  const pick = async (code: string) => toBatch(code, (await a.list({ batch: code, limit: 100 })).items);
  const [L2, L1] = [await pick(heads[0].batchCode), await pick(heads[1].batchCode)];
  return { L1, L2 };
}

/**
 * Cho phần giao diện: thẻ "Đánh giá" mặc định hiện lô mới nhất trước (id tăng), nên dùng 28 dòng hạt giống 42
 * của lô mới nhất (từ `kiem-dinh-goi-y` là lô 5 hạt giống; hạt giống 42 được ghi trước).
 */
async function headSeed42(request: APIRequestContext): Promise<Batch> {
  const a = await adminEval(request);
  const code = (await a.list({ scenario: "standard", limit: 1 })).items[0].batchCode;
  const { items } = await listAll(request, { batch: code });
  return toBatch(
    code,
    items.filter((r) => r.params.seed === 42)
  );
}

/** Một dòng của phần 1 (params không có excludeSeen), kèm vị trí của nó trong danh sách lọc theo thuật toán. */
async function partOneRow(request: APIRequestContext, algorithm: string) {
  const { items } = await listAll(request, { algorithm, scenario: "standard" });
  const idx = items.findIndex((r) => !("excludeSeen" in r.params));
  expect(idx, `cần một lô của phần 1 có ${algorithm} (plan §9.2)`).toBeGreaterThanOrEqual(0);
  return { run: items[idx], index: idx };
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** Bỏ `elapsedMs` ở mọi cấp (kể cả tuning.elapsedMs). */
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
const sumOf = (w: Weights) => BLOCKS.reduce((s, b) => s + w[b], 0);

// ───────────────────────── API ─────────────────────────

test.describe("API", () => {
  test("TC-16 phân quyền: khách mới và noaccess 403 VIEW, không token 401", async ({ request }) => {
    const { L2 } = await batches(request);
    const someId = L2.std["cbf-full"].id;
    const customer = await ok<{ token: string }>(
      await request.post(url("account/register"), {
        data: { name: "Khách Tinh Chỉnh Gợi Ý", email: newEmail(), plainPassword: "matkhau123" }
      })
    );
    const noaccess = await accountTokens(ACCOUNTS.noaccess);
    for (const token of [customer.token, noaccess.token]) {
      const a = evalApi(request, token);
      await fail(await a.listRes({ scenario: "standard" }), 403, MSG.forbiddenView, "FORBIDDEN");
      await fail(await a.getRes(someId), 403, MSG.forbiddenView, "FORBIDDEN");
    }
    const anon = evalApi(request, null);
    for (const res of [await anon.listRes({ scenario: "standard" }), await anon.getRes(someId)]) {
      expect(res.status(), res.url()).toBe(401);
    }
  });

  test("TC-17 kịch bản chính của L2: 12 thuật toán đúng thứ tự, params đúng khoá, tuned / tuning", async ({
    request
  }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);
    const page = await a.list({ batch: L2.code, scenario: "standard", limit: 20 });
    expect(page.total).toBe(12);
    expect(page.items.map((r) => r.algorithm)).toEqual([...ALGOS]);
    const ids = page.items.map((r) => r.id);
    expect(ids, "id tăng dần trong lô").toEqual([...ids].sort((x, y) => x - y));
    const userCount = page.items[0].userCount;
    expect(userCount).toBeGreaterThanOrEqual(1);
    expect(userCount).toBeLessThanOrEqual(500);

    for (const r of page.items) {
      const algo = r.algorithm as Algo;
      expect(r.scenario, `${algo} scenario`).toBe("standard");
      expect(r.batchCode).toMatch(BATCH_CODE);
      expect(r.createdTime).toMatch(ISO_TIME);
      expect(r.dataset).toBe("D1-sim");
      expect(r.userCount, `${algo} userCount`).toBe(userCount);
      expect(Object.keys(r.params), `${algo} khoá params đúng thứ tự §5.1`).toEqual(paramKeys(algo, "standard"));
      expect(r.params.seed).toBe(42);
      expect(r.params.phase).toBe("test");
      expect(r.params.lutCount).toBe(300);
      expect(r.params.simUserCount).toBe(500);
      expect(r.params.kValues).toEqual([5, 10, 20]);
      expect(r.params.generatorVersion).toBe(1);
      expect(r.params.catalogStart).toBe("2026-01-01T00:00:00");
      expect(r.params.excludeSeen, `${algo} excludeSeen`).toBe(true);
      expect(r.params.newLutDays).toBe(14);
      expect(Number.isInteger(r.params.newLutUserCount), `${algo} newLutUserCount nguyên`).toBe(true);
      expect(r.params.newLutUserCount as number).toBeGreaterThanOrEqual(0);
      expect(r.params.newLutUserCount as number).toBeLessThanOrEqual(userCount);
      if (BASELINES.includes(algo)) {
        expect("tuned" in r.params, `${algo} không có tuned`).toBe(false);
      } else {
        expect(r.params.tuned, `${algo} tuned`).toBe(TUNED.includes(algo));
        expect(r.params.useDeclared, `${algo} useDeclared`).toBe(algo !== "m-kb");
      }
      expect("tuning" in r.params, `${algo} có tuning?`).toBe(algo === "cbf-tag" || algo === "cbf-full");
    }

    const full = L2.std["cbf-full"].params;
    const tuning = full.tuning as Record<string, number>;
    expect(Object.keys(tuning), "khoá tuning đúng thứ tự §5.1").toEqual(TUNING_KEYS);
    expect(tuning.weightTrials).toBe(500);
    expect(tuning.validUserCount).toBeGreaterThan(0);
    expect(tuning.validNdcgDefault).toBeLessThanOrEqual(tuning.validNdcgWeights);
    expect(tuning.validNdcgWeights).toBeLessThanOrEqual(tuning.validNdcgLambda);
    expect(tuning.validNdcgLambda).toBeLessThanOrEqual(tuning.validNdcgFinal);
    const w = full.weights as Weights;
    expect(Object.keys(w)).toEqual([...BLOCKS]);
    expect(Math.abs(sumOf(w) - 1), "cbf-full weights tổng 1").toBeLessThanOrEqual(1e-3);
    for (const b of BLOCKS) expect(w[b]).toBeGreaterThanOrEqual(0);
    expect([0.5, 0.6, 0.7, 0.8, 0.9, 1.0]).toContain(full.mmrLambda);
    expect([7, 14, 30, 60, 0]).toContain(full.halfLifeDays);
    expect([2, 5, 10]).toContain(full.coldStartK);

    const tag = L2.std["cbf-tag"].params;
    expect(tag.weights).toEqual({ tag: 1, color: 0, category: 0, style: 0, text: 0, creator: 0 });
    const tagTuning = tag.tuning as Record<string, number>;
    expect(Object.keys(tagTuning)).toEqual(TUNING_KEYS);
    expect(tagTuning.weightTrials).toBe(0);
    expect(tagTuning.validNdcgWeights).toBe(tagTuning.validNdcgDefault);
    expect(tagTuning.validNdcgDefault).toBeLessThanOrEqual(tagTuning.validNdcgLambda);
    expect(tagTuning.validNdcgLambda).toBeLessThanOrEqual(tagTuning.validNdcgFinal);
    expect([0.5, 0.6, 0.7, 0.8, 0.9, 1.0]).toContain(tag.mmrLambda);
    expect([7, 14, 30, 60, 0]).toContain(tag.halfLifeDays);
    expect([2, 5, 10]).toContain(tag.coldStartK);
  });

  test("TC-18 biến thể suy ra từ M; m-mac-dinh = cấu hình cửa hàng", async ({ request }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);
    const config = await a.config();
    const by = L2.std;
    const M = by["cbf-full"].params;
    const MW = M.weights as Weights;

    const expectDropped = (algo: Algo, dropped: (typeof BLOCKS)[number]) => {
      const w = by[algo].params.weights as Weights;
      expect(Object.keys(w)).toEqual([...BLOCKS]);
      expect(w[dropped], `${algo}.${dropped} = 0`).toBe(0);
      for (const b of BLOCKS) {
        if (b === dropped) continue;
        const expected = MW[dropped] >= 1 - 1e-9 ? 0.2 : MW[b] / (1 - MW[dropped]);
        expect(Math.abs(w[b] - expected), `${algo}.${b} ≈ ${expected}`).toBeLessThanOrEqual(1e-3);
      }
    };
    expectDropped("m-mau", "color");
    expectDropped("m-the", "tag");

    // Các trường không thuộc biến thể đó bằng M.
    const sameAsM = (algo: Algo, keys: string[]) => {
      for (const k of keys) expect(by[algo].params[k], `${algo}.${k} = M`).toEqual(M[k]);
    };
    sameAsM("m-mau", ["eventWeights", "halfLifeDays", "coldStartK", "mmrLambda"]);
    sameAsM("m-the", ["eventWeights", "halfLifeDays", "coldStartK", "mmrLambda"]);
    expect(by["m-giam"].params.halfLifeDays).toBe(0);
    sameAsM("m-giam", ["weights", "eventWeights", "coldStartK", "mmrLambda"]);
    expect(by["m-mmr"].params.mmrLambda).toBe(1);
    sameAsM("m-mmr", ["weights", "eventWeights", "halfLifeDays", "coldStartK"]);
    expect(by["m-kb"].params.useDeclared).toBe(false);
    sameAsM("m-kb", ["weights", "eventWeights", "halfLifeDays", "coldStartK", "mmrLambda"]);
    const tron = by["m-tron"].params.eventWeights as Record<string, number>;
    expect(Object.keys(tron)).toEqual(EVENT_KEYS);
    for (const e of EVENT_KEYS) expect(tron[e], `m-tron.eventWeights.${e}`).toBe(e === "DISMISS" ? -1 : 1);
    sameAsM("m-tron", ["weights", "halfLifeDays", "coldStartK", "mmrLambda"]);

    const def = by["m-mac-dinh"].params;
    const dw = def.weights as Weights;
    for (const b of BLOCKS) {
      expect(dw[b], `m-mac-dinh weights.${b} = normalizedWeights`).toBe(round4(config.normalizedWeights[b]));
    }
    expect(def.eventWeights).toEqual(config.eventWeights);
    for (const [k, cfgKey] of Object.entries(CBF_CONFIG_KEYS)) {
      expect(Number(def[k]), `m-mac-dinh.${k} = config ${cfgKey}`).toBe(Number(config.params[cfgKey]));
    }
    expect(def.tuned).toBe(false);

    for (const algo of CBF_ALGOS) {
      const p = by[algo].params;
      if (algo !== "m-tron") expect(p.eventWeights, `${algo}.eventWeights = config`).toEqual(config.eventWeights);
      for (const [k, cfgKey] of Object.entries(FIXED_CONFIG_KEYS)) {
        expect(Number(p[k]), `${algo}.${k} = config ${cfgKey}`).toBe(Number(config.params[cfgKey]));
      }
    }
  });

  test("TC-19 metrics đủ 3 K × 10 trường, khoảng hợp lệ, kiểm tra hợp lý", async ({ request }) => {
    const { L2 } = await batches(request);
    const by = L2.std;
    for (const algo of ALGOS) {
      const m = by[algo].metrics;
      expect(Object.keys(m), `${algo} khoá metrics`).toEqual([...K_VALUES]);
      for (const k of K_VALUES) {
        const s = m[k] as Record<MetricKey, number>;
        expect(Object.keys(s), `${algo}@${k} 10 trường đúng thứ tự`).toEqual([...METRIC_KEYS]);
        for (const mk of METRIC_KEYS) {
          expect(Number.isFinite(s[mk]), `${algo}@${k}.${mk} hữu hạn`).toBe(true);
          expect(s[mk], `${algo}@${k}.${mk} làm tròn 4 chữ số`).toBeCloseTo(round4(s[mk]), 9);
        }
        for (const mk of UNIT_METRICS) {
          expect(s[mk], `${algo}@${k}.${mk} ≥ 0`).toBeGreaterThanOrEqual(0);
          expect(s[mk], `${algo}@${k}.${mk} ≤ 1`).toBeLessThanOrEqual(1);
        }
        expect(s.ild).toBeGreaterThanOrEqual(0);
        expect(s.styles).toBeLessThanOrEqual(Math.min(Number(k), 8));
        expect(s.novelty).toBeGreaterThanOrEqual(0);
      }
      for (const mk of ["recall", "hitRate", "newLutHit"] as const) {
        expect(m["10"][mk]!, `${algo} ${mk}@10 ≥ @5`).toBeGreaterThanOrEqual(m["5"][mk]!);
        expect(m["20"][mk]!, `${algo} ${mk}@20 ≥ @10`).toBeGreaterThanOrEqual(m["10"][mk]!);
      }
    }
    const at10 = (algo: Algo) => by[algo].metrics["10"] as Record<MetricKey, number>;
    expect(at10("cbf-full").ndcg, "ndcg@10 cbf-full > random").toBeGreaterThan(at10("random").ndcg);
    expect(at10("cbf-full").recall, "recall@10 cbf-full > random").toBeGreaterThan(at10("random").recall);
    expect(at10("random").coverage, "coverage@10 random > popular").toBeGreaterThan(at10("popular").coverage);
    // Không kiểm M > B2 hay M > M-mac-dinh: chỉ ghi số đo vào báo cáo.
    for (const algo of ["popular", "cbf-full", "m-mac-dinh"] as const) {
      test.info().annotations.push({ type: `NDCG@10 ${algo}`, description: String(at10(algo).ndcg) });
    }
  });

  test("TC-20 kịch bản người mới n = 0, 1, 3, 5: 4 thuật toán, cùng tập người, historyEvents", async ({
    request
  }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);
    const stdFull = L2.std["cbf-full"].params;
    const counts = new Set<number>();
    for (const n of COLD_N) {
      const scen = `cold-user-${n}`;
      const page = await a.list({ batch: L2.code, scenario: scen, limit: 20 });
      expect(page.total, `${scen} total`).toBe(4);
      expect(page.items.map((r) => r.algorithm)).toEqual([...COLD_ALGOS]);
      for (const r of page.items) {
        const tag = `${scen} ${r.algorithm}`;
        expect(r.scenario).toBe(scen);
        expect(Object.keys(r.params), `${tag} khoá params`).toEqual(paramKeys(r.algorithm, scen));
        expect(r.params.phase, `${tag} phase`).toBe("cold-user");
        expect(r.params.historyEvents, `${tag} historyEvents`).toBe(n);
        expect(r.params.excludeSeen).toBe(true);
        expect(r.params.seed).toBe(42);
        expect("tuning" in r.params, `${tag} không có tuning`).toBe(false);
        if (r.algorithm !== "popular") {
          expect(r.params.tuned, `${tag} tuned`).toBe(true);
          expect(r.params.useDeclared, `${tag} useDeclared`).toBe(r.algorithm !== "m-kb");
        }
        expect(Object.keys(r.metrics)).toEqual([...K_VALUES]);
        for (const k of K_VALUES) {
          expect(Object.keys(r.metrics[k]), `${tag}@${k} 10 trường`).toEqual([...METRIC_KEYS]);
          for (const mk of UNIT_METRICS) {
            expect(r.metrics[k][mk]!).toBeGreaterThanOrEqual(0);
            expect(r.metrics[k][mk]!).toBeLessThanOrEqual(1);
          }
        }
        counts.add(r.userCount);
      }
      const full = page.items.find((r) => r.algorithm === "cbf-full")!.params;
      for (const k of ["weights", "mmrLambda", "halfLifeDays", "coldStartK"]) {
        expect(full[k], `${scen} cbf-full.${k} = cbf-full standard`).toEqual(stdFull[k]);
      }
    }
    expect([...counts], "16 dòng cold-user cùng userCount").toHaveLength(1);
    expect([...counts][0]).toBeGreaterThan(0);
  });

  test("TC-21 NFR-08 chạy lại cùng hạt giống: L1 = L2 trên 28 dòng (trừ elapsedMs ở mọi cấp)", async ({
    request
  }) => {
    const { L1, L2 } = await batches(request);
    expect(L1.code < L2.code, `L1 ${L1.code} cũ hơn L2 ${L2.code}`).toBe(true);
    expect(L1.rows).toHaveLength(28);
    expect(L2.rows).toHaveLength(28);
    expect(L2.rows.map(key)).toEqual(L1.rows.map(key));
    for (const k of Object.keys(L2.byKey)) {
      const x = L1.byKey[k];
      const y = L2.byKey[k];
      expect(x, `L1 có ${k}`).toBeTruthy();
      expect(y.userCount, `${k} userCount`).toBe(x.userCount);
      expect(y.scenario).toBe(x.scenario);
      expect(y.metrics, `${k} metrics`).toEqual(x.metrics);
      expect(withoutElapsed(y.params), `${k} params trừ elapsedMs`).toEqual(withoutElapsed(x.params));
    }
  });

  test("TC-22 lọc scenario (khớp đúng, trim, kết hợp algorithm), không lọc = 28 dòng, get", async ({
    request
  }) => {
    const a = await adminEval(request);
    const { L2 } = await batches(request);

    const c3 = await a.list({ scenario: "cold-user-3" });
    expect(c3.total).toBeGreaterThan(0);
    expect(c3.items.every((r) => r.scenario === "cold-user-3")).toBe(true);
    expect(c3.items[0].batchCode).toBe((await headSeed42(request)).code);

    const none = await a.list({ scenario: "khong-co" });
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);

    const trimmed = await a.list({ scenario: " cold-user-3 " });
    expect(trimmed.total).toBe(c3.total);
    expect(trimmed.items.map((r) => r.id)).toEqual(c3.items.map((r) => r.id));

    const both = await a.list({ scenario: "cold-user-3", algorithm: "m-kb" });
    expect(both.total).toBeGreaterThan(0);
    expect(both.items.every((r) => r.algorithm === "m-kb" && r.scenario === "cold-user-3")).toBe(true);

    const all = await a.list({ batch: L2.code, limit: 100 });
    expect(all.total).toBe(28);
    const expectedOrder = [
      ...ALGOS.map((x) => `standard|${x}`),
      ...COLD_N.flatMap((n) => COLD_ALGOS.map((x) => `cold-user-${n}|${x}`))
    ];
    expect(all.items.map(key), "thứ tự 28 dòng §5.1").toEqual(expectedOrder);
    const ids = all.items.map((r) => r.id);
    expect(ids).toEqual([...ids].sort((x, y) => x - y));

    const { run: old } = await partOneRow(request, "cbf-full");
    const oldGot = await a.get(old.id);
    expect(oldGot.scenario).toBe("standard");
    expect("newLutHit" in oldGot.metrics["10"], "dòng phần 1 không có newLutHit").toBe(false);

    const coldKb = L2.byKey["cold-user-0|m-kb"];
    expect(await a.get(coldKb.id)).toEqual(coldKb);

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
const rowByName = (table: Locator, text: string) =>
  table.locator("tbody tr").filter({ has: table.page().getByText(text, { exact: true }) });
const tableWithHeader = (scope: Locator, header: string) =>
  scope.locator("table").filter({ has: scope.page().getByRole("columnheader", { name: header, exact: true }) });

const fmt = (x: number, digits: number) =>
  new Intl.NumberFormat("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
const fmt4 = (x: number) => fmt(x, 4);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Ô "Thuật toán": nhãn, có thể kèm badge "tinh chỉnh" phía sau. */
const algoCell = (label: string) => new RegExp(`^${esc(label)}\\s*(tinh chỉnh)?$`);

function countRequests(page: Page, method: string, path: string) {
  const reqs: Request[] = [];
  page.on("request", (r) => {
    if (r.method() === method && r.url().includes(`/api/${path}`)) reqs.push(r);
  });
  return reqs;
}
const isApi = (path: string) => (u: string) => u.includes(`/api/${path}`);
const LIST = "recommend/eval/list";

async function openGoiY(page: Page, search?: string) {
  await page.goto(`/admin/goi-y${search ? `?${search}` : ""}`);
  await expect(page.getByRole("heading", { level: 1, name: "Gợi ý", exact: true })).toBeVisible({ timeout: 15_000 });
}

async function headerList(page: Page) {
  return (await runsCard(page).getByRole("columnheader").allTextContents()).map((t) => t.trim());
}

/** Ô của cột `header` trong hàng `row` của bảng "Các lần chạy". */
async function cellOf(page: Page, row: Locator, header: string) {
  const idx = (await headerList(page)).indexOf(header);
  expect(idx, `cột "${header}" có trong bảng`).toBeGreaterThanOrEqual(0);
  return row.locator("td").nth(idx);
}

async function pickSelect(page: Page, name: string, option: string) {
  await page.getByRole("combobox", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

const searchParam = (page: Page, k: string) => new URL(page.url()).searchParams.get(k);

// ───────────────────────── Giao diện ─────────────────────────

test.describe("giao diện — thẻ Đánh giá theo kịch bản", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-23 kịch bản mặc định: request scenario=standard, 12 nhãn, badge tinh chỉnh, 2 cột LUT mới", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const L2 = await headSeed42(request);
    const lists = countRequests(page, "GET", LIST);
    await openGoiY(page);
    const listRes = page.waitForResponse((r) => isApi(LIST)(r.url()));
    await page.getByRole("tab", { name: "Đánh giá" }).click();
    await expect(page).toHaveURL(/tab=danh-gia/);
    await listRes;
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });

    await expect(page.getByRole("combobox", { name: "Kịch bản" })).toHaveText("Đánh giá chính");
    await expect(page.getByRole("combobox", { name: "Thuật toán" })).toHaveText("Tất cả thuật toán");
    const headers = await headerList(page);
    expect(headers.indexOf("Kịch bản"), "cột Kịch bản ngay sau Thuật toán").toBe(headers.indexOf("Thuật toán") + 1);
    expect(headers.slice(-3)).toEqual(["Novelty@10", "LUT mới@10", "R LUT mới@10"]);

    for (const [i, algo] of ALGOS.entries()) {
      const run = L2.std[algo];
      const row = runRows(page).nth(i);
      await expect(row.getByRole("checkbox", { name: `Chọn lần chạy #${run.id}`, exact: true })).toBeVisible();
      const cell = await cellOf(page, row, "Thuật toán");
      await expect(cell, `dòng ${i} nhãn ${algo}`).toHaveText(algoCell(LABELS[algo]));
      await expect(cell.getByText("tinh chỉnh", { exact: true }), `${algo} badge`).toHaveCount(
        TUNED.includes(algo) ? 1 : 0
      );
      await expect(await cellOf(page, row, "Kịch bản")).toHaveText("Đánh giá chính");
      await expect(await cellOf(page, row, "Lô")).toHaveText(L2.code);
    }
    const m = L2.std["cbf-full"];
    const mRow = rowById(page, m.id);
    await expect(await cellOf(page, mRow, "LUT mới@10")).toHaveText(fmt4(m.metrics["10"].newLutHit!));
    await expect(await cellOf(page, mRow, "R LUT mới@10")).toHaveText(fmt4(m.metrics["10"].newLutRecall!));

    await runsCard(page)
      .getByRole("columnheader", { name: "LUT mới@10", exact: true })
      .getByText("LUT mới@10", { exact: true })
      .hover();
    await expect(page.getByRole("tooltip")).toContainText(
      "Tỉ lệ người dùng có ít nhất một LUT mới trong K gợi ý đầu"
    );
    await docShot(page, "01-danh-gia-chinh");

    expect(lists, "đúng 1 request eval/list").toHaveLength(1);
    const q = new URL(lists[0].url()).searchParams;
    expect(q.get("scenario")).toBe("standard");
    expect(q.get("page")).toBe("1");
    expect(q.get("limit")).toBe("20");

    // Dòng của phần 1 (thiếu newLutHit / newLutRecall) hiện "—".
    const { run: old, index } = await partOneRow(request, "cbf-full");
    await openGoiY(page, `tab=danh-gia&algo=cbf-full&page=${Math.floor(index / 20) + 1}`);
    const oldRow = rowById(page, old.id);
    await expect(oldRow).toBeVisible({ timeout: 15_000 });
    await expect(await cellOf(page, oldRow, "LUT mới@10")).toHaveText("—");
    await expect(await cellOf(page, oldRow, "R LUT mới@10")).toHaveText("—");
    await expect(await cellOf(page, oldRow, "Thuật toán")).toHaveText(LABELS["cbf-full"]);
  });

  test("TC-24 đổi kịch bản: Người mới · 3 sự kiện rồi Tất cả kịch bản", async ({ authedPage: page }) => {
    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });

    const req = page.waitForRequest(
      (r) => isApi(LIST)(r.url()) && new URL(r.url()).searchParams.get("scenario") === "cold-user-3"
    );
    await pickSelect(page, "Kịch bản", "Người mới · 3 sự kiện");
    expect(new URL((await req).url()).searchParams.get("page")).toBe("1");
    await expect(page).toHaveURL(/[?&]scen=cold-user-3/);
    await expect(page.getByRole("combobox", { name: "Kịch bản" })).toHaveText("Người mới · 3 sự kiện");
    await expect(page.getByText(coldHint(3), { exact: true })).toBeVisible();
    for (const [i, algo] of COLD_ALGOS.entries()) {
      const row = runRows(page).nth(i);
      await expect(await cellOf(page, row, "Thuật toán")).toHaveText(algoCell(LABELS[algo]));
      await expect(await cellOf(page, row, "Kịch bản")).toHaveText("Người mới · 3 sự kiện");
    }
    await docShot(page, "02-nguoi-moi-3-su-kien");

    const allReq = page.waitForRequest(
      (r) => isApi(LIST)(r.url()) && !new URL(r.url()).searchParams.has("scenario")
    );
    await pickSelect(page, "Kịch bản", "Tất cả kịch bản");
    await allReq;
    await expect(page).toHaveURL(/[?&]scen=all/);
    await expect(page.getByText(coldHint(3), { exact: true })).toHaveCount(0);
  });

  test("TC-25 lọc biến thể M-mau: request algorithm=m-mau&scenario=standard", async ({
    authedPage: page,
    request
  }) => {
    const { items } = await listAll(request, { algorithm: "m-mau", scenario: "standard" });
    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });

    const req = page.waitForRequest(
      (r) => isApi(LIST)(r.url()) && new URL(r.url()).searchParams.get("algorithm") === "m-mau"
    );
    await pickSelect(page, "Thuật toán", LABELS["m-mau"]);
    const q = new URL((await req).url()).searchParams;
    expect(q.get("scenario")).toBe("standard");
    expect(q.get("page")).toBe("1");
    await expect(page).toHaveURL(/[?&]algo=m-mau/);
    const n = Math.min(items.length, 20);
    await expect(runRows(page)).toHaveCount(n);
    for (const row of await runRows(page).all()) {
      await expect(await cellOf(page, row, "Thuật toán")).toHaveText(algoCell(LABELS["m-mau"]));
    }
    await docShot(page, "03-loc-bien-the");
  });

  test("TC-26 so sánh M với M-mac-dinh; mở link so sánh dòng người mới", async ({
    authedPage: page,
    request
  }) => {
    test.setTimeout(60_000);
    const L2 = await headSeed42(request);
    const m = L2.std["cbf-full"];
    const def = L2.std["m-mac-dinh"];

    await openGoiY(page, "tab=danh-gia");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    await checkboxOf(page, m.id).check();
    await checkboxOf(page, def.id).check();
    await page.getByRole("button", { name: "So sánh" }).click();

    const cmp = compareCard(page);
    await expect(cmp).toBeVisible({ timeout: 15_000 });
    await expect(
      cmp.getByText(`A: #${m.id} ${LABELS["cbf-full"]} · lô ${L2.code} · hạt giống 42`, { exact: true })
    ).toBeVisible();
    await expect(
      cmp.getByText(`B: #${def.id} ${LABELS["m-mac-dinh"]} · lô ${L2.code} · hạt giống 42`, { exact: true })
    ).toBeVisible();

    const metricsTable = tableWithHeader(cmp, "Chỉ số");
    await expect(metricsTable).toBeVisible();
    const names = (await metricsTable.locator("tbody tr td:first-child").allTextContents()).map((t) => t.trim());
    expect(names.slice(-2)).toEqual(["LUT mới@10", "R LUT mới@10"]);
    const newRow = rowByName(metricsTable, "LUT mới@10").locator("td");
    await expect(newRow.nth(1)).toHaveText(fmt4(m.metrics["10"].newLutHit!));
    await expect(newRow.nth(2)).toHaveText(fmt4(def.metrics["10"].newLutHit!));

    const paramsTable = tableWithHeader(cmp, "Tham số");
    await expect(paramsTable).toBeVisible();
    const tuned = rowByName(paramsTable, "tuned");
    await expect(tuned.locator("td").nth(1)).toHaveText(/true/);
    await expect(tuned.locator("td").nth(2)).toHaveText(/false/);
    await expect(tuned.getByText("khác", { exact: true })).toBeVisible();
    const final = rowByName(paramsTable, "tuning.validNdcgFinal");
    await expect(final.locator("td").nth(2)).toHaveText(/—/);
    await expect(final.getByText("khác", { exact: true })).toBeVisible();
    await expect(rowByName(paramsTable, "tuning.elapsedMs")).toHaveCount(0);
    await expect(rowByName(paramsTable, "excludeSeen").getByText("khác", { exact: true })).toHaveCount(0);
    await docShot(page, "04-so-sanh-m-voi-mac-dinh");

    // (b) Link so sánh hai dòng người mới n = 0.
    const pop0 = L2.byKey["cold-user-0|popular"];
    const full0 = L2.byKey["cold-user-0|cbf-full"];
    await openGoiY(page, `tab=danh-gia&scen=cold-user-0&a=${pop0.id}&b=${full0.id}`);
    const cmp2 = compareCard(page);
    await expect(cmp2).toBeVisible({ timeout: 15_000 });
    await expect(
      cmp2.getByText(`A: #${pop0.id} ${LABELS.popular} · Người mới · 0 sự kiện · lô ${L2.code} · hạt giống 42`, {
        exact: true
      })
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      cmp2.getByText(
        `B: #${full0.id} ${LABELS["cbf-full"]} · Người mới · 0 sự kiện · lô ${L2.code} · hạt giống 42`,
        { exact: true }
      )
    ).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Kịch bản" })).toHaveText("Người mới · 0 sự kiện");
    await expect(checkboxOf(page, pop0.id)).toBeChecked({ timeout: 15_000 });
    await expect(checkboxOf(page, full0.id)).toBeChecked();
    await docShot(page, "05-so-sanh-nguoi-moi");
  });

  test("TC-27 scen sai về Đánh giá chính; trạng thái rỗng theo kịch bản", async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    const req = page.waitForRequest((r) => isApi(LIST)(r.url()));
    await openGoiY(page, "tab=danh-gia&scen=abc");
    expect(new URL((await req).url()).searchParams.get("scenario")).toBe("standard");
    await expect(page.getByRole("combobox", { name: "Kịch bản" })).toHaveText("Đánh giá chính");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });

    const empty = { code: 200, message: "OK", result: { total: 0, page: 1, items: [] } };
    await page.route("**/api/recommend/eval/list*", (route) => route.fulfill({ json: empty }));
    await openGoiY(page, "tab=danh-gia");
    await expect(page.getByText("Chưa có lần chạy đánh giá nào", { exact: true })).toBeVisible({ timeout: 15_000 });

    await openGoiY(page, "tab=danh-gia&scen=cold-user-3");
    await expect(page.getByText("Không có lần chạy nào khớp bộ lọc.", { exact: true })).toBeVisible({
      timeout: 15_000
    });
    await expect(page.getByText("Chưa có lần chạy đánh giá nào", { exact: true })).toHaveCount(0);
    await docShot(page, "06-khong-khop-bo-loc");
    await page.unroute("**/api/recommend/eval/list*");
  });
});

test.describe("giao diện — điện thoại", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "Asia/Ho_Chi_Minh" });

  test("TC-28 điện thoại: không tràn ngang, bảng cuộn trong khung, hai Select hiện đủ", async ({
    authedPage: page
  }) => {
    await openGoiY(page, "tab=danh-gia&scen=cold-user-0");
    await expect(runRows(page).first()).toBeVisible({ timeout: 15_000 });
    expect(await findHorizontalOverflow(page)).toEqual([]);
    for (const name of ["Kịch bản", "Thuật toán"]) {
      const box = await page.getByRole("combobox", { name }).boundingBox();
      expect(box, `Select "${name}" hiện`).not.toBeNull();
      expect(box!.x, `"${name}" không tràn trái`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `"${name}" không tràn phải`).toBeLessThanOrEqual(390);
    }
    await expect(page.getByRole("combobox", { name: "Kịch bản" })).toHaveText("Người mới · 0 sự kiện");
    const scrolls = await runsCard(page)
      .locator("table")
      .first()
      .evaluate((el) => {
        for (let n = el.parentElement; n; n = n.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(n).overflowX)) return n.scrollWidth > n.clientWidth;
        }
        return false;
      });
    expect(scrolls, 'bảng "Các lần chạy" cuộn ngang trong khung riêng').toBe(true);
    expect(searchParam(page, "scen")).toBe("cold-user-0");
    await docShot(page, "07-dien-thoai");
  });
});
