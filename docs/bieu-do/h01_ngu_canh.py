"""Hình 2.1. Biểu đồ ngữ cảnh (DeMarco–Yourdon)."""
import math

from common import FS, Canvas, text_w, wrap

W, H = 15.5, 9.5
CX, CY, R = W / 2, 5.0, 1.6
BOX_W = 2.1
GAP = 1.3  # khoảng cách giữa hai đường của cùng một tác nhân
BEND = 3.95  # chiều dài đoạn nằm ngang
LABEL_FS = FS

c = Canvas(W, H)
c.circle(CX, CY, R, lw=1.0)
c.text(CX, CY - 0.55, "0", fs=11, weight="bold")
c.text(CX, CY + 0.15, "Hệ thống\nDownBeat", fs=11, weight="bold")


def on_circle(deg):
    a = math.radians(deg)
    return (CX + R * math.cos(a), CY - R * math.sin(a))


def actor(name, side, y_top_line, ang_top, ang_bot, lbl_top, lbl_bot, top_is_in):
    """side: 'l' hoặc 'r'. Hai đường ngang ở y_top_line và y_top_line + GAP."""
    y1, y2 = y_top_line, y_top_line + GAP
    if side == "l":
        bx = 0.1
        edge = bx + BOX_W
        bend = edge + BEND
    else:
        bx = W - 0.1 - BOX_W
        edge = bx
        bend = edge - BEND
    by = y1 - 0.45
    bh = (y2 - y1) + 0.9
    c.rect(bx, by, BOX_W, bh, lw=1.0)
    c.text(bx + BOX_W / 2, by + bh / 2, name, fs=10, weight="bold")
    for y, ang, lbl, is_in in ((y1, ang_top, lbl_top, top_is_in), (y2, ang_bot, lbl_bot, not top_is_in)):
        tgt = on_circle(ang)
        if is_in:
            c.arrow([(edge, y), (bend, y), tgt], kind="filled")
        else:
            c.arrow([tgt, (bend, y), (edge, y)], kind="filled")
        avail = BEND - 0.25
        t = lbl
        assert text_w(t, LABEL_FS) <= avail + 0.01, lbl
        c.text((edge + bend) / 2, y - 0.08, t, fs=LABEL_FS, va="bottom")


# trái
actor("Khách\nvãng lai", "l", 1.45, 112, 140,
      "Thông tin đăng ký,\ntừ khoá tìm kiếm,\nsự kiện xem LUT",
      "Danh sách, chi tiết LUT,\ngợi ý, bảng giá", True)
actor("Thành viên", "l", 7.3, 220, 245,
      "Thông tin đăng nhập,\nsở thích màu, yêu cầu tải,\nđơn mua gói",
      "Token, link tải, link\nthanh toán, thông tin gói", True)
# phải
actor("Quản trị\nviên", "r", 1.45, 68, 40,
      "Dữ liệu LUT, file .cube,\nlệnh xuất bản, phân quyền,\nlệnh khoá tài khoản",
      "Bảng số liệu, đặc trưng\nmàu, kết quả đánh giá", True)
actor("payOS", "r", 7.3, 320, 295,
      "Webhook kết quả thanh\ntoán, trạng thái link",
      "Yêu cầu tạo link thanh\ntoán (mã đơn, số tiền)", True)

c.save("h2_01_ngu_canh.png")
