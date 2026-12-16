"""Thư viện vẽ dùng chung cho bộ biểu đồ phân tích thiết kế DownBeat.

Hệ toạ độ: đơn vị cm, gốc ở góc trên trái, trục y hướng xuống.
Hình được vẽ đúng khổ thật (rộng <= 15,5 cm) nên cỡ chữ trong code
cũng là cỡ chữ khi in (tối thiểu 7,5 pt).
"""
import math
import sys

sys.stdout.reconfigure(encoding="utf-8")
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.font_manager import FontProperties  # noqa: E402
from matplotlib.patches import Circle, Ellipse, FancyBboxPatch, Polygon, Rectangle  # noqa: E402
from matplotlib.textpath import TextPath  # noqa: E402

plt.rcParams["font.family"] = "Times New Roman"
plt.rcParams["mathtext.default"] = "regular"
plt.rcParams["text.parse_math"] = False

CM = 1 / 2.54
PT = 2.54 / 72  # 1 pt tính theo cm
DPI = 240
FS = 9  # cỡ chữ mặc định
FS_SMALL = 8
LW = 0.8
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "img")

_FP = {}
from matplotlib.backends.backend_agg import RendererAgg  # noqa: E402

_RENDERER = RendererAgg(100, 100, 72)


def _fp(size, weight="normal", style="normal"):
    key = (size, weight, style)
    if key not in _FP:
        _FP[key] = FontProperties(family="Times New Roman", size=size, weight=weight, style=style)
    return _FP[key]


_MFIG = None
_MCACHE = {}


def text_w(s, fs=FS, weight="normal", style="normal"):
    """Bề rộng (cm) của chuỗi khi vẽ, lấy dòng dài nhất (đo bằng Text thật)."""
    global _MFIG
    if _MFIG is None:
        _MFIG = plt.figure(figsize=(10, 10), dpi=DPI)
        _MFIG._r = _MFIG.canvas.get_renderer()
    best = 0
    for line in str(s).split("\n"):
        if not line:
            continue
        key = (line, fs, weight, style)
        if key not in _MCACHE:
            t = _MFIG.text(0, 0, line, fontsize=fs, fontweight=weight, fontstyle=style)
            _MCACHE[key] = t.get_window_extent(_MFIG._r).width / DPI * 2.54
            t.remove()
        best = max(best, _MCACHE[key])
    return best * 1.01


def text_h(s, fs=FS, spacing=1.2):
    n = len(str(s).split("\n"))
    return n * fs * spacing * PT


def wrap(s, max_cm, fs=FS):
    """Ngắt chuỗi theo từ cho vừa max_cm."""
    out = []
    for para in str(s).split("\n"):
        words = para.split(" ")
        cur = ""
        for w in words:
            t = (cur + " " + w).strip()
            if cur and text_w(t, fs) > max_cm:
                out.append(cur)
                cur = w
            else:
                cur = t
        out.append(cur)
    return "\n".join(out)


def wrap_even(s, max_cm, fs=FS):
    """Ngắt theo từ, chia đều các dòng (tránh dòng cuối chỉ còn một từ)."""
    t = wrap(s, max_cm, fs)
    n = t.count("\n") + 1
    if n == 1:
        return t
    words = s.split(" ")
    lo, hi = text_w(max(words, key=lambda w: text_w(w, fs)), fs), max_cm
    best = t
    for _ in range(18):
        mid = (lo + hi) / 2
        c = wrap(s, mid, fs)
        if c.count("\n") + 1 <= n and text_w(c, fs) <= max_cm:
            best, hi = c, mid
        else:
            lo = mid
    return best


