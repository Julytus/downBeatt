"""Biểu đồ lớp (UML). Thuộc tính lấy từ lớp entity (entity/data/mysql),
quan hệ và bội số lấy từ khoá ngoại trong migration V1–V18.
Chỉ ghi thuộc tính được lưu xuống bảng; thuộc tính phụ để hiển thị bị lược bỏ."""
import sys

from common import FS, PT, Canvas, text_w

ONLY = sys.argv[1:]
W = 17.5  # thu về 15,5 cm khi chèn
AFS = 8   # cỡ chữ thuộc tính
LH = AFS * 1.2 * PT + 0.04
HEAD = 0.6


def need(name, attrs):
    return max([text_w(name, FS, weight="bold")] + [text_w(f"- {a}", AFS) for a in attrs]) + 0.3


def cols(*groups, gap=1.0, x0=0.1):
    """Tính hoành độ và bề rộng từng cột từ các hộp trong cột."""
    ws = [max(need(n, a) for n, a in g) for g in groups]
    xs, x = [], x0
    for w in ws:
        xs.append(x)
        x += w + gap
    if x - gap > W - 0.05:
        print("  ⚠ quá rộng:", round(x - gap, 2))
    return xs, ws


def want(name):
    return not ONLY or any(o in name for o in ONLY)


class CD:
    def __init__(self, w, h):
        self.c = Canvas(w, h)
        self.b = {}
        self.ymax = 0

    def box(self, k, x, y, name, attrs, w=None):
        lines = [f"- {a}" for a in attrs]
        need = max([text_w(name, FS, weight="bold")] + [text_w(s, AFS) for s in lines]) + 0.3
        w = w or need
        if need > w + 0.01:
            print("  ⚠ hộp hẹp:", name, round(need, 2), ">", w)
        h = HEAD + (len(lines) * LH + 0.2 if lines else 0.3)
        c = self.c
        c.rect(x, y, w, h, z=3)
        c.line([(x, y + HEAD), (x + w, y + HEAD)], z=4)
        c.text(x + w / 2, y + HEAD / 2, name, fs=FS, weight="bold", z=5)
        for i, s in enumerate(lines):
            c.text(x + 0.12, y + HEAD + 0.1 + LH * (i + 0.5), s, fs=AFS, ha="left", z=5)
        self.b[k] = dict(x=x, y=y, w=w, h=h)
        self.ymax = max(self.ymax, y + h)
        return self.b[k]

    def side(self, k, s, t=0.5):
        b = self.b[k]
        return {"t": (b["x"] + b["w"] * t, b["y"]), "b": (b["x"] + b["w"] * t, b["y"] + b["h"]),
                "l": (b["x"], b["y"] + b["h"] * t), "r": (b["x"] + b["w"], b["y"] + b["h"] * t)}[s]

    def link(self, pts, m1, m2, o1=None, o2=None, label=None, lpos=None):
        """Liên kết: đường thẳng gấp khúc, ghi bội số ở hai đầu."""
        self.c.line(pts, z=2)
        for p, q, m, o in ((pts[0], pts[1], m1, o1), (pts[-1], pts[-2], m2, o2)):
            dx, dy = q[0] - p[0], q[1] - p[1]
            if o is None:
                first = p is pts[0]
                if abs(dx) > abs(dy):  # đoạn ngang: đầu này ghi trên, đầu kia ghi dưới
                    o = (0.1 if dx > 0 else -0.1, -0.2 if first else 0.22, "left" if dx > 0 else "right")
                else:  # đoạn dọc: đầu này ghi phải, đầu kia ghi trái
                    o = (0.1 if first else -0.1, 0.25 if dy > 0 else -0.25, "left" if first else "right")
            self.c.text(p[0] + o[0], p[1] + o[1], m, fs=AFS, ha=o[2], z=6)
        if label:
            self.c.text(lpos[0], lpos[1], label, fs=AFS, style="italic", z=6, bg=True)

    def save(self, name):
        h = self.ymax + 0.25
        self.c.ax.set_ylim(h, 0)
        self.c.fig.set_size_inches(self.c.w / 2.54, h / 2.54)
        return self.c.save(name)


