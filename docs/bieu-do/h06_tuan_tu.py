"""Biểu đồ tuần tự (UML 2). Tên lớp, API, bảng lấy đúng từ mã nguồn."""
import sys

from common import Seq

W = 17.5  # thu về 15,5 cm khi chèn: chữ 8 pt còn 7,1 pt
ONLY = sys.argv[1:]


def want(name):
    return not ONLY or any(o in name for o in ONLY)


# ======================================================================
# Hình 2.5. Đăng nhập — AuthController.login, LoginAttemptService,
# UserService.verifyPassword / issueTokens, RefreshTokenService.issue
# ======================================================================
if want("dang_nhap"):
    s = Seq(W, 27, [
        ("tv", "Thành viên", "actor"),
        ("ui", ":LoginForm", "boundary"),
        ("ctl", ":AuthController", "control"),
        ("la", ":LoginAttempt\nService", "control"),
        ("us", ":UserService", "control"),
        ("rt", ":RefreshToken\nService", "control"),
        ("db", ":MySQL", "entity"),
    ], [0.95, 3.2, 6.0, 9.05, 11.9, 14.4, 16.85])
    s.activate("tv")
    s.call("tv", "ui", "Nhập email, mật khẩu")
    s.call("ui", "ctl", "POST /user/authenticate")
    s.call("ctl", "us", "getUserByEmail(email)")
    s.db("us", "db", "SELECT user_app", "userDb")
    s.ret("us", "ctl", "userDb")
    s.void("ctl", "la", "checkNotLocked(email)")
    f = s.frame("alt", "[sai từ 10 lần trong 15 phút]", 1.75, 17.4, gx=6.35)
    s.ret("ctl", "ui", "429 LOGIN_TOO_MANY_ATTEMPTS", pop=False)
    s.else_(f, "[chưa bị chặn]")
    s.void("ctl", "us", "verifyPassword(user, userDb)")
    g = s.frame("alt", "[sai mật khẩu]", 1.95, 17.25, gx=6.35)
    s.void("ctl", "la", "onFailure(email)")
    s.ret("ctl", "ui", "400 sai tài khoản hoặc mật khẩu", pop=False)
    s.else_(g, "[đúng mật khẩu]")
    s.void("ctl", "la", "onSuccess(email)")
    s.self_call("ctl", "kiểm tra active")
    s.call("ctl", "us", "issueTokens(userDb)")
    s.self_call("us", "tạo access token JWT")
    s.call("us", "rt", "issue(userId)")
    s.db("rt", "db", "INSERT refresh_token (hash SHA-256)")
    s.ret("rt", "us", "refreshToken")
    s.ret("us", "ctl", "TokenResponse")
    s.ret("ctl", "ui", "200 {token, refreshToken}", pop=False)
    s.end(g)
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ui", "tv", "Lời chào, menu tài khoản")
    s.deactivate("tv")
    s.finish("h2_05_tt_dang_nhap.png")


# ======================================================================
# Hình 2.6. Tải LUT — LutDownloadController, LutDownloadService.download,
# FileStorageService (MinIO), download_log
# ======================================================================
if want("tai_lut"):
    s = Seq(W, 40, [
        ("tv", "Thành viên", "actor"),
        ("ui", ":LutDetail", "boundary"),
        ("ctl", ":LutDownload\nController", "control"),
        ("sv", ":LutDownload\nService", "control"),
        ("fs", ":FileStorage\nService", "control"),
        ("mn", ":MinIO", "entity"),
        ("db", ":MySQL", "entity"),
    ], [0.85, 2.75, 5.8, 8.85, 12.35, 14.65, 16.85])
    s.activate("tv")
    s.call("tv", "ui", "Bấm Tải xuống")
    s.call("ui", "ctl", "POST /lut/download {lutId}")
    s.call("ctl", "sv", "download(userId, lutId, ip, ngày)")
    s.db("sv", "db", "SELECT lut đã xuất bản", "lut")
    s.db("sv", "db", "SELECT subscription, plan", "gói đang dùng")
    f = s.frame("alt", "[LUT Premium và gói không cho tải]", 1.6, 17.35, gx=9.0)
    s.ret("sv", "ctl", "PLAN_REQUIRED", pop=False)
    s.ret("ctl", "ui", "403 PLAN_REQUIRED", pop=False)
    s.else_(f, "[được phép tải]")
    s.call("sv", "fs", "existsPrivate(zipKey)")
    s.ret("fs", "sv", "có / không")
    g = s.frame("opt", "[chưa có tệp .zip]", 7.75, 17.2, gx=9.0)
    s.call("sv", "fs", "readPrivate(fileKey)")
    s.db("fs", "mn", "đọc tệp .cube", "byte[]")
    s.ret("fs", "sv", "byte[]")
    s.self_call("sv", "LutPackage.zip(...)")
    s.call("sv", "fs", "putPrivate(zipKey, zip)")
    s.db("fs", "mn", "ghi tệp .zip")
    s.ret("fs", "sv")
    s.end(g)
    s.call("sv", "fs", "presignPrivateGet(zipKey, 5 phút)")
    s.ret("fs", "sv", "URL ký sẵn")
    s.db("sv", "db", "INSERT download_log, UPDATE lut.download_count")
    s.self_call("sv", "phát sự kiện tải LUT")
    s.ret("sv", "ctl", "DownloadLog")
    s.ret("ctl", "ui", "200 {fileName, url}", pop=False)
    s.call("ui", "mn", "GET URL ký sẵn")
    s.ret("mn", "ui", "tệp .zip")
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ui", "tv", "Lưu tệp, báo tải xong")
    s.deactivate("tv")
    s.finish("h2_06_tt_tai_lut.png")


