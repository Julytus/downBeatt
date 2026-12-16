"""Vẽ biểu đồ use case UML và tự kiểm tra va chạm."""
import math

from common import FS, Canvas, text_h, text_w, wrap

UC_H = 0.95


class UC:
    def __init__(self, w, h, system_box, title="Hệ thống DownBeat"):
        self.c = Canvas(w, h)
        self.w, self.h = w, h
        self.ucs = {}
        self.actors = {}
        self.segs = []  # (p1, p2, tên) để kiểm tra cắt nhau
        self.warn = []
        x0, y0, x1, y1 = system_box
        self.box = system_box
        self.c.rect(x0, y0, x1 - x0, y1 - y0, lw=1.0, fc="none", z=0.5)
        self.c.text((x0 + x1) / 2, y0 + 0.3, title, fs=10, weight="bold")

    def uc(self, key, x, y, s, w=3.2, fs=FS):
        tw = w * 0.8
        t = s if ("\n" in s or text_w(s, fs) <= tw) else balanced(s, fs)
        h = max(UC_H, text_h(t, fs) + 0.4)
        self.c.ellipse(x, y, w, h, lw=0.9)
        self.c.text(x, y, t, fs=fs)
        self.ucs[key] = dict(x=x, y=y, w=w, h=h, s=s)

    def actor(self, key, x, y, name, h=1.15):
        """(x, y) là tâm hình người que."""
        top = y - h / 2
        self.c.stick(x, top, h=h)
        self.c.text(x, top + h + 0.08, name, fs=FS, va="top", weight="bold")
        bottom = top + h + 0.08 + text_h(name, FS)
        hw = text_w(name, FS, weight="bold") / 2
        self.actors[key] = dict(x=x, y=y, h=h, top=top, bottom=bottom,
                                lbox=(x - hw - 0.03, top + h + 0.05, x + hw + 0.03, bottom))

    # ---- điểm nối ----
    def vertex(self, key, side):
        u = self.ucs[key]
        return (u["x"] - u["w"] / 2, u["y"]) if side == "l" else (u["x"] + u["w"] / 2, u["y"])

    def assoc(self, akey, ukey):
        a = self.actors[akey]
        u = self.ucs[ukey]
        side = "l" if a["x"] < u["x"] else "r"
        p2 = self.vertex(ukey, side)
        ax = a["x"] + (0.42 if side == "l" else -0.42)
        ay = a["y"] - a["h"] * 0.12
        p1 = (ax, ay)
        self.c.line([p1, p2], lw=0.8)
        self._check(p1, p2, exclude={ukey}, name=f"{akey}-{ukey}")

    def _rel(self, a, b, kind, sa=None, sb=None, label_side=1, via=None, lt=0.5):
        ua, ub = self.ucs[a], self.ucs[b]
        p1, p2 = self._ends(ua, ub, sa, sb)
        pts = [p1] + (via or []) + [p2]
        self.c.arrow(pts, kind="open", dashed=True)
        # nhãn đặt ở đoạn dài nhất
        best = max(range(len(pts) - 1), key=lambda i: math.dist(pts[i], pts[i + 1]))
        q1, q2 = pts[best], pts[best + 1]
        mx, my = q1[0] + (q2[0] - q1[0]) * lt, q1[1] + (q2[1] - q1[1]) * lt
        lbl = f"«{kind}»"
        if abs(q1[0] - q2[0]) < 0.05:  # đoạn dọc
            lw_ = text_w(lbl, FS - 0.5)
            self.c.text(mx + label_side * (lw_ / 2 + 0.1), my, lbl, fs=FS - 0.5, z=6)
        else:
            self.c.text(mx, my - 0.17 * label_side, lbl, fs=FS - 0.5, z=6, bg=True)
        for i in range(len(pts) - 1):
            self._check(pts[i], pts[i + 1], exclude={a, b}, name=f"{a}-{kind}-{b}")

    def _ends(self, ua, ub, sa, sb):
        def pt(u, side):
            x, y, w, h = u["x"], u["y"], u["w"], u["h"]
            return {"t": (x, y - h / 2), "b": (x, y + h / 2), "l": (x - w / 2, y), "r": (x + w / 2, y)}[side]

        if sa is None:
            dx, dy = ub["x"] - ua["x"], ub["y"] - ua["y"]
            if abs(dy) > abs(dx) * 0.35:
                sa, sb = ("b", "t") if dy > 0 else ("t", "b")
            else:
                sa, sb = ("r", "l") if dx > 0 else ("l", "r")
        return pt(ua, sa), pt(ub, sb)

    def include(self, a, b, **kw):
        self._rel(a, b, "include", **kw)

    def extend(self, a, b, **kw):
        """a mở rộng b: mũi tên từ a tới b."""
        self._rel(a, b, "extend", **kw)

    def generalize(self, child, parent):
        ch, pa = self.actors[child], self.actors[parent]
        if abs(ch["x"] - pa["x"]) < 0.01:
            p1 = (ch["x"], ch["top"] - 0.05) if ch["y"] > pa["y"] else (ch["x"], ch["bottom"] + 0.05)
            p2 = (pa["x"], pa["bottom"] + 0.05) if ch["y"] > pa["y"] else (pa["x"], pa["top"] - 0.05)
        else:
            p1, p2 = (ch["x"], ch["y"]), (pa["x"], pa["y"])
        self.c.arrow([p1, p2], kind="triangle")

    # ---- kiểm tra ----
    def _check(self, p1, p2, exclude, name):
        for k, a in self.actors.items():
            x0, y0, x1, y1 = a["lbox"]
            for i in range(1, 60):
                t = i / 60
                x = p1[0] + (p2[0] - p1[0]) * t
                y = p1[1] + (p2[1] - p1[1]) * t
                if x0 < x < x1 and y0 < y < y1:
                    self.warn.append(f"{name} đè chữ tác nhân {k}")
                    break
        for k, u in self.ucs.items():
            if k in exclude:
                continue
            if _seg_hits_ellipse(p1, p2, u):
                self.warn.append(f"{name} cắt elip {k}")
        for q1, q2, nm in self.segs:
            if _seg_cross(p1, p2, q1, q2):
                self.warn.append(f"{name} cắt {nm}")
        self.segs.append((p1, p2, name))

    def save(self, name):
        for wmsg in self.warn:
            print("  ⚠", name, wmsg)
        return self.c.save(name)