# ======================================================================
# PL. Lớp nhóm tài khoản, phân quyền, gói và thanh toán
# ======================================================================
if want("tai_khoan"):
    MOD = ("Module", ["id: Integer", "name: String", "code: String", "description: String", "active: Integer"])
    RES = ("Resource", ["id: Integer", "name: String", "code: String", "uri: String", "actions: String",
                        "active: Integer", "moduleId: Integer"])
    PER = ("Permission", ["id: Integer", "resourceId: Integer", "roleId: Integer", "actions: String"])
    ROL = ("Role", ["id: Integer", "name: String", "isDefault: Integer", "isOperator: Integer"])
    USR = ("User", ["id: Integer", "name: String", "email: String", "password: String", "phone: String",
                    "avatar: String", "roleId: Integer", "active: Integer", "regisDate: Timestamp"])
    ORD = ("PaymentOrder", ["id: Integer", "code: String", "payosOrderCode: Long", "userId: Integer",
                            "planId: Integer", "cycle: String", "amount: Long", "status: String",
                            "checkoutUrl: String", "payosPaymentLinkId: String", "sourceLutId: Integer",
                            "paidTime: LocalDateTime"])
    PLN = ("Plan", ["id: Integer", "code: String", "name: String", "monthlyPrice: Long",
                    "yearlyMonthlyPrice: Long", "canDownloadPremium: Integer", "maxMembers: Integer",
                    "active: Integer"])
    SUB = ("Subscription", ["id: Integer", "userId: Integer", "planId: Integer", "orderId: Integer",
                            "cycle: String", "status: String", "startDate: LocalDate", "endDate: LocalDate"])
    RT = ("RefreshToken", ["id: Long", "userId: Integer", "tokenHash: String", "expiresAt: LocalDateTime"])
    X, CW = cols([MOD], [RES, PLN], [PER, ORD, SUB], [ROL, USR, RT])
    d = CD(W, 30)
    y1, y2 = 0.2, 4.3
    d.box("mod", X[0], y1, *MOD, w=CW[0])
    d.box("res", X[1], y1, *RES, w=CW[1])
    d.box("per", X[2], y1, *PER, w=CW[2])
    d.box("rol", X[3], y1, *ROL, w=CW[3])
    d.box("pln", X[1], y2, *PLN, w=CW[1])
    d.box("ord", X[2], y2, *ORD, w=CW[2])
    d.box("usr", X[3], y2, *USR, w=CW[3])
    y3 = d.b["ord"]["y"] + d.b["ord"]["h"] + 0.7
    d.box("sub", X[2], y3, *SUB, w=CW[2])
    d.box("rt", X[3], y3, *RT, w=CW[3])
    bot = lambda k: d.b[k]["y"] + d.b[k]["h"]
    R = lambda i: X[i] + CW[i]
    ya = 1.1
    d.link([(R(0), ya), (X[1], ya)], "1", "0..*")               # Module - Resource
    d.link([(R(1), ya), (X[2], ya)], "1", "0..*")               # Resource - Permission
    d.link([(X[3], ya), (R(2), ya)], "1", "0..*")               # Role - Permission
    xr = X[3] + CW[3] / 2
    d.link([(xr, bot("rol")), (xr, y2)], "1", "0..*")           # Role - User
    yb = y2 + 1.0
    d.link([(X[3], yb), (R(2), yb)], "1", "0..*")               # User - PaymentOrder
    d.link([(R(1), yb), (X[2], yb)], "1", "0..*")               # Plan - PaymentOrder
    xo = X[2] + CW[2] / 2
    d.link([(xo, bot("ord")), (xo, y3)], "1", "0..1")           # PaymentOrder - Subscription
    xu = X[3] + CW[3] * 0.7
    d.link([(xu, bot("usr")), (xu, y3)], "1", "0..*")           # User - RefreshToken
    xs = R(2) + 0.5
    ys = y3 + 1.4
    yu = bot("usr") - 0.45
    d.link([(R(2), ys), (xs, ys), (xs, yu), (X[3], yu)], "0..*", "1")   # Subscription - User
    xp = X[1] + CW[1] / 2
    yp = y3 + 0.9
    d.link([(X[2], yp), (xp, yp), (xp, bot("pln"))], "0..*", "1")      # Subscription - Plan
    d.save("pl_lop_tai_khoan.png")