# ======================================================================
# Hình 2.7. Tạo đơn mua gói — OrderController.create, OrderService.create,
# PayosClient.createLink
# ======================================================================
if want("tao_don"):
    s = Seq(W, 40, [
        ("tv", "Thành viên", "actor"),
        ("ui", ":CheckoutPanel", "boundary"),
        ("ctl", ":OrderController", "control"),
        ("sv", ":OrderService", "control"),
        ("pc", ":PayosClient", "control"),
        ("po", "payOS", "system"),
        ("db", ":MySQL", "entity"),
    ], [0.85, 2.95, 5.75, 8.4, 11.6, 14.6, 16.85])
    s.activate("tv")
    s.call("tv", "ui", "Chọn gói, chu kỳ, bấm Thanh toán")
    s.call("ui", "ctl", "POST /order/create {planCode, cycle}")
    s.call("ctl", "sv", "create(userId, request)")
    s.db("sv", "db", "SELECT plan theo planCode", "plan")
    s.db("sv", "db", "SELECT subscription đang hiệu lực", "gói hiện tại")
    f = s.frame("alt", "[gói mới rẻ hơn, gói cũ còn trên 3 ngày]", 1.45, 17.35, gx=9.0)
    s.ret("sv", "ctl", "PLAN_ACTIVE", pop=False)
    s.ret("ctl", "ui", "400 PLAN_ACTIVE", pop=False)
    s.else_(f, "[hợp lệ]")
    s.self_call("sv", "tính amount theo cycle")
    s.db("sv", "db", "INSERT payment_order (PENDING)", "orderCode")
    s.call("sv", "pc", "createLink(orderCode, amount, returnUrl, cancelUrl)")
    s.call("pc", "po", "POST /v2/payment-requests")
    s.ret("po", "pc", "checkoutUrl, paymentLinkId")
    s.ret("pc", "sv", "kết quả link")
    g = s.frame("alt", "[payOS báo lỗi]", 1.6, 17.2, gx=9.0)
    s.db("sv", "db", "UPDATE payment_order CANCELLED")
    s.ret("sv", "ctl", "lỗi gọi payOS", pop=False)
    s.ret("ctl", "ui", "502 lỗi cổng thanh toán", pop=False)
    s.else_(g, "[tạo link thành công]")
    s.db("sv", "db", "UPDATE payos_payment_link_id, checkout_url")
    s.ret("sv", "ctl", "OrderResponse")
    s.ret("ctl", "ui", "200 {code, amount, checkoutUrl}", pop=False)
    s.end(g)
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ui", "tv", "Chuyển tới trang thanh toán payOS")
    s.deactivate("tv")
    s.finish("h2_07_tt_tao_don.png")


