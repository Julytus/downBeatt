"""Biểu đồ hoạt động (UML) có làn. Bước lấy từ luồng thật trong mã nguồn."""
import sys

from common import Act

ONLY = sys.argv[1:]


def want(name):
    return not ONLY or any(o in name for o in ONLY)


# ======================================================================
# Hình 2.9. Tải LUT — use-lut-download.ts, LutDownloadService.download
# ======================================================================
if want("tai_lut"):
    a = Act(15.5, 30, ["Thành viên", "Hệ thống DownBeat", "MinIO"], lane_w=[4.3, 6.9, 4.2])
    T, H, M = a.cx(0), 6.45, a.cx(2)   # cột chính
    HS = 9.85                           # cột phụ trong làn hệ thống
    a.start("s", T, 1.3)
    a.action("a1", T, 2.35, "Bấm Tải xuống ở trang LUT", w=3.8)
    a.decision("d1", H, 2.35)
    a.action("x1", HS, 3.55, "Mở hộp thoại đăng ký", w=2.5)
    a.final("f1", HS, 4.65)
    a.action("a2", H, 3.95, "Kiểm tra LUT đã xuất bản và gói đang dùng", w=3.6)
    a.decision("d2", H, 5.45)
    a.action("x2", HS, 6.6, "Mở hộp thoại nâng cấp gói", w=2.5)
    a.final("f2", HS, 7.75)
    a.decision("d3", H, 8.65)
    a.action("m1", M, 8.65, "Đọc tệp .cube", w=2.8)
    a.action("h1", HS, 9.95, "Đóng gói tệp .zip", w=2.5)
    a.action("m2", M, 11.25, "Lưu tệp .zip", w=2.8)
    a.merge("g1", H, 12.45)
    a.action("a3", H, 13.65, "Tạo URL ký sẵn 5 phút", w=3.6)
    a.action("a4", H, 14.95, "Ghi download_log, tăng lượt tải", w=3.6)
    a.action("t2", T, 16.2, "Tải tệp qua URL ký sẵn", w=3.8)
    a.action("m3", M, 17.4, "Trả tệp .zip", w=2.8)
    a.action("t3", T, 18.6, "Lưu tệp, xem hộp thoại tải xong", w=3.8)
    a.final("f3", T, 19.75)

    a.edge("s", "a1")
    a.edge("a1", "d1", "r", "l")
    a.edge("d1", "x1", "r", "t", label="[chưa đăng nhập]", via=[(HS, 2.35)])
    a.edge("x1", "f1")
    a.edge("d1", "a2", label="[đã đăng nhập]")
    a.edge("a2", "d2")
    a.edge("d2", "x2", "r", "t", via=[(HS, 5.45)], label="[Premium, gói không cho tải]",
           lpos=(H + 0.55, 5.2))
    a.edge("x2", "f2")
    a.edge("d2", "d3", label="[được tải]")
    a.edge("d3", "m1", "r", "l", label="[chưa có .zip]")
    a.edge("m1", "h1", "b", "r", via=[(M, 9.95)])
    a.edge("h1", "m2", "b", "l", via=[(HS, 11.25)])
    a.edge("m2", "g1", "b", "r", via=[(M, 12.45)])
    a.edge("d3", "g1", label="[đã có .zip]")
    a.edge("g1", "a3")
    a.edge("a3", "a4")
    a.edge("a4", "t2", "b", "r", via=[(H, 16.2)])
    a.edge("t2", "m3", "b", "l", via=[(T, 17.4)])
    a.edge("m3", "t3", "b", "r", via=[(M, 18.6)])
    a.edge("t3", "f3")
    a.save("h2_09_hd_tai_lut.png", 20.3)


