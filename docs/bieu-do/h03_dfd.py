"""Hình 2.3. Biểu đồ luồng dữ liệu mức đỉnh (DeMarco–Yourdon)."""
import math

from common import Canvas, text_w

W = 15.5
R = 1.12  # bán kính tiến trình
PX = 7.8  # tâm tiến trình
EX0, EW = 0.1, 1.95  # hộp tác nhân
SX0, SX1 = 10.95, 15.45  # kho dữ liệu
ROW = 2.62
TOP = 0.45
FL = 8.5  # cỡ chữ nhãn luồng

# (mã, tên tiến trình, [(tác nhân, nhãn vào, nhãn ra)], kho, nhãn kho)
ROWS = [
    ("1.0", "Quản lý\ntài khoản",
     [("Khách vãng lai", "Thông tin đăng ký", "Token đăng nhập"),
      ("Thành viên", "Thông tin đăng nhập, sở thích", "Token, thông tin tài khoản")],
     "D1", "Tài khoản,\ntoken"),
    ("7.0", "Quản trị\nngười dùng,\nphân quyền",
     [("Quản trị viên", "Lệnh khoá, chức vụ, quyền", "Danh sách tài khoản, quyền")],
     "D1", "Chức vụ,\nquyền"),
    ("2.0", "Quản lý\nkho LUT",
     [("Khách vãng lai", "Từ khoá, bộ lọc", "Danh sách, chi tiết LUT"),
      ("Quản trị viên", "Dữ liệu LUT, file .cube", "Đặc trưng màu, trạng thái LUT")],
     "D2", "Thông tin\nLUT, tệp"),
    ("4.0", "Tải LUT và\nbộ sưu tập",
     [("Thành viên", "Yêu cầu tải, bộ sưu tập", "Link tải, danh sách bộ sưu tập")],
     "D4", "Lượt tải,\nbộ sưu tập"),
    ("3.0", "Gói và\nthanh toán",
     [("Thành viên", "Đơn mua gói", "Link thanh toán, thông tin gói"),
      ("payOS", "Webhook kết quả thanh toán", "Yêu cầu tạo link thanh toán")],
     "D3", "Đơn hàng,\nthuê bao"),
    ("5.0", "Gợi ý theo\nnội dung",
     [("Khách vãng lai", "Sự kiện hành vi", "Danh sách gợi ý"),
      ("Thành viên", "Lệnh không quan tâm", "Gợi ý cá nhân, câu giải thích")],
     "D5", "Sự kiện,\nchỉ mục"),
    ("6.0", "Thống kê và\nđánh giá",
     [("Quản trị viên", "Khoảng thời gian, lô đánh giá", "Bảng số liệu, kết quả đánh giá")],
     "D6", "Kết quả\nđánh giá"),
]

STORES = {
    "D1": ("Người dùng, phân quyền", "user_app, refresh_token,\nrole, permission,\nresource, module"),
    "D2": ("Kho LUT và tệp", "lut, creator, lut_category,\nlut_category_map, lut_tag,\nlut_color_feature; MinIO"),
    "D3": ("Gói, đơn hàng, thuê bao", "plan, payment_order,\nsubscription"),
    "D4": ("Tải, bộ sưu tập, sở thích", "download_log, collection,\ncollection_item,\nuser_preference"),
    "D5": ("Sự kiện, chỉ mục gợi ý", "user_event,\nrec_impression,\nlut_similarity"),
    "D6": ("Kết quả đánh giá", "rec_eval_run,\nrec_eval_test"),
}
DUP = {"Khách vãng lai", "Thành viên", "Quản trị viên"}

H = TOP + ROW * len(ROWS) + 0.1
c = Canvas(W, H)


def circle_x(cy, y, side=-1):
    dy = y - cy
    return PX + side * math.sqrt(R * R - dy * dy)