# ======================================================================
# Hình 2.8. Webhook payOS và trang kết quả — PayosWebhookController,
# PayosWebhookService.handleWebhook, PaymentActivationService.activate,
# PaymentResultPage hỏi GET /order/get mỗi 2 giây
# ======================================================================
if want("webhook"):
    s = Seq(W, 40, [
        ("po", "payOS", "system"),
        ("wc", ":PayosWebhook\nController", "control"),
        ("ws", ":PayosWebhook\nService", "control"),
        ("pa", ":PaymentActivation\nService", "control"),
        ("pg", ":PaymentResult\nPage", "boundary"),
        ("oc", ":OrderController", "control"),
        ("db", ":MySQL", "entity"),
    ], [1.0, 3.55, 6.5, 9.3, 11.8, 14.3, 16.85])
    s.activate("po")
    s.call("po", "wc", "POST /payment/payos/webhook")
    s.call("wc", "ws", "handleWebhook(body)")
    s.self_call("ws", "PayosSignature.verify(...)")
    f = s.frame("alt", "[sai chữ ký]", 0.1, 17.35, gx=1.35)
    s.ret("ws", "wc", "lỗi chữ ký", pop=False)
    s.ret("wc", "po", "400 sai chữ ký", pop=False)
    s.else_(f, "[đúng chữ ký]")
    s.db("ws", "db", "SELECT payment_order theo orderCode", "order")
    g = s.frame("alt", "[số tiền lệch]", 5.2, 17.2, gx=6.85)
    s.self_call("ws", "ghi log, bỏ qua")
    s.else_(g, "[khớp số tiền]")
    s.call("ws", "pa", "activate(order, reference, payload)")
    s.db("pa", "db", "UPDATE payment_order SET status='PAID' WHERE status='PENDING'", "số dòng")
    h = s.frame("opt", "[số dòng = 1, không phải webhook lặp]", 8.05, 17.05, gx=9.65)
    s.db("pa", "db", "SELECT subscription FOR UPDATE", "gói hiện tại")
    s.db("pa", "db", "INSERT / UPDATE subscription")
    s.end(h)
    s.ret("pa", "ws")
    s.end(g)
    s.ret("ws", "wc")
    s.ret("wc", "po", "200")
    s.end(f)
    s.deactivate("po", gap=0.2)
    s.activate("pg")
    lp = s.frame("loop", "[đơn còn PENDING, mỗi 2 giây]", 10.6, 17.35, gx=12.1)
    s.call("pg", "oc", "GET /order/get")
    s.db("oc", "db", "SELECT payment_order", "order")
    s.ret("oc", "pg", "trạng thái đơn")
    s.end(lp)
    s.deactivate("pg")
    s.finish("h2_08_tt_webhook.png")


# ======================= PHỤ LỤC =======================

# Làm mới phiên — axiosInstance (interceptor 401), AuthController.refresh,
# UserService.refresh, RefreshTokenService.consume / issue
if want("lam_moi"):
    s = Seq(W, 40, [
        ("tv", "Thành viên", "actor"),
        ("ax", ":axiosInstance", "boundary"),
        ("ctl", ":AuthController", "control"),
        ("us", ":UserService", "control"),
        ("rt", ":RefreshToken\nService", "control"),
        ("db", ":MySQL", "entity"),
    ], [0.95, 3.4, 6.2, 8.9, 11.6, 16.9])
    s.activate("tv")
    s.call("tv", "ax", "Thao tác cần đăng nhập")
    s.self_call("ax", "nhận 401 vì access token hết hạn")
    s.call("ax", "ctl", "POST /auth/refresh {refreshToken}")
    s.call("ctl", "us", "refresh(refreshToken)")
    s.call("us", "rt", "consume(refreshToken)")
    s.db("rt", "db", "SELECT refresh_token theo hash", "bản ghi")
    f = s.frame("alt", "[không có hoặc đã hết hạn]", 2.3, 17.3, gx=12.0)
    s.ret("rt", "us", "lỗi token", pop=False)
    s.ret("us", "ctl", "lỗi token", pop=False)
    s.ret("ctl", "ax", "401", pop=False)
    s.else_(f, "[hợp lệ]")
    s.db("rt", "db", "DELETE refresh_token (dùng một lần)")
    s.ret("rt", "us", "userId")
    s.db("us", "db", "SELECT user_app", "user")
    g = s.frame("alt", "[tài khoản đã bị khoá]", 2.45, 17.15, gx=12.0)
    s.call("us", "rt", "revokeAll(userId)")
    s.db("rt", "db", "DELETE refresh_token của user")
    s.ret("rt", "us")
    s.ret("us", "ctl", "lỗi token", pop=False)
    s.ret("ctl", "ax", "401", pop=False)
    s.else_(g, "[đang hoạt động]")
    s.call("us", "rt", "issue(userId)")
    s.db("rt", "db", "INSERT refresh_token")
    s.ret("rt", "us", "refreshToken mới")
    s.ret("us", "ctl", "TokenResponse")
    s.ret("ctl", "ax", "200 {token, refreshToken}", pop=False)
    s.self_call("ax", "gửi lại yêu cầu ban đầu")
    s.end(g)
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ax", "tv", "Kết quả thao tác")
    s.deactivate("tv")
    s.finish("pl_tt_lam_moi_phien.png")