def wrap_code(s, max_cm, fs=FS):
    """Như wrap nhưng được phép ngắt ngay trước "(" / "{" và, khi cần, sau "_"."""
    import re

    def go(pattern):
        out = []
        for para in str(s).split("\n"):
            toks = [t for t in re.split(pattern, para) if t]
            # giữ "12: " dính với từ kế tiếp
            merged = []
            for t in toks:
                if merged and re.fullmatch(r"\d+: ", merged[-1]):
                    merged[-1] += t
                else:
                    merged.append(t)
            cur = ""
            for t in merged:
                cand = cur + t
                if cur and text_w(cand.strip(), fs) > max_cm:
                    out.append(cur.rstrip())
                    cur = t.lstrip()
                else:
                    cur = cand
            out.append(cur.rstrip())
        return "\n".join(out)

    t = go(r"(?<= )|(?=[({])")
    if text_w(t, fs) > max_cm:
        t = go(r"(?<= )|(?=[({])|(?<=_)|(?<=/)(?=\w)|(?=\.\w)")
    return t


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.fig = plt.figure(figsize=(w * CM, h * CM))
        self.ax = self.fig.add_axes([0, 0, 1, 1])
        self.ax.set_xlim(0, w)
        self.ax.set_ylim(h, 0)
        self.ax.set_aspect("equal")
        self.ax.axis("off")

    # ---------- chữ ----------
    def text(self, x, y, s, fs=FS, ha="center", va="center", weight="normal", style="normal",
             bg=False, z=5, color="black"):
        kw = {}
        if bg:
            kw["bbox"] = dict(boxstyle="square,pad=0.08", fc="white", ec="none")
        return self.ax.text(x, y, s, fontsize=fs, ha=ha, va=va, fontweight=weight, fontstyle=style,
                            zorder=z, color=color, linespacing=1.15, **kw)

    # ---------- đường và mũi tên ----------
    def line(self, pts, dashed=False, lw=LW, z=2, color="black"):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        self.ax.plot(xs, ys, color=color, lw=lw, ls=(0, (4, 2.5)) if dashed else "-", zorder=z,
                     solid_capstyle="butt", dash_capstyle="butt")

    def head(self, tip, frm, kind="filled", size=0.22, z=3):
        """Đầu mũi tên tại tip, hướng từ frm tới tip."""
        dx, dy = tip[0] - frm[0], tip[1] - frm[1]
        d = math.hypot(dx, dy) or 1
        ux, uy = dx / d, dy / d
        px, py = -uy, ux
        if kind == "triangle":  # tam giác rỗng (tổng quát hoá)
            s = size * 1.4
            b = (tip[0] - ux * s, tip[1] - uy * s)
            pts = [tip, (b[0] + px * s * 0.55, b[1] + py * s * 0.55), (b[0] - px * s * 0.55, b[1] - py * s * 0.55)]
            self.ax.add_patch(Polygon(pts, closed=True, fc="white", ec="black", lw=LW, zorder=z))
            return b
        half = size * 0.42
        b = (tip[0] - ux * size, tip[1] - uy * size)
        p1 = (b[0] + px * half, b[1] + py * half)
        p2 = (b[0] - px * half, b[1] - py * half)
        if kind == "filled":
            self.ax.add_patch(Polygon([tip, p1, p2], closed=True, fc="black", ec="black", lw=0.5, zorder=z))
        else:  # open
            self.ax.plot([p1[0], tip[0], p2[0]], [p1[1], tip[1], p2[1]], color="black", lw=LW, zorder=z,
                         solid_capstyle="butt", solid_joinstyle="miter")
        return tip

    def arrow(self, pts, kind="filled", dashed=False, lw=LW, z=2):
        """Đường gấp khúc có đầu mũi tên ở điểm cuối."""
        end = pts[-1]
        prev = pts[-2]
        if kind == "triangle":
            base = self.head(end, prev, "triangle", z=z + 1)
            self.line(list(pts[:-1]) + [base], dashed=dashed, lw=lw, z=z)
        else:
            self.line(pts, dashed=dashed, lw=lw, z=z)
            self.head(end, prev, kind, z=z + 1)

    # ---------- hình ----------
    def rect(self, x, y, w, h, lw=LW, fc="white", z=3, rounded=0.0, dashed=False):
        if rounded:
            p = FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0,rounding_size={rounded}", fc=fc,
                               ec="black", lw=lw, zorder=z, ls="--" if dashed else "-")
        else:
            p = Rectangle((x, y), w, h, fc=fc, ec="black", lw=lw, zorder=z, ls="--" if dashed else "-")
        self.ax.add_patch(p)
        return p

    def circle(self, cx, cy, r, lw=LW, fc="white", z=3):
        self.ax.add_patch(Circle((cx, cy), r, fc=fc, ec="black", lw=lw, zorder=z))

    def ellipse(self, cx, cy, w, h, lw=LW, fc="white", z=3):
        self.ax.add_patch(Ellipse((cx, cy), w, h, fc=fc, ec="black", lw=lw, zorder=z))

    def stick(self, cx, top, h=1.1, z=3):
        """Hình người que, trả về y đáy."""
        r = h * 0.14
        self.ax.add_patch(Circle((cx, top + r), r, fc="white", ec="black", lw=LW, zorder=z))
        neck = top + 2 * r
        hip = top + h * 0.62
        self.line([(cx, neck), (cx, hip)], z=z)
        self.line([(cx - h * 0.26, neck + h * 0.13), (cx + h * 0.26, neck + h * 0.13)], z=z)
        self.line([(cx - h * 0.22, top + h), (cx, hip), (cx + h * 0.22, top + h)], z=z)
        return top + h

    def save(self, name):
        os.makedirs(OUT, exist_ok=True)
        path = os.path.join(OUT, name)
        self.fig.savefig(path, dpi=DPI, facecolor="white")
        plt.close(self.fig)
        print("đã lưu", path)
        return path