def balanced(s, fs=FS):
    """Ngắt thành hai dòng sao cho dòng dài nhất ngắn nhất."""
    words = s.split(" ")
    best, best_w = s, 1e9
    for i in range(1, len(words)):
        a, b = " ".join(words[:i]), " ".join(words[i:])
        w = max(text_w(a, fs), text_w(b, fs))
        if w < best_w:
            best, best_w = a + "\n" + b, w
    return best


def _seg_hits_ellipse(p1, p2, u, margin=0.06):
    a, b = u["w"] / 2 + margin, u["h"] / 2 + margin
    for i in range(1, 60):
        t = i / 60
        x = p1[0] + (p2[0] - p1[0]) * t
        y = p1[1] + (p2[1] - p1[1]) * t
        if ((x - u["x"]) / a) ** 2 + ((y - u["y"]) / b) ** 2 < 1:
            return True
    return False


def _seg_cross(p1, p2, q1, q2):
    def ccw(a, b, c):
        return (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])

    # bỏ qua nếu chung đầu mút
    for a in (p1, p2):
        for b in (q1, q2):
            if math.dist(a, b) < 0.05:
                return False
    d1, d2 = ccw(q1, q2, p1), ccw(q1, q2, p2)
    d3, d4 = ccw(p1, p2, q1), ccw(p1, p2, q2)
    return (d1 * d2 < 0) and (d3 * d4 < 0)