# ======================================================================
# Hình 2.10. Mua gói và nhận kết quả thanh toán — OrderService.create,
# PayosWebhookService, PaymentActivationService.activate
# ======================================================================
if want("mua_goi"):
    a = Act(15.5, 30, ["Thành viên", "Hệ thống DownBeat", "payOS"], lane_w=[3.7, 8.4, 3.3])
    T, H, P = a.cx(0), a.cx(1), a.cx(2)
    L, R = H - 2.6, H + 2.6
    a.start("s", T, 1.3)
    a.action("t1", T, 2.35, "Chọn gói, chu kỳ, bấm Thanh toán", w=3.2)
    a.action("h1", H, 2.35, "Kiểm tra điều kiện, tạo đơn PENDING", w=3.4)
    a.action("p1", P, 2.35, "Tạo link thanh toán", w=2.8)
    a.action("t2", T, 3.75, "Quét mã VietQR, chuyển khoản", w=3.2)
    a.action("p2", P, 5.0, "Gửi webhook kết quả", w=2.8)
    a.action("h2", H, 6.2, "Kiểm tra chữ ký và số tiền", w=3.8)
    a.decision("d1", H, 7.5)
    a.action("x1", R + 0.15, 7.5, "Ghi log, bỏ qua", w=2.4)
    a.final("f1", R + 0.15, 8.6)
    a.action("h3", H, 9.05, "Cập nhật đơn PENDING sang PAID", w=3.4)
    a.decision("d2", H, 10.45)
    a.final("f2", R + 0.15, 10.45)
    a.decision("d3", H, 11.95)
    a.action("b1", L, 13.5, "Tạo gói mới ACTIVE", w=2.5)
    a.action("b2", H, 13.5, "Cộng thêm thời hạn gói", w=2.4)
    a.action("b3", R, 13.5, "Huỷ gói cũ, quy đổi ngày còn lại, tạo gói mới", w=2.5)
    a.merge("g1", H, 15.05)
    a.action("t3", T, 16.25, "Xem gói mới ở trang kết quả", w=3.2)
    a.final("f3", T, 17.35)

    a.edge("s", "t1")
    a.edge("t1", "h1", "r", "l")
    a.edge("h1", "p1", "r", "l")
    a.edge("p1", "t2", "b", "r", via=[(P, 3.75)])
    a.edge("t2", "p2", "b", "l", via=[(T, 5.0)])
    a.edge("p2", "h2", "b", "r", via=[(P, 6.2)])
    a.edge("h2", "d1")
    a.edge("d1", "x1", "r", "l", label="[sai]")
    a.edge("x1", "f1")
    a.edge("d1", "h3", label="[đúng]")
    a.edge("h3", "d2")
    a.edge("d2", "f2", "r", "l", label="[đơn đã xử lý]")
    a.edge("d2", "d3", label="[cập nhật được]")
    a.edge("d3", "b1", "l", "t", label="[chưa có gói]")
    a.edge("d3", "b2", label="[cùng gói]")
    a.edge("d3", "b3", "r", "t", label="[khác gói]")
    a.edge("b1", "g1", "b", "l", via=[(L, 15.05)])
    a.edge("b2", "g1")
    a.edge("b3", "g1", "b", "r", via=[(R, 15.05)])
    a.edge("g1", "t3", "b", "r", via=[(H, 16.25)])
    a.edge("t3", "f3")
    a.save("h2_10_hd_mua_goi.png", 17.9)


# ======================================================================
# Hình 2.11. Xuất bản LUT — LutAdminService.upload / publish, LutIndexService
# ======================================================================
if want("xuat_ban"):
    a = Act(15.5, 30, ["Quản trị viên", "Hệ thống DownBeat"], lane_w=[5.8, 9.6])
    Q, H = a.cx(0), a.cx(1)
    a.start("s", Q, 1.3)
    a.action("q1", Q, 2.35, "Nhập thông tin LUT, nhãn, phong cách", w=4.3)
    a.merge("g1", Q, 3.55)
    a.action("q2", Q, 4.75, "Tải lên tệp .cube, ảnh xem trước", w=4.3)
    a.action("h1", H, 4.75, "Lưu tệp lên MinIO, đo đặc trưng màu", w=4.8)
    a.action("q3", Q, 6.05, "Bấm Xuất bản", w=4.3)
    a.action("h2", H, 7.25, "Kiểm tra điều kiện xuất bản", w=4.8)
    a.decision("d1", H, 8.5)
    a.action("q4", Q, 8.5, "Xem mã lỗi, bổ sung nội dung", w=4.3)
    a.action("h3", H, 9.8, "Đặt trạng thái PUBLISHED", w=4.8)
    a.action("h4", H, 11.0, "Dựng lại chỉ mục gợi ý, ghi lut_similarity", w=4.8)
    a.action("q5", Q, 12.2, "Thấy trạng thái Đã xuất bản", w=4.3)
    a.final("f", Q, 13.3)

    a.edge("s", "q1")
    a.edge("q1", "g1")
    a.edge("g1", "q2")
    a.edge("q2", "h1", "r", "l")
    a.edge("h1", "q3", "b", "r", via=[(H, 6.05)])
    a.edge("q3", "h2", "b", "l", via=[(Q, 7.25)])
    a.edge("h2", "d1")
    a.edge("d1", "q4", "l", "r", label="[thiếu ảnh, tệp hoặc nhãn]")
    a.edge("q4", "g1", "l", "l", via=[(0.45, 8.5), (0.45, 3.55)])
    a.edge("d1", "h3", label="[đủ điều kiện]")
    a.edge("h3", "h4")
    a.edge("h4", "q5", "b", "r", via=[(H, 12.2)])
    a.edge("q5", "f")
    a.save("h2_11_hd_xuat_ban.png", 13.85)