# ======================= Biểu đồ tuần tự =======================

class Seq:
    """Biểu đồ tuần tự UML 2.

    participants: list (khoá, tên, loại) với loại thuộc actor | boundary | control | entity | system.
    xs: hoành độ của từng đường đời (cm).
    """

    BAR = 0.24
    NEST = 0.13
    MFS = 8  # cỡ chữ thông điệp
    LH = 8 * 1.18 * PT  # chiều cao một dòng

    def __init__(self, w, h, participants, xs, top=0.25):
        self.c = Canvas(w, h)
        self.w, self.h = w, h
        self.keys = [p[0] for p in participants]
        self.p = {p[0]: dict(name=p[1], kind=p[2], x=x) for p, x in zip(participants, xs)}
        self.stack = {k: [] for k in self.keys}
        self.n = 0
        self.frames = []
        self.warnings = []
        head_bottom = 0
        for k in self.keys:
            head_bottom = max(head_bottom, self._head(k, top))
        self.y = head_bottom + 0.55
        self.y0 = head_bottom + 0.1

    # ---- đầu đường đời ----
    def _head(self, k, top):
        c = self.c
        p = self.p[k]
        x = p["x"]
        r = 0.32
        cy = top + r + 0.05
        kind = p["kind"]
        if kind == "actor":
            bottom = c.stick(x, top, h=0.95)
        elif kind == "boundary":
            c.circle(x + 0.1, cy, r)
            c.line([(x - r - 0.12, cy), (x + 0.1 - r, cy)])
            c.line([(x - r - 0.12, cy - r), (x - r - 0.12, cy + r)])
            bottom = cy + r
        elif kind == "control":
            c.circle(x, cy, r)
            # mũi tên nhỏ ở đỉnh vòng tròn
            ax_, ay_ = x + 0.02, cy - r
            c.line([(ax_ + 0.13, ay_ - 0.1), (ax_, ay_), (ax_ + 0.13, ay_ + 0.1)], lw=LW)
            bottom = cy + r
        elif kind == "entity":
            c.circle(x, cy, r)
            c.line([(x - r, cy + r + 0.03), (x + r, cy + r + 0.03)])
            bottom = cy + r + 0.03
        else:  # system: hộp chữ nhật
            bw = max(text_w(p["name"], FS) + 0.3, 1.2)
            c.rect(x - bw / 2, top + 0.1, bw, 0.6)
            c.text(x, top + 0.4, p["name"], fs=FS)
            p["label_bottom"] = top + 0.7
            return top + 0.7
        c.text(x, bottom + 0.08, p["name"], fs=FS, va="top")
        lb = bottom + 0.08 + text_h(p["name"], FS)
        p["label_bottom"] = lb
        return lb

    # ---- tiện ích ----
    def _depth(self, k):
        return len(self.stack[k])

    def _edge(self, k, toward_x, depth=None):
        """Hoành độ mép thanh kích hoạt của k phía toward_x."""
        p = self.p[k]
        d = self._depth(k) if depth is None else depth
        if d == 0:
            return p["x"]
        cx = p["x"] + (d - 1) * self.NEST
        return cx + self.BAR / 2 if toward_x > p["x"] else cx - self.BAR / 2

    def _fit(self, s, x1, x2):
        """Chọn khoảng trống và cách ngắt dòng cho nhãn: (chuỗi, tâm x, cần nền trắng).
        Ưu tiên: khoảng vừa nhãn một dòng gần nguồn nhất, rồi khoảng có ít dòng nhất."""
        fs = self.MFS
        lo, hi = min(x1, x2), max(x1, x2)
        between = sorted(self.p[k]["x"] for k in self.keys if lo + 0.05 < self.p[k]["x"] < hi - 0.05)
        edges = [lo] + between + [hi]
        gaps = []
        for i in range(len(edges) - 1):
            g_lo = edges[i] + (0.14 if i > 0 else 0)
            g_hi = edges[i + 1] - (0.14 if i < len(edges) - 2 else 0)
            gaps.append((g_lo, g_hi))
        if x1 > x2:
            gaps.reverse()  # gần nguồn trước
        # trải một dòng qua các đường đời không có thanh kích hoạt (nền trắng)
        mids = [k for k in self.keys if lo + 0.05 < self.p[k]["x"] < hi - 0.05]
        free = all(not self.stack[k] for k in mids)
        best = None
        for g_lo, g_hi in gaps:
            if text_w(s, fs) <= g_hi - g_lo - 0.34:
                return s, (g_lo + g_hi) / 2, False
        if mids and free and text_w(s, fs) <= hi - lo - 0.4:
            return s, (lo + hi) / 2, True
        for g_lo, g_hi in gaps:
            avail = g_hi - g_lo - 0.34
            text = s if text_w(s, fs) <= avail else wrap_code(s, avail, fs)
            if text_w(text, fs) > avail + 0.01:
                continue
            n = text.count("\n") + 1
            if best is None or n < best[0]:
                best = (n, text, (g_lo + g_hi) / 2)
            if n == 1:
                break
        if best:
            return best[1], best[2], False
        avail2 = hi - lo - 0.4
        text = s if text_w(s, fs) <= avail2 else wrap_code(s, avail2, fs)
        if mids and free:
            return text, (lo + hi) / 2, True
        self.warnings.append(f"nhãn trải qua đường đời: {s!r}")
        return text, (lo + hi) / 2, True

    def _label(self, x1, x2, y, s, numbered=True):
        text, cx, bg = self._fit(s, x1, x2)
        self.c.text(cx, y - 0.05, text, fs=self.MFS, va="bottom", bg=bg, z=6)
        return text.count("\n") + 1

    def _advance_for(self, s, x1, x2):
        return 0

    def _bar_draw(self, k, y_start, y_end, depth):
        p = self.p[k]
        cx = p["x"] + (depth - 1) * self.NEST
        self.c.rect(cx - self.BAR / 2, y_start, self.BAR, y_end - y_start, z=4 + depth * 0.1)

    def _push(self, k, y):
        self.stack[k].append(y)

    def _pop(self, k, y):
        if not self.stack[k]:
            self.warnings.append(f"pop rỗng ở {k}")
            return
        d = len(self.stack[k])
        start = self.stack[k].pop()
        self._bar_draw(k, start, max(y, start + 0.3), d)

    def _lines_needed(self, s, x1, x2):
        warn = list(self.warnings)
        text, _, _ = self._fit(s, x1, x2)
        self.warnings = warn
        return text.count("\n") + 1

    # ---- thông điệp ----
    def activate(self, k):
        """Kích hoạt người khởi đầu (người dùng)."""
        self._push(k, None)

    def deactivate(self, k, gap=0.25):
        self._pop(k, self.y)
        self.y += gap

    def call(self, a, b, s, kind="filled", gap=0.1, keep=True):
        """Lời gọi a -> b. kind filled = đồng bộ, open = bất đồng bộ."""
        self.n += 1
        label = f"{self.n}: {s}"
        xa, xb = self.p[a]["x"], self.p[b]["x"]
        x1 = self._edge(a, xb)
        dnew = self._depth(b) + 1
        cxb = self.p[b]["x"] + (dnew - 1) * self.NEST
        x2 = cxb - self.BAR / 2 if xb > xa else cxb + self.BAR / 2
        n = self._lines_needed(label, x1, x2)
        self.y += n * self.LH + 0.07
        y = self.y
        if self.stack[a] and self.stack[a][-1] is None:
            self.stack[a][-1] = y - 0.15
        self.c.arrow([(x1, y), (x2, y)], kind=kind)
        self._label(x1, x2, y, label)
        if keep:
            self._push(b, y)
        self.y += gap
        return y

    def ret(self, a, b, s="", gap=0.12, pop=True):
        """Trả về a -> b (nét đứt, đầu mở), kết thúc thanh của a."""
        xa, xb = self.p[a]["x"], self.p[b]["x"]
        x1 = self._edge(a, xb)
        x2 = self._edge(b, xa)
        if s:
            n = self._lines_needed(s, x1, x2)
            self.y += n * self.LH + 0.07
        else:
            self.y += 0.2
        y = self.y
        self.c.arrow([(x1, y), (x2, y)], kind="open", dashed=True)
        if s:
            self._label(x1, x2, y, s)
        if pop:
            self._pop(a, y)
        self.y += gap
        return y

    def db(self, a, b, s, r="", gap=0.12):
        """Lời gọi tới CSDL kèm trả về ngay: thanh ngắn cho mỗi lời gọi."""
        self.call(a, b, s, gap=0.05)
        self.ret(b, a, r, gap=gap)

    def void(self, a, b, s, kind="filled", h=0.3, gap=0.12):
        """Lời gọi không trả dữ liệu: không vẽ mũi tên trả về, chỉ kết thúc thanh."""
        self.call(a, b, s, kind=kind, gap=0)
        self.y += h
        self._pop(b, self.y)
        self.y += gap

    def self_call(self, a, s, h=0.45, gap=0.2):
        self.n += 1
        label = f"{self.n}: {s}"
        p = self.p[a]
        d = self._depth(a)
        cx = p["x"] + (d - 1) * self.NEST
        x_out = cx + self.BAR / 2
        # nhãn đặt bên phải, giới hạn tới đường đời kế tiếp
        right = [self.p[k]["x"] for k in self.keys if self.p[k]["x"] > p["x"] + 0.05]
        busy = [self.p[k]["x"] - self.BAR for k in self.keys if self.p[k]["x"] > p["x"] + 0.05 and self.stack[k]]
        nxt = min(right) if right else self.w
        limit = nxt - x_out - 0.75
        if text_w(label, self.MFS) > limit:
            limit2 = (min(busy) if busy else self.w - 0.1) - x_out - 0.75
            if text_w(label, self.MFS) <= limit2:
                limit = limit2
        t = wrap_code(label, limit, self.MFS) if text_w(label, self.MFS) > limit else label
        if text_w(t, self.MFS) > limit + 0.01:
            self.warnings.append(f"nhãn gọi chính mình quá dài: {s!r}")
        nl = t.count("\n") + 1
        self.y += 0.12
        y1 = self.y
        y2 = y1 + max(0.35, nl * self.LH - 0.05)
        ncx = cx + self.NEST
        nx = ncx + self.BAR / 2
        self.c.line([(x_out, y1), (x_out + 0.55, y1), (x_out + 0.55, y2)])
        self.c.arrow([(x_out + 0.55, y2), (nx, y2)], kind="filled")
        self.c.text(x_out + 0.65, y1 - 0.05, t, fs=self.MFS, ha="left", va="top", z=6,
                    bg=text_w(t, self.MFS) > nxt - x_out - 0.75)
        self._push(a, y2 - 0.08)
        self.y = y2 + h * 0.6
        self._pop(a, self.y)
        self.y += gap

    def note_gap(self, dy):
        self.y += dy

    # ---- khung kết hợp ----
    def frame(self, op, guard, x0, x1, gx=None):
        """gx: hoành độ đặt điều kiện [ ] (tránh thanh kích hoạt)."""
        self.y += 0.15
        f = dict(op=op, x0=x0, x1=x1, y0=self.y, seps=[], gx=gx)
        tag = op
        tw = text_w(tag, FS, weight="bold") + 0.3
        f["tw"] = tw
        self.frames.append(f)
        self.y += 0.42
        f["guards"] = [(self.y - 0.2, guard)]
        self.y += 0.12
        return f

    def else_(self, f, guard):
        self.y += 0.15
        f["seps"].append(self.y)
        self.y += 0.38
        f["guards"].append((self.y - 0.17, guard))
        self.y += 0.12

    def end(self, f):
        self.y += 0.2
        c = self.c
        x0, x1, y0, y1 = f["x0"], f["x1"], f["y0"], self.y
        c.rect(x0, y0, x1 - x0, y1 - y0, fc="none", z=1.5, lw=0.7)
        tw = f["tw"]
        th = 0.42
        for k in self.keys:
            if x0 - 0.15 < self.p[k]["x"] < x0 + tw + 0.2:
                self.warnings.append(f"thẻ {f['op']} đè đường đời {k}")
        c.ax.add_patch(Polygon([(x0, y0), (x0 + tw, y0), (x0 + tw, y0 + th - 0.12), (x0 + tw - 0.12, y0 + th),
                                (x0, y0 + th)], closed=True, fc="white", ec="black", lw=0.7, zorder=7))
        c.text(x0 + 0.12, y0 + th / 2, f["op"], fs=FS, ha="left", weight="bold", z=8)
        for ys in f["seps"]:
            c.line([(x0, ys), (x1, ys)], dashed=True, lw=0.7, z=1.5)
        for i, (yg, g) in enumerate(f["guards"]):
            if f["gx"] is not None:
                gx = f["gx"]
            else:
                gx = x0 + tw + 0.12 if i == 0 else x0 + 0.12
            c.text(gx, yg if i else y0 + th / 2, g, fs=self.MFS + 0.5, ha="left", va="center", bg=True, z=8)
        self.y += 0.25

    def finish(self, name):
        y_end = self.y + 0.2
        for k in self.keys:
            p = self.p[k]
            self.c.line([(p["x"], p["label_bottom"] + 0.05), (p["x"], y_end)], dashed=True, lw=0.6, z=1)
            while self.stack[k]:
                self._pop(k, self.y)
        if y_end + 0.2 > self.h:
            self.warnings.append(f"chiều cao thiếu: cần {y_end + 0.3:.1f} cm")
        for wmsg in self.warnings:
            print("  ⚠", name, wmsg)
        print(f"  {name}: dùng tới y={y_end:.1f}/{self.h} cm")
        self.c.ax.set_ylim(min(self.h, y_end + 0.3), 0)
        self.c.fig.set_size_inches(self.w * CM, min(self.h, y_end + 0.3) * CM)
        return self.c.save(name)


