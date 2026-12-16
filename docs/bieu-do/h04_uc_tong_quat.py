"""Hình 2.4. Biểu đồ use case tổng quát."""
from uc_lib import UC

W, H = 15.5, 13.5
d = UC(W, H, (2.2, 0.1, 13.3, H - 0.1))

LX, MX, RX = 4.55, 7.75, 10.95
UW = 3.5
ys = [1.35 + 1.22 * i for i in range(10)]

# cột trái: khách hàng
d.uc("xem", LX, ys[0], "Xem, tìm kiếm LUT", UW)
d.uc("goiy", LX, ys[1], "Nhận gợi ý LUT", UW)
d.uc("dangky", LX, ys[2], "Đăng ký tài khoản", UW)
d.uc("tai", LX, ys[4], "Tải LUT", UW)
d.uc("bst", LX, ys[5], "Quản lý bộ sưu tập", UW)
d.uc("sothich", LX, ys[6], "Quản lý sở thích màu", UW)
d.uc("mua", LX, ys[7], "Mua, gia hạn gói", UW)
d.uc("goicuatoi", LX, ys[8], "Quản lý gói của tôi", UW)
d.uc("khonggt", LX, ys[9], "Quản lý lịch sử gợi ý", UW)
# giữa: dùng chung
d.uc("dangnhap", LX, ys[3], "Đăng nhập, đăng xuất", UW)
# cột phải: quản trị
d.uc("qllut", RX, ys[0], "Quản lý kho LUT", UW)
d.uc("thongke", RX, ys[1], "Xem thống kê,\nđánh giá gợi ý", UW)
d.uc("qtgoiy", RX, ys[2], "Quản trị gợi ý", UW)
d.uc("taikhoan", RX, ys[4], "Quản lý tài khoản\nngười dùng", UW)
d.uc("phanquyen", RX, ys[5], "Quản lý phân quyền", UW)
d.uc("thanhtoan", RX, ys[8], "Xử lý kết quả thanh toán", UW)

d.actor("khach", 0.85, ys[1] - 0.1, "Khách\nvãng lai")
d.actor("tv", 0.85, ys[6] - 0.1, "Thành\nviên")
d.actor("qtv", 14.6, ys[3] + 0.14, "Quản trị\nviên")
d.actor("payos", 14.45, 10.0, "payOS")
d.generalize("tv", "khach")

for u in ("xem", "goiy", "dangky"):
    d.assoc("khach", u)
for u in ("dangnhap", "tai", "bst", "sothich", "mua", "goicuatoi", "khonggt"):
    d.assoc("tv", u)
for u in ("qllut", "thongke", "qtgoiy", "dangnhap", "taikhoan", "phanquyen"):
    d.assoc("qtv", u)
d.assoc("payos", "thanhtoan")
d.assoc("payos", "mua")

d.save("h2_04_uc_tong_quat.png")
