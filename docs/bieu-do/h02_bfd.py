"""Hình 2.2. Biểu đồ phân rã chức năng (BFD)."""
from common import Canvas, text_h, text_w, wrap

GROUPS = [
    ("1. Quản lý tài khoản", ["1.1 Đăng ký tài khoản", "1.2 Đăng nhập, đăng xuất", "1.3 Làm mới phiên",
                             "1.4 Chọn sở thích màu"]),
    ("2. Quản lý kho LUT", ["2.1 Xem, lọc, tìm kiếm LUT", "2.2 Xem chi tiết, xem trước", "2.3 Thêm, sửa, xoá LUT",
                           "2.4 Tải lên file .cube, ảnh, video", "2.5 Xuất bản, ẩn LUT", "2.6 Đo đặc trưng màu"]),
    ("3. Gói và thanh toán", ["3.1 Xem bảng giá", "3.2 Tạo đơn mua gói", "3.3 Nhận webhook payOS",
                             "3.4 Kích hoạt, gia hạn, nâng cấp gói", "3.5 Xem gói, lịch sử đơn", "3.6 Huỷ gói",
                             "3.7 Hết hạn đơn, gói hằng ngày"]),
    ("4. Tải LUT và bộ sưu tập", ["4.1 Tải LUT", "4.2 Tạo, sửa, xoá bộ sưu tập", "4.3 Thêm, bớt LUT trong bộ"]),
    ("5. Gợi ý theo nội dung", ["5.1 Ghi sự kiện hành vi", "5.2 Gộp phiên ẩn danh", "5.3 Gợi ý “Dành cho bạn”",
                               "5.4 Gợi ý LUT liên quan", "5.5 Không quan tâm", "5.6 Xoá lịch sử",
                               "5.7 Dựng chỉ mục tương đồng"]),
    ("6. Thống kê và đánh giá", ["6.1 Bảng số liệu", "6.2 Chỉ số gợi ý trực tuyến", "6.3 Thử hồ sơ khách",
                                "6.4 Kết quả đánh giá thuật toán", "6.5 Báo cáo kiểm định"]),
    ("7. Người dùng và phân quyền", ["7.1 Xem danh sách, chi tiết tài khoản", "7.2 Khoá, mở khoá tài khoản",
                                    "7.3 Đổi chức vụ", "7.4 Quản lý chức vụ", "7.5 Quản lý tài nguyên, module",
                                    "7.6 Phân quyền"]),
]

W = 15.5
COL = (W - 0.2) / len(GROUPS)
GW = COL - 0.18
FS_G, FS_C = 8.5, 8
CHILD_W = GW - 0.26
ROOT_Y, ROOT_H = 0.15, 0.75
GY = 1.75
c = Canvas(W, 13)

# gốc
rw = text_w("HỆ THỐNG DOWNBEAT", 10, weight="bold") + 0.8
c.rect(W / 2 - rw / 2, ROOT_Y, rw, ROOT_H, lw=1.0)
c.text(W / 2, ROOT_Y + ROOT_H / 2, "HỆ THỐNG DOWNBEAT", fs=10, weight="bold")
bus_y = ROOT_Y + ROOT_H + 0.4
c.line([(W / 2, ROOT_Y + ROOT_H), (W / 2, bus_y)])

xs = [0.1 + COL * i + COL / 2 for i in range(len(GROUPS))]
c.line([(xs[0], bus_y), (xs[-1], bus_y)])

# chiều cao hộp nhóm chung
g_texts = [wrap(g, GW - 0.2, FS_G) for g, _ in GROUPS]
GH = max(text_h(t, FS_G) for t in g_texts) + 0.25
bottom = 0
for (g, children), x, gt in zip(GROUPS, xs, g_texts):
    c.line([(x, bus_y), (x, GY)])
    c.rect(x - GW / 2, GY, GW, GH, lw=0.9)
    c.text(x, GY + GH / 2, gt, fs=FS_G, weight="bold")
    spine_x = x - GW / 2 + 0.1
    y = GY + GH + 0.25
    last_mid = None
    for ch in children:
        t = wrap(ch, CHILD_W - 0.3, FS_C)
        assert text_w(t, FS_C) <= CHILD_W - 0.2, ch
        h = text_h(t, FS_C) + 0.2
        bx = spine_x + 0.16
        c.rect(bx, y, CHILD_W, h)
        c.text(bx + 0.08, y + h / 2, t, fs=FS_C, ha="left")
        mid = y + h / 2
        c.line([(spine_x, mid), (bx, mid)])
        last_mid = mid
        y += h + 0.18
    c.line([(spine_x, GY + GH), (spine_x, last_mid)])
    bottom = max(bottom, y)

H = bottom + 0.05
c.ax.set_ylim(H, 0)
c.fig.set_size_inches(W / 2.54, H / 2.54)
c.save("h2_02_bfd.png")