# ======================= PHỤ LỤC =======================

# Đăng ký — RegisterForm, UserService.register, PreferencePanel (onboarding)
if want("dang_ky"):
    a = Act(15.5, 30, ["Khách vãng lai", "Hệ thống DownBeat"], lane_w=[6.6, 8.8])
    K, H = a.cx(0), a.cx(1)
    a.start("s", K, 1.3)
    a.action("k1", K, 2.35, "Mở hộp thoại đăng ký", w=4.3)
    a.merge("g1", K, 3.55)
    a.action("k2", K, 4.75, "Nhập họ tên, email, mật khẩu", w=4.3)
    a.action("h1", H, 4.75, "Kiểm tra họ tên, email, độ mạnh mật khẩu, email trùng", w=4.6)
    a.decision("d1", H, 6.2)
    a.action("k3", K, 6.2, "Xem thông báo lỗi", w=4.3)
    a.action("h2", H, 7.5, "Băm mật khẩu, tạo user_app", w=4.6)
    a.action("h3", H, 8.9, "Cấp access token và refresh token", w=4.6)
    a.action("h4", H, 10.3, "Gộp lịch sử ẩn danh vào tài khoản (không chờ)", w=4.6)
    a.action("k4", K, 11.7, "Chọn phong cách màu yêu thích", w=4.3)
    a.decision("d2", K, 13.0)
    a.action("h5", H, 13.0, "Lưu user_preference", w=4.6)
    a.merge("g2", K, 14.4)
    a.action("k5", K, 15.55, "Tiếp tục duyệt cửa hàng", w=4.3)
    a.final("f", K, 16.65)

    a.edge("s", "k1")
    a.edge("k1", "g1")
    a.edge("g1", "k2")
    a.edge("k2", "h1", "r", "l")
    a.edge("h1", "d1")
    a.edge("d1", "k3", "l", "r", label="[sai hoặc email đã có]")
    a.edge("k3", "g1", "l", "l", via=[(0.45, 6.2), (0.45, 3.55)])
    a.edge("d1", "h2", label="[hợp lệ]")
    a.edge("h2", "h3")
    a.edge("h3", "h4")
    a.edge("h4", "k4", "b", "r", via=[(H, 11.7)])
    a.edge("k4", "d2")
    a.edge("d2", "h5", "r", "l", label="[bấm Lưu]")
    a.edge("d2", "g2", label="[bấm Bỏ qua]")
    a.edge("h5", "g2", "b", "r", via=[(H, 14.4)])
    a.edge("g2", "k5")
    a.edge("k5", "f")
    a.save("pl_hd_dang_ky.png", 17.2)