# Đăng ký và chọn phong cách — AccountController.register (AccountService ->
# UserService.register), merge-anon gọi không chờ, AccountController.savePreference
if want("dang_ky"):
    s = Seq(W, 40, [
        ("kh", "Khách vãng lai", "actor"),
        ("rf", ":RegisterForm", "boundary"),
        ("pp", ":PreferencePanel", "boundary"),
        ("ac", ":AccountController", "control"),
        ("us", ":UserService", "control"),
        ("rc", ":Recommend\nController", "control"),
        ("db", ":MySQL", "entity"),
    ], [1.15, 3.25, 5.7, 8.4, 11.1, 13.85, 16.85])
    s.activate("kh")
    s.call("kh", "rf", "Nhập họ tên, email, mật khẩu")
    s.call("rf", "ac", "POST /account/register")
    s.call("ac", "us", "register(request)")
    s.self_call("us", "kiểm tra họ tên, email, PasswordPolicy")
    s.db("us", "db", "SELECT role mặc định, user_app theo email", "role, user")
    f = s.frame("alt", "[email đã tồn tại]", 1.75, 17.35, gx=11.55)
    s.ret("us", "ac", "EMAIL_EXISTS", pop=False)
    s.ret("ac", "rf", "400 EMAIL_EXISTS", pop=False)
    s.else_(f, "[hợp lệ]")
    s.self_call("us", "BCrypt.hashpw(...)")
    s.db("us", "db", "INSERT user_app", "userId")
    s.self_call("us", "issueTokens(user)")
    s.db("us", "db", "INSERT refresh_token")
    s.ret("us", "ac", "TokenResponse")
    s.ret("ac", "rf", "200 {token, refreshToken}", pop=False)
    s.call("rf", "rc", "POST /recommend/merge-anon {anonId}", kind="open")
    s.db("rc", "db", "UPDATE user_event (mergeAnon)")
    s.deactivate("rc", gap=0.1)
    s.end(f)
    s.deactivate("ac", gap=0.1)
    s.ret("rf", "kh", "Mở hộp thoại chọn phong cách")
    s.call("kh", "pp", "Chọn tối đa 12 phong cách, bấm Lưu")
    s.call("pp", "ac", "POST /account/preference {slugs}")
    s.db("ac", "db", "preferenceService.save: DELETE, INSERT user_preference")
    s.ret("ac", "pp", "200")
    s.ret("pp", "kh", "Đóng hộp thoại")
    s.deactivate("kh")
    s.finish("pl_tt_dang_ky.png")


# Xuất bản LUT — LutAdminController.publish, LutAdminService.publish,
# LutIndexListener (sau commit, cùng luồng) -> LutIndexService.rebuild
if want("xuat_ban"):
    s = Seq(W, 40, [
        ("qt", "Quản trị viên", "actor"),
        ("ui", ":LutDetailPage", "boundary"),
        ("ctl", ":LutAdminController", "control"),
        ("sv", ":LutAdminService", "control"),
        ("ix", ":LutIndexService", "control"),
        ("db", ":MySQL", "entity"),
    ], [1.0, 3.85, 6.75, 9.75, 12.8, 16.4])
    s.activate("qt")
    s.call("qt", "ui", "Bấm Xuất bản")
    s.call("ui", "ctl", "POST /lut/publish/{id}")
    s.call("ctl", "sv", "publish(id)")
    s.db("sv", "db", "SELECT lut, lut_tag, lut_category_map, lut_color_feature", "dữ liệu LUT")
    s.self_call("sv", "checkPublishable(...)")
    f = s.frame("alt", "[thiếu ảnh, tệp hoặc nhãn]", 2.2, 17.3, gx=10.1)
    s.ret("sv", "ctl", "lỗi thiếu điều kiện", pop=False)
    s.ret("ctl", "ui", "400 kèm mã lỗi", pop=False)
    s.else_(f, "[đủ điều kiện]")
    s.db("sv", "db", "UPDATE lut SET status='PUBLISHED'")
    s.self_call("sv", "publishEvent(LutCatalogChangedEvent)")
    s.call("sv", "ix", "rebuild(reason) sau commit")
    s.db("ix", "db", "SELECT LUT đã xuất bản (listPublishedForIndex)", "danh sách LUT")
    s.self_call("ix", "topSimilar(...)")
    s.db("ix", "db", "DELETE, INSERT lut_similarity (replaceAll)")
    s.self_call("ix", "currentIndex.set(...)")
    s.ret("ix", "sv")
    s.ret("sv", "ctl", "Lut")
    s.ret("ctl", "ui", "200", pop=False)
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ui", "qt", "Trạng thái Đã xuất bản")
    s.deactivate("qt")
    s.finish("pl_tt_xuat_ban.png")


