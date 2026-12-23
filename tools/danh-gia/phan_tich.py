"""Đọc CSV do eval.export-dir xuất: phan_tich.py <thư mục chứa A-42, A-7, ...>. In kết quả dạng JSON."""
import csv, json, os, sys
from collections import defaultdict
import numpy as np

root = sys.argv[1]
SEEDS = [42, 7, 123, 2026, 4242]
rng = np.random.default_rng(42)
out = {}
for cfg in sorted({d.split("-")[0] for d in os.listdir(root) if os.path.isdir(os.path.join(root, d))}):
    m, nd = defaultdict(list), {}
    for s in SEEDS:
        d = os.path.join(root, f"{cfg}-{s}")
        for r in csv.DictReader(open(os.path.join(d, "metrics.csv"), encoding="utf-8")):
            if r["k"] == "10":
                m[r["algorithm"], r["metric"]].append(float(r["value"]))
        u = defaultdict(dict)
        for r in csv.DictReader(open(os.path.join(d, "ndcg-per-user.csv"), encoding="utf-8")):
            u[r["algorithm"]][int(r["user"])] = float(r["ndcg"])
        nd[s] = {a: np.array([v[k] for k in sorted(v)]) for a, v in u.items()}
    res = {"metrics": {}, "pairs": {}, "users": [len(nd[s]["cbf-full"]) for s in SEEDS]}
    for (a, k), v in m.items():
        res["metrics"].setdefault(a, {})[k] = [round(float(np.mean(v)), 4), round(float(np.std(v, ddof=1)), 4)]
    for a, b in [("cbf-full", "popular"), ("cbf-full", "cbf-tag"), ("cbf-full", "m-mau"), ("cbf-full", "m-mac-dinh"),
                 ("m-mac-dinh", "popular"), ("m-mac-dinh", "cbf-tag")]:
        diff = [nd[s][a] - nd[s][b] for s in SEEDS]
        # Bootstrap hai tầng: rút lại hạt giống, rồi rút lại người trong từng hạt giống
        bs = []
        for _ in range(4000):
            pick = rng.integers(0, 5, 5)
            bs.append(np.concatenate([rng.choice(diff[i], len(diff[i])) for i in pick]).mean())
        base = np.concatenate([nd[s][b] for s in SEEDS]).mean()
        mean = np.concatenate(diff).mean()
        res["pairs"][f"{a}|{b}"] = {
            "seed": [round(float(x.mean()), 4) for x in diff], "mean": round(float(mean), 4),
            "rel": round(float(mean / base * 100), 1), "ci2": [round(float(q), 4) for q in np.percentile(bs, [2.5, 97.5])]}
    out[cfg] = res
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
