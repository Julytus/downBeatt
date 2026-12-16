"""Phụ lục: biểu đồ use case phân rã cho 7 nhóm chức năng."""
from uc_lib import UC

W = 15.5
ROW = 1.2


def frame(n_rows, title, left_actor=True, right_actor=False, top=1.25):
    h = top + ROW * n_rows + 0.15
    x0 = 2.15 if left_actor else 0.15
    x1 = 13.35 if right_actor else W - 0.15
    return UC(W, h, (x0, 0.1, x1, h - 0.1), title=title), (lambda r: top + ROW * r)


# ---------- 1. Quản lý tài khoản ----------
d, y = frame(7, "Quản lý tài khoản")
L, M = 5.2, 10.6
d.uc("dk", L, y(0), "Đăng ký tài khoản", 3.4)
d.uc("dn", L, y(2), "Đăng nhập", 3.4)
d.uc("dx", L, y(3), "Đăng xuất", 3.4)
d.uc("lm", L, y(4), "Làm mới phiên", 3.4)
d.uc("xem", L, y(5), "Xem thông tin tài khoản", 3.4)
d.uc("sua", L, y(6), "Sửa sở thích màu", 3.4)
d.uc("st", M, y(0), "Chọn sở thích màu sau đăng ký", 3.6)
d.uc("gop", M, y(1), "Gộp lịch sử ẩn danh", 3.6)
d.uc("khoa", M, y(3), "Tạm chặn đăng nhập sai nhiều lần", 3.6)
d.actor("khach", 1.0, y(0.9), "Khách\nvãng lai")
d.actor("tv", 1.0, y(4.6), "Thành\nviên")
d.generalize("tv", "khach")
for u in ("dk", "dn"):
    d.assoc("khach", u)
for u in ("dx", "lm", "xem", "sua"):
    d.assoc("tv", u)
d.extend("st", "dk", sa="l", sb="r")
d.include("dk", "gop", sa="r", sb="l")
d.include("dn", "gop", sa="r", sb="l")
d.extend("khoa", "dn", sa="l", sb="r")
d.save("pl_uc1_tai_khoan.png")

# ---------- 2. Quản lý kho LUT ----------
d, y = frame(7, "Quản lý kho LUT", right_actor=True)
L, M, R = 3.75, 7.75, 11.75
UW = 2.65
d.uc("ds", L, y(0), "Xem danh sách LUT", UW)
d.uc("tk", L, y(1), "Tìm kiếm LUT", UW)
d.uc("ct", L, y(2), "Xem chi tiết LUT", UW)
d.uc("loc", M, y(0), "Lọc, sắp xếp LUT", UW)
d.uc("gytk", M, y(1), "Gợi ý từ khoá", UW)
d.uc("xt", M, y(2), "Xem trước trước/sau, video", UW)
d.uc("them", R, y(0), "Thêm LUT nháp", UW)
d.uc("sua", R, y(1), "Sửa thông tin LUT", UW)
d.uc("xoa", R, y(2), "Xoá LUT", UW)
d.uc("tl", R, y(3), "Tải lên tệp .cube, ảnh, video", UW)
d.uc("xb", R, y(4), "Xuất bản LUT", UW)
d.uc("an", R, y(5), "Ẩn LUT", UW)
d.uc("xdt", R, y(6), "Xem đặc trưng màu", UW)
d.uc("do", M, y(3), "Đo đặc trưng màu", UW)
d.uc("dk", M, y(4), "Kiểm tra điều kiện xuất bản", UW)
d.uc("tl2", M, y(6), "Tính lại đặc trưng màu", UW)
d.actor("khach", 0.95, y(1), "Khách\nvãng lai")
d.actor("qtv", 14.6, y(3), "Quản trị\nviên")
for u in ("ds", "tk", "ct"):
    d.assoc("khach", u)
for u in ("them", "sua", "xoa", "tl", "xb", "an", "xdt"):
    d.assoc("qtv", u)
d.extend("loc", "ds", sa="l", sb="r")
d.extend("gytk", "tk", sa="l", sb="r")
d.extend("xt", "ct", sa="l", sb="r")
d.extend("do", "tl", sa="r", sb="l")
d.include("xb", "dk", sa="l", sb="r")
d.extend("tl2", "xdt", sa="r", sb="l")
d.save("pl_uc2_kho_lut.png")