# Gợi ý "Dành cho bạn" — RecommendController.forYou, RecommendService.forYou,
# UserProfileService.profileOf, LutIndexService.current
if want("for_you"):
    s = Seq(W, 40, [
        ("kh", "Khách vãng lai", "actor"),
        ("ui", ":ForYouSection", "boundary"),
        ("ctl", ":Recommend\nController", "control"),
        ("rs", ":Recommend\nService", "control"),
        ("up", ":UserProfile\nService", "control"),
        ("ix", ":LutIndex\nService", "control"),
        ("db", ":MySQL", "entity"),
    ], [1.15, 3.4, 5.7, 8.65, 11.3, 13.85, 16.6])
    s.activate("kh")
    s.call("kh", "ui", "Mở trang chủ")
    s.call("ui", "ctl", "POST /recommend/public/for-you")
    s.call("ctl", "rs", "forYou(userId, request)")
    s.call("rs", "up", "profileOf(userId, anonId)")
    s.call("up", "ix", "current()")
    s.ret("ix", "up", "chỉ mục")
    f = s.frame("opt", "[hồ sơ chưa có trong bộ nhớ đệm]", 9.75, 17.35, gx=10.95)
    s.db("up", "db", "SELECT user_event,\ncollection_item, download_log,\npayment_order, user_preference", "tín hiệu")
    s.self_call("up", "ProfileBuilder.build(...)")
    s.end(f)
    s.ret("up", "rs", "UserProfile")
    s.db("rs", "db", "SELECT subscription", "gói")
    s.self_call("rs", "Recommender.recommend(...)")
    s.db("rs", "db", "SELECT lut theo danh sách id", "LUT")
    s.self_call("rs", "ReasonBuilder: lý do gợi ý")
    s.db("rs", "db", "INSERT rec_impression", "impressionId")
    s.ret("rs", "ctl", "RecommendResult")
    s.ret("ctl", "ui", "200 {items, impressionId}")
    s.ret("ui", "kh", "Mục Dành cho bạn")
    s.deactivate("kh")
    s.finish("pl_tt_danh_cho_ban.png")


# Khoá tài khoản — UserAdminController.lock, UserAdminService.lock
if want("khoa"):
    s = Seq(W, 40, [
        ("qt", "Quản trị viên", "actor"),
        ("ui", ":LockUserDialog", "boundary"),
        ("ctl", ":UserAdmin\nController", "control"),
        ("sv", ":UserAdmin\nService", "control"),
        ("rt", ":RefreshToken\nService", "control"),
        ("us", ":UserService", "control"),
        ("db", ":MySQL", "entity"),
    ], [0.95, 3.4, 6.2, 8.95, 11.6, 14.1, 16.75])
    s.activate("qt")
    s.call("qt", "ui", "Xác nhận khoá")
    s.call("ui", "ctl", "POST /user/lock/{id}")
    s.call("ctl", "sv", "lock(caller, id)")
    s.db("sv", "db", "SELECT user_app theo id", "tài khoản đích")
    s.self_call("sv", "checkTarget(...)")
    f = s.frame("alt", "[tự khoá mình hoặc không đủ quyền]", 1.85, 17.35, gx=9.4)
    s.ret("sv", "ctl", "BAD_REQUEST", pop=False)
    s.ret("ctl", "ui", "400", pop=False)
    s.else_(f, "[hợp lệ]")
    s.db("sv", "db", "UPDATE user_app SET active = 0")
    s.call("sv", "rt", "revokeAll(id)")
    s.db("rt", "db", "DELETE refresh_token")
    s.ret("rt", "sv")
    s.void("sv", "us", "evictAuthUser(id)")
    s.db("sv", "db", "SELECT tài khoản sau cập nhật", "UserAdminItem")
    s.ret("sv", "ctl", "UserAdminItem")
    s.ret("ctl", "ui", "200", pop=False)
    s.end(f)
    s.deactivate("ctl", gap=0.1)
    s.ret("ui", "qt", "Trạng thái Đã khoá")
    s.deactivate("qt")
    s.finish("pl_tt_khoa_tai_khoan.png")