def entity(name, x, y, h):
    c.rect(x, y, EW, h, lw=0.9)
    c.text(x + EW / 2, y + h / 2, name.replace("Khách vãng lai", "Khách\nvãng lai").replace("Quản trị viên", "Quản trị\nviên"), fs=9, weight="bold")
    if name in DUP:
        s = 0.28
        c.line([(x + EW - s, y + h), (x + EW, y + h - s)], lw=0.9, z=4)


def label(x0, x1, y, s):
    avail = abs(x1 - x0) - 0.2
    if text_w(s, FL) > avail:
        print("  ⚠ nhãn dài", s, round(text_w(s, FL), 2), round(avail, 2))
    c.text((x0 + x1) / 2, y - 0.06, s, fs=FL, va="bottom")


store_drawn = {}
row_y = []
for i, (code, name, ents, store, slabel) in enumerate(ROWS):
    cy = TOP + ROW * i + ROW / 2 - 0.15
    row_y.append(cy)
    c.circle(PX, cy, R, lw=1.0)
    c.text(PX, cy - R + 0.38, code, fs=9.5, weight="bold")
    c.text(PX, cy + 0.22, name, fs=9)
    # tác nhân
    if len(ents) == 1:
        offs = [(-0.3, 0.3)]
    else:
        offs = [(-0.84, -0.3), (0.3, 0.84)]
    for (ename, lin, lout), (o1, o2) in zip(ents, offs):
        y1, y2 = cy + o1, cy + o2
        bx1 = EX0 + EW
        entity(ename, EX0, y1 - 0.25, (y2 - y1) + 0.5)
        xa = circle_x(cy, y1)
        xb = circle_x(cy, y2)
        c.arrow([(bx1, y1), (xa, y1)], kind="filled")
        label(bx1, xa, y1, lin)
        c.arrow([(xb, y2), (bx1, y2)], kind="filled")
        label(bx1, xb, y2, lout)

# kho dữ liệu
store_rows = {}
for i, r in enumerate(ROWS):
    store_rows.setdefault(r[3], []).append(i)
for sid, idxs in store_rows.items():
    ys = [row_y[i] for i in idxs]
    sy = sum(ys) / len(ys)
    title, tables = STORES[sid]
    h = 1.6
    c.line([(SX0, sy - h / 2), (SX1, sy - h / 2)], lw=1.0)
    c.line([(SX0, sy + h / 2), (SX1, sy + h / 2)], lw=1.0)
    c.text(SX0 + 0.25, sy - h / 2 + 0.27, sid + "  " + title, fs=8.5, weight="bold", ha="left")
    c.text(SX0 + 0.25, sy - h / 2 + 0.5, tables, fs=7.5, ha="left", va="top", style="italic")
    assert text_w(tables, 7.5, style="italic") < SX1 - SX0 - 0.35, tables
    assert text_w(sid + "  " + title, 8.5, weight="bold") < SX1 - SX0 - 0.3, title
    for i in idxs:
        cy = row_y[i]
        lbl = ROWS[i][4]
        if abs(cy - sy) < 1e-6:
            x0 = PX + R
            c.line([(x0, cy), (SX0, cy)])
            c.head((x0, cy), (SX0, cy), "filled")
            c.head((SX0, cy), (x0, cy), "filled")
            c.text((x0 + SX0) / 2, cy - 0.06, lbl, fs=FL, va="bottom")
        else:
            # hai tiến trình dùng chung một kho: đi ngang rồi bẻ chéo vào đầu kho
            up = cy < sy
            ys_ = sy - 0.3 if up else sy + 0.3
            x0 = PX + R
            bend = SX0 - 0.75
            c.line([(x0, cy), (bend, cy), (SX0, ys_)])
            c.head((x0, cy), (bend, cy), "filled")
            c.head((SX0, ys_), (bend, cy), "filled")
            c.text((x0 + bend) / 2, cy - 0.06, lbl, fs=FL, va="bottom")

c.save("h2_03_dfd.png")