# ---------- 3. Gói và thanh toán ----------
d, y = frame(9, "Gói và thanh toán", right_actor=True)
L, M, R = 3.75, 7.75, 11.75
d.uc("bg", L, y(0), "Xem bảng giá", UW)
d.uc("mua", L, y(2), "Mua gói", UW)
d.uc("kq", L, y(4), "Xem kết quả thanh toán", UW)
d.uc("goi", L, y(6), "Xem gói của tôi", UW)
d.uc("ls", L, y(7), "Xem lịch sử đơn hàng", UW)
d.uc("huy", L, y(8), "Huỷ gói (tắt tự gia hạn)", UW)
d.uc("gh", M, y(1), "Gia hạn gói", UW)
d.uc("nc", M, y(2), "Nâng cấp gói", UW)
d.uc("link", M, y(3), "Tạo link thanh toán", UW)
d.uc("ds", M, y(4), "Đối soát trạng thái đơn", UW)
d.uc("huydon", M, y(5), "Huỷ đơn chờ thanh toán", UW)
d.uc("wh", R, y(6.5), "Nhận kết quả thanh toán", UW)
d.uc("kh", M, y(7.5), "Kích hoạt gói", UW)
d.actor("tv", 0.95, y(4), "Thành\nviên")
d.actor("payos", 14.5, y(4.8), "payOS")
for u in ("bg", "mua", "kq", "goi", "ls", "huy"):
    d.assoc("tv", u)
d.assoc("payos", "link")
d.assoc("payos", "wh")
d.extend("gh", "mua", sa="l", sb="t", via=[(L, y(1))])
d.extend("nc", "mua", sa="l", sb="r")
d.include("mua", "link", sa="b", sb="l", via=[(L, y(3))])
d.extend("ds", "kq", sa="l", sb="r")
d.extend("huydon", "kq", sa="l", sb="b", via=[(L, y(5))])
d.include("wh", "kh", sa="b", sb="r", via=[(R, y(7.5))])
d.save("pl_uc3_goi_thanh_toan.png")

# ---------- 4. Tải LUT và bộ sưu tập ----------
d, y = frame(7, "Tải LUT và bộ sưu tập")
L, M = 5.0, 10.6
d.uc("tai", L, y(0), "Tải LUT", 3.4)
d.uc("xem", L, y(2), "Xem bộ sưu tập", 3.4)
d.uc("tao", L, y(3), "Tạo bộ sưu tập", 3.4)
d.uc("doi", L, y(4), "Đổi tên bộ sưu tập", 3.4)
d.uc("xoa", L, y(5), "Xoá bộ sưu tập", 3.4)
d.uc("them", L, y(6), "Thêm, bỏ LUT trong bộ", 3.4)
d.uc("kt", M, y(0), "Kiểm tra gói còn hạn", 3.6)
d.uc("nc", M, y(1), "Nâng cấp gói", 3.6)
d.uc("gh", M, y(3), "Kiểm tra giới hạn 3 bộ", 3.6)
d.actor("tv", 1.0, y(3), "Thành\nviên")
for u in ("tai", "xem", "tao", "doi", "xoa", "them"):
    d.assoc("tv", u)
d.include("tai", "kt", sa="r", sb="l")
d.extend("nc", "tai", sa="l", sb="b", via=[(L, y(1))])
d.include("tao", "gh", sa="r", sb="l")
d.save("pl_uc4_tai_bo_suu_tap.png")