# ======================================================================
# PL. Lớp nhóm kho LUT, tải và bộ sưu tập
# ======================================================================
if want("kho_lut"):
    CRE = ("Creator", ["id: Integer", "name: String", "slug: String", "bio: String", "status: Integer"])
    LUT = ("Lut", ["id: Integer", "slug: String", "title: String", "creatorId: Integer", "style: String",
                   "isPremium: Integer", "status: String", "coverUrl: String", "previewType: String",
                   "fileKey: String", "downloadCount: Integer", "publishedTime: LocalDateTime"])
    CAT = ("LutCategory", ["id: Integer", "slug: String", "name: String", "groupCode: String",
                           "isPopular: Integer", "status: Integer"])
    PRE = ("UserPreference", ["id: Integer", "userId: Integer", "categoryId: Integer"])
    CF = ("LutColorFeature", ["id: Integer", "lutId: Integer", "brightness: Double", "contrast: Double",
                              "saturation: Double", "warmth: Double", "tint: Double", "isMono: Integer"])
    USR = ("User", ["id: Integer", "name: String", "email: String"])
    DL = ("DownloadLog", ["id: Integer", "userId: Integer", "lutId: Integer", "planCode: String", "ip: String"])
    TAG = ("LutTag", ["lutId: Integer", "tag: String"])
    CI = ("CollectionItem", ["collectionId: Integer", "lutId: Integer"])
    COL = ("LutCollection", ["id: Integer", "userId: Integer", "name: String"])
    X, CW = cols([CRE, CF, TAG], [LUT, CI], [CAT, DL, COL], [PRE, USR])
    d = CD(W, 30)
    bot = lambda k: d.b[k]["y"] + d.b[k]["h"]
    R = lambda i: X[i] + CW[i]
    d.box("cre", X[0], 0.2, *CRE, w=CW[0])
    d.box("lut", X[1], 0.2, *LUT, w=CW[1])
    d.box("cat", X[2], 0.2, *CAT, w=CW[2])
    d.box("pre", X[3], 0.2, *PRE, w=CW[3])
    d.box("cf", X[0], bot("cre") + 0.6, *CF, w=CW[0])
    d.box("usr", X[3], bot("pre") + 0.9, *USR, w=CW[3])
    d.box("dl", X[2], bot("cat") + 0.7, *DL, w=CW[2])
    y3 = max(bot("cf"), bot("lut"), bot("dl")) + 0.75
    d.box("tag", X[0], y3, *TAG, w=CW[0])
    d.box("ci", X[1], y3, *CI, w=CW[1])
    d.box("col", X[2], y3, *COL, w=CW[2])
    ya = 1.1
    d.link([(R(0), ya), (X[1], ya)], "1", "0..*")                # Creator - Lut
    d.link([(R(1), ya), (X[2], ya)], "0..*", "1..*")             # Lut - LutCategory (lut_category_map)
    d.link([(X[3], ya), (R(2), ya)], "0..*", "1")                # UserPreference - LutCategory
    xu = X[3] + CW[3] / 2
    d.link([(xu, bot("pre")), (xu, d.b["usr"]["y"])], "0..*", "1")      # UserPreference - User
    yc = d.b["cf"]["y"] + 0.9
    d.link([(R(0), yc), (X[1], yc)], "0..1", "1")                # LutColorFeature - Lut
    yd = d.b["usr"]["y"] + 1.0
    d.link([(X[2], yd), (R(1), yd)], "0..*", "1")                # DownloadLog - Lut
    d.link([(R(2), yd), (X[3], yd)], "0..*", "1")                # DownloadLog - User
    xg = R(0) + 0.5
    yt = y3 + 0.85
    yl = bot("lut") - 0.4
    d.link([(R(0), yt), (xg, yt), (xg, yl), (X[1], yl)], "0..*", "1")   # LutTag - Lut
    xl = X[1] + CW[1] / 2
    d.link([(xl, y3), (xl, bot("lut"))], "0..*", "1")             # CollectionItem - Lut
    yi = y3 + 0.85
    d.link([(X[2], yi), (R(1), yi)], "1", "0..*")                # LutCollection - CollectionItem
    d.link([(R(2), yi), (xu, yi), (xu, bot("usr"))], "0..*", "1")        # LutCollection - User
    d.save("pl_lop_kho_lut.png")


