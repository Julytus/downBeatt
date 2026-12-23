"""Đo độ trễ API qua HTTP, tuần tự trên một kết nối. python http_bench.py <cổng> <nhãn>

for-you "lạnh": mỗi lần một khách ẩn danh chưa có trong bộ nhớ đệm hồ sơ; "nóng": cùng các khách đó, gọi lại.
"""
import http.client, json, math, random, sys, time, uuid

port, label = int(sys.argv[1]), sys.argv[2]
USERS, N, WARM = 200, 300, 100
c = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
rnd = random.Random(1)


def call(method, path, body=None):
    t = time.perf_counter()
    c.request(method, "/api" + path, json.dumps(body) if body is not None else None, {"Content-Type": "application/json"})
    r = c.getresponse()
    data = r.read()
    ms = (time.perf_counter() - t) * 1000
    assert r.status == 200, (path, r.status, data[:200])
    return ms, json.loads(data)["result"]


def report(name, v):
    s = sorted(v)
    q = lambda p: s[math.ceil(p * len(s)) - 1]
    print(f"{label},{name},{len(s)},{q(.5):.1f},{q(.95):.1f},{s[-1]:.1f}", flush=True)


items = []
total = call("GET", "/lut/public/list?limit=24")[1]["total"]
for p in range(1, math.ceil(total / 24) + 1):
    items += call("GET", f"/lut/public/list?limit=24&page={p}")[1]["items"]
print(f"# {label}: total={total}, lấy được {len(items)} LUT")


def lists(i):
    return call("GET", f"/lut/public/list?limit=24&page={1 + i % max(1, total // 24)}")[0]


def search(i):
    return call("GET", "/lut/public/list?limit=24&q=" + ["phim", "kodak", "film", "vintage"][i % 4])[0]


def related(i):
    return call("GET", f"/lut/public/related?slug={rnd.choice(items)['slug']}&limit=12")[0]


def people(n):
    ids = []
    for _ in range(n):
        a = str(uuid.UUID(int=rnd.getrandbits(128), version=4))
        for it in rnd.sample(items, 5):
            call("POST", "/recommend/public/event", {"anonId": a, "type": "VIEW", "lutId": it["id"]})
        ids.append(a)
    return ids


def for_you(a):
    ms, r = call("POST", "/recommend/public/for-you", {"anonId": a, "limit": 12})
    assert r["strategy"] == "PROFILE", r["strategy"]
    return ms


for name, f in (("danh_sach", lists), ("tim_kiem", search), ("lien_quan", related)):
    for i in range(WARM): f(i)
    report(name, [f(i) for i in range(N)])
for a in people(WARM): for_you(a)
ids = people(USERS)
report("for_you_lanh", [for_you(a) for a in ids])
report("for_you_nong", [for_you(a) for a in ids])

# Dựng lại chỉ mục khi máy chủ đã nóng, gồm đọc kho, tính vector, ma trận và ghi lut_similarity (tài khoản quản trị local)
c.request("POST", "/api/user/authenticate", json.dumps({"email": "admin@downbeat.local", "plainPassword": "Admin@123"}),
          {"Content-Type": "application/json"})
r = c.getresponse()
body = r.read()
assert r.status == 200, body[:300]
headers = {"Authorization": "Bearer " + json.loads(body)["result"]["token"]}
times = []
for _ in range(5):
    t = time.perf_counter()
    c.request("POST", "/api/recommend/rebuild", headers=headers)
    r = c.getresponse()
    body = r.read()
    assert r.status == 200, body[:300]
    times.append((time.perf_counter() - t) * 1000)
report("dung_lai_chi_muc", times)