# ---------- 5. Gợi ý theo nội dung ----------
d, y = frame(7, "Gợi ý theo nội dung", right_actor=True)
L, M, R = 3.75, 7.75, 11.75
d.uc("fy", L, y(0), "Nhận gợi ý “Dành cho bạn”", UW)
d.uc("lq", L, y(1), "Xem LUT liên quan", UW)
d.uc("sk", L, y(2), "Ghi sự kiện hành vi", UW)
d.uc("kqt", L, y(4), "Không quan tâm một gợi ý", UW)
d.uc("xls", L, y(6), "Xoá lịch sử gợi ý", UW)
d.uc("hs", M, y(0.5), "Dựng hồ sơ người dùng", UW)
d.uc("ht", M, y(5.2), "Hoàn tác", UW)
d.uc("ch", R, y(2.5), "Xem cấu hình gợi ý", UW)
d.uc("rb", R, y(3.5), "Tính lại chỉ mục tương đồng", UW)
d.actor("khach", 0.95, y(1), "Khách\nvãng lai")
d.actor("tv", 0.95, y(5), "Thành\nviên")
d.actor("qtv", 14.5, y(3), "Quản trị\nviên")
d.generalize("tv", "khach")
for u in ("fy", "lq", "sk"):
    d.assoc("khach", u)
for u in ("kqt", "xls"):
    d.assoc("tv", u)
for u in ("ch", "rb"):
    d.assoc("qtv", u)
d.include("fy", "hs", sa="r", sb="l", label_side=1)
d.include("lq", "hs", sa="r", sb="l", label_side=-1)
d.extend("ht", "kqt", sa="l", sb="r")
d.save("pl_uc5_goi_y.png")

# ---------- 6. Thống kê và đánh giá ----------
d, y = frame(7, "Thống kê và đánh giá")
L, M = 5.0, 10.6
d.uc("sl", L, y(0), "Xem bảng số liệu", 3.4)
d.uc("tt", L, y(1), "Xem chỉ số gợi ý trực tuyến", 3.4)
d.uc("th", L, y(2), "Thử hồ sơ khách", 3.4)
d.uc("kq", L, y(4), "Xem kết quả đánh giá", 3.4)
d.uc("bc", L, y(6), "Xem báo cáo kiểm định", 3.4)
d.uc("ky", M, y(0), "Đổi kỳ theo ngày, tháng", 3.6)
d.uc("ss", M, y(3.5), "So sánh hai lần chạy", 3.6)
d.uc("loc", M, y(4.5), "Lọc theo kịch bản", 3.6)
d.uc("md", M, y(6), "Tải báo cáo Markdown", 3.6)
d.actor("qtv", 1.0, y(3), "Quản trị\nviên")
for u in ("sl", "tt", "th", "kq", "bc"):
    d.assoc("qtv", u)
d.extend("ky", "sl", sa="l", sb="r")
d.extend("ss", "kq", sa="l", sb="r")
d.extend("loc", "kq", sa="l", sb="r")
d.extend("md", "bc", sa="l", sb="r")
d.save("pl_uc6_thong_ke.png")

# ---------- 7. Người dùng và phân quyền ----------
d, y = frame(9, "Người dùng và phân quyền")
L, M = 5.0, 10.6
d.uc("ds", L, y(0), "Xem danh sách tài khoản", 3.4)
d.uc("ct", L, y(1), "Xem chi tiết tài khoản", 3.4)
d.uc("khoa", L, y(2), "Khoá tài khoản", 3.4)
d.uc("mo", L, y(3), "Mở khoá tài khoản", 3.4)
d.uc("cv", L, y(4), "Đổi chức vụ", 3.4)
d.uc("qlcv", L, y(5), "Quản lý chức vụ", 3.4)
d.uc("qltn", L, y(6), "Quản lý tài nguyên", 3.4)
d.uc("qlm", L, y(7), "Quản lý module", 3.4)
d.uc("pq", L, y(8), "Phân quyền theo tài nguyên", 3.4)
d.uc("ktd", M, y(3.5), "Kiểm tra tài khoản đích", 3.6)
d.uc("th", M, y(1.2), "Thu hồi phiên đăng nhập", 3.6)
d.actor("qtv", 1.0, y(4), "Quản trị\nviên")
for u in ("ds", "ct", "khoa", "mo", "cv", "qlcv", "qltn", "qlm", "pq"):
    d.assoc("qtv", u)
d.include("khoa", "th", sa="r", sb="l", lt=0.45)
d.include("khoa", "ktd", sa="r", sb="l", lt=0.42)
d.include("mo", "ktd", sa="r", sb="l", lt=0.62)
d.include("cv", "ktd", sa="r", sb="l", label_side=-1, lt=0.45)
d.save("pl_uc7_nguoi_dung.png")