# ======================================================================
# PL. Lớp nhóm gợi ý và đánh giá
# ======================================================================
if want("goi_y"):
    USR = ("User", ["id: Integer", "name: String", "email: String"])
    EV = ("UserEvent", ["id: Long", "userId: Integer", "anonId: String", "eventType: String", "lutId: Integer",
                        "value: String", "impressionId: Long", "createdTime: LocalDateTime"])
    LUT = ("Lut", ["id: Integer", "slug: String", "title: String"])
    SIM = ("LutSimilarity", ["id: Integer", "lutId: Integer", "similarLutId: Integer", "score: Double"])
    IMP = ("RecImpression", ["id: Long", "userId: Integer", "anonId: String", "placement: String",
                             "variant: String", "strategy: String", "lutIds: List<Integer>",
                             "createdTime: LocalDateTime"])
    RUN = ("RecEvalRun", ["id: Integer", "batchCode: String", "dataset: String", "algorithm: String",
                          "scenario: String", "params: Map", "metrics: Map", "userCount: Integer"])
    TST = ("RecEvalTest", ["id: Integer", "batchCode: String", "scenario: String", "metric: String", "k: Integer",
                           "algorithmA: String", "algorithmB: String", "meanDiff: Double", "pValue: Double",
                           "pHolm: Double", "conclusion: String"])
    X, CW = cols([USR, IMP], [EV], [LUT, RUN], [SIM, TST])
    d = CD(W, 30)
    bot = lambda k: d.b[k]["y"] + d.b[k]["h"]
    R = lambda i: X[i] + CW[i]
    d.box("usr", X[0], 0.2, *USR, w=CW[0])
    d.box("ev", X[1], 0.2, *EV, w=CW[1])
    d.box("lut", X[2], 0.2, *LUT, w=CW[2])
    d.box("sim", X[3], 0.2, *SIM, w=CW[3])
    d.box("imp", X[0], bot("usr") + 1.0, *IMP, w=CW[0])
    y2 = bot("ev") + 0.8
    d.box("run", X[2], y2, *RUN, w=CW[2])
    d.box("tst", X[3], y2, *TST, w=CW[3])
    ya = 1.0
    d.link([(R(0), ya), (X[1], ya)], "0..1", "0..*")             # User - UserEvent
    d.link([(R(1), ya), (X[2], ya)], "0..*", "0..1")             # UserEvent - Lut
    d.link([(X[3], 0.95), (R(2), 0.95)], "0..*", "1")            # LutSimilarity.lutId - Lut
    d.link([(X[3], 1.7), (R(2), 1.7)], "0..*", "1")              # LutSimilarity.similarLutId - Lut
    xu = X[0] + CW[0] / 2
    d.link([(xu, bot("usr")), (xu, d.b["imp"]["y"])], "0..1", "0..*")   # User - RecImpression
    xe = X[1] + CW[1] / 2
    ye = d.b["imp"]["y"] + 1.2
    d.link([(xe, bot("ev")), (xe, ye), (R(0), ye)], "0..*", "0..1")    # UserEvent - RecImpression
    d.save("pl_lop_goi_y.png")