# Sinh danh sách "Dành cho bạn" — RecommendService.forYou / rank,
# UserProfileService.profileOf, ProfileBuilder, Recommender
if want("goi_y"):
    a = Act(15.5, 30, ["Khách, thành viên", "Hệ thống DownBeat"], lane_w=[4.6, 10.8])
    U, H = a.cx(0), a.cx(1)
    L, R = H - 2.75, H + 2.75
    a.start("s", U, 1.3)
    a.action("u1", U, 2.35, "Mở trang chủ", w=3.6)
    a.action("h1", H, 2.35, "Xác định userId hoặc anonId", w=4.6)
    a.decision("d1", H, 3.65)
    a.action("h2", R, 4.95, "Gom tín hiệu: sự kiện, yêu thích, lượt tải, đơn mua, sở thích", w=4.6)
    a.action("h3", R, 6.45, "Dựng hồ sơ, chọn chiến lược", w=4.6)
    a.merge("g1", H, 7.65)
    a.decision("d2", H, 8.9)
    a.action("h4", L, 10.25, "Xếp theo lượt tải 30 ngày gần nhất", w=4.4)
    a.action("h5", R, 10.25, "Xếp theo độ tương đồng với hồ sơ", w=4.4)
    a.merge("g2", H, 11.6)
    a.action("h6", H, 12.8, "Lấy thông tin LUT, sinh lý do gợi ý", w=4.6)
    a.action("h7", H, 14.0, "Ghi rec_impression", w=4.6)
    a.action("u2", U, 15.2, "Xem mục Dành cho bạn", w=3.6)
    a.final("f", U, 16.3)

    a.edge("s", "u1")
    a.edge("u1", "h1", "r", "l")
    a.edge("h1", "d1")
    a.edge("d1", "h2", "r", "t", via=[(R, 3.65)], label="[chưa có hồ sơ hợp lệ]")
    a.edge("h2", "h3")
    a.edge("h3", "g1", "b", "r", via=[(R, 7.65)])
    a.edge("d1", "g1", label="[hồ sơ trong bộ nhớ đệm]", lpos=(H - 0.15, 4.4), lha="right")
    a.edge("g1", "d2")
    a.edge("d2", "h4", "l", "t", via=[(L, 8.9)], label="[POPULAR]")
    a.edge("d2", "h5", "r", "t", via=[(R, 8.9)], label="[PROFILE, PREFERENCE]")
    a.edge("h4", "g2", "b", "l", via=[(L, 11.6)])
    a.edge("h5", "g2", "b", "r", via=[(R, 11.6)])
    a.edge("g2", "h6")
    a.edge("h6", "h7")
    a.edge("h7", "u2", "b", "r", via=[(H, 15.2)])
    a.edge("u2", "f")
    a.save("pl_hd_goi_y.png", 16.85)


# Khoá tài khoản — LockUserDialog, UserAdminService.lock
if want("khoa"):
    a = Act(15.5, 30, ["Quản trị viên", "Hệ thống DownBeat"], lane_w=[6.6, 8.8])
    Q, H = a.cx(0), a.cx(1)
    a.start("s", Q, 1.3)
    a.action("q1", Q, 2.35, "Chọn tài khoản, bấm Khoá", w=4.3)
    a.action("q2", Q, 3.55, "Xác nhận trong hộp thoại", w=4.3)
    a.action("h1", H, 4.75, "Kiểm tra tài khoản đích", w=4.6)
    a.decision("d1", H, 6.0)
    a.action("q3", Q, 6.0, "Xem thông báo lỗi", w=4.3)
    a.final("f1", Q, 7.1)
    a.action("h2", H, 7.3, "Đặt active = 0 trong user_app", w=4.6)
    a.action("h3", H, 8.5, "Thu hồi mọi refresh token", w=4.6)
    a.action("h4", H, 9.7, "Xoá phiên đăng nhập trong bộ nhớ đệm", w=4.6)
    a.action("q4", Q, 10.9, "Thấy trạng thái Đã khoá", w=4.3)
    a.final("f2", Q, 12.0)

    a.edge("s", "q1")
    a.edge("q1", "q2")
    a.edge("q2", "h1", "b", "l", via=[(Q, 4.75)])
    a.edge("h1", "d1")
    a.edge("d1", "q3", "l", "r", label="[không hợp lệ]")
    a.edge("q3", "f1")
    a.edge("d1", "h2", label="[hợp lệ]")
    a.edge("h2", "h3")
    a.edge("h3", "h4")
    a.edge("h4", "q4", "b", "r", via=[(H, 10.9)])
    a.edge("q4", "f2")
    a.save("pl_hd_khoa_tai_khoan.png", 12.55)