# ======================= Biểu đồ hoạt động =======================

class Act:
    """Biểu đồ hoạt động có làn. Toạ độ nút đặt tay theo (lane, y)."""

    def __init__(self, w, h, lanes, lane_w=None, title_h=0.7):
        self.c = Canvas(w, h)
        self.w, self.h = w, h
        n = len(lanes)
        lane_w = lane_w or [w / n] * n
        self.lx = []
        x = 0.05
        for lw_ in lane_w:
            self.lx.append((x, x + lw_))
            x += lw_
        self.lanes = lanes
        self.title_h = title_h
        self.nodes = {}

    def cx(self, lane, frac=0.5):
        a, b = self.lx[lane]
        return a + (b - a) * frac

    def draw_lanes(self, y_end):
        c = self.c
        x0 = self.lx[0][0]
        x1 = self.lx[-1][1]
        c.rect(x0, 0.05, x1 - x0, y_end - 0.05, fc="none", z=0.5)
        c.line([(x0, 0.05 + self.title_h), (x1, 0.05 + self.title_h)], z=0.5)
        for i, (a, b) in enumerate(self.lx):
            if i:
                c.line([(a, 0.05), (a, y_end)], z=0.5)
            c.text((a + b) / 2, 0.05 + self.title_h / 2, self.lanes[i], fs=FS + 0.5, weight="bold")

    def action(self, key, x, y, s, w=None, fs=FS):
        w = w or min(max(text_w(s, fs) + 0.45, 2.2), 4.6)
        t = wrap_even(s, w - 0.35, fs) if text_w(s, fs) > w - 0.35 else s
        h = max(0.62, text_h(t, fs) + 0.25)
        self.c.rect(x - w / 2, y - h / 2, w, h, rounded=0.18)
        self.c.text(x, y, t, fs=fs)
        self.nodes[key] = dict(x=x, y=y, w=w, h=h, kind="action")
        return self.nodes[key]

    def decision(self, key, x, y, s=0.42):
        c = self.c
        c.ax.add_patch(Polygon([(x, y - s), (x + s, y), (x, y + s), (x - s, y)], closed=True, fc="white",
                               ec="black", lw=LW, zorder=3))
        self.nodes[key] = dict(x=x, y=y, w=2 * s, h=2 * s, kind="diamond")
        return self.nodes[key]

    merge = decision

    def start(self, key, x, y):
        self.c.ax.add_patch(Circle((x, y), 0.2, fc="black", ec="black", zorder=3))
        self.nodes[key] = dict(x=x, y=y, w=0.4, h=0.4, kind="start")

    def final(self, key, x, y):
        self.c.ax.add_patch(Circle((x, y), 0.24, fc="white", ec="black", lw=LW, zorder=3))
        self.c.ax.add_patch(Circle((x, y), 0.15, fc="black", ec="black", zorder=4))
        self.nodes[key] = dict(x=x, y=y, w=0.48, h=0.48, kind="final")

    def port(self, key, side):
        n = self.nodes[key]
        x, y, w, h = n["x"], n["y"], n["w"], n["h"]
        return {"t": (x, y - h / 2), "b": (x, y + h / 2), "l": (x - w / 2, y), "r": (x + w / 2, y)}[side]

    def edge(self, a, b, sa="b", sb="t", via=None, label=None, lpos=None, lha="left"):
        """Nối a -> b đi vuông góc. via: danh sách điểm trung gian.
        Nếu không có via, tự sinh đường L/Z theo hướng cổng."""
        p1 = self.port(a, sa)
        p2 = self.port(b, sb)
        pts = [p1]
        if via:
            pts += via
        else:
            if abs(p1[0] - p2[0]) < 1e-6 or abs(p1[1] - p2[1]) < 1e-6:
                pass
            elif sa in "tb" and sb in "tb":
                ym = (p1[1] + p2[1]) / 2
                pts += [(p1[0], ym), (p2[0], ym)]
            elif sa in "tb" and sb in "lr":
                pts += [(p1[0], p2[1])]
            elif sa in "lr" and sb in "tb":
                pts += [(p2[0], p1[1])]
            else:
                xm = (p1[0] + p2[0]) / 2
                pts += [(xm, p1[1]), (xm, p2[1])]
        pts.append(p2)
        self.c.arrow(pts, kind="open")
        if label:
            if lpos is None:
                # mặc định: cạnh đoạn đầu tiên
                x0, y0 = pts[0]
                x1_, y1_ = pts[1]
                if abs(x0 - x1_) < 1e-6:  # đoạn dọc
                    lpos = (x0 + 0.1, y0 + 0.28)
                else:
                    lpos = (x0 + (0.12 if x1_ > x0 else -0.12), y0 - 0.2)
                    lha = "left" if x1_ > x0 else "right"
            self.c.text(lpos[0], lpos[1], label, fs=FS_SMALL + 0.5, ha=lha, va="center", z=6)
        return pts

    def save(self, name, y_end):
        self.draw_lanes(y_end)
        self.c.ax.set_ylim(y_end + 0.1, 0)
        self.c.fig.set_size_inches(self.w * CM, (y_end + 0.1) * CM)
        return self.c.save(name)
