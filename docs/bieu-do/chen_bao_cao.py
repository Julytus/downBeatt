"""Chèn bộ biểu đồ mới vào docs/BÁO CÁO.docx (bản gốc đã sao lưu ở BÁO CÁO.bak.docx).

Chạy: python chen_bao_cao.py   (đọc từ BÁO CÁO.bak.docx, ghi ra BÁO CÁO.docx)
Sau đó cập nhật trường (mục lục, danh mục hình) bằng Word: cap_nhat_word.ps1
"""
import copy
import os
import re
import sys

import docx
from docx.shared import Cm
from docx.table import Table
from PIL import Image

sys.stdout.reconfigure(encoding="utf-8")
HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, "img")
CROP = os.path.join(HERE, "img", "_chen")
SRC = os.path.join(HERE, "..", "BÁO CÁO.bak.docx")
DST = os.path.join(HERE, "..", "BÁO CÁO.docx")
W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W14 = "http://schemas.microsoft.com/office/word/2010/wordml"


def q(tag):
    p, t = tag.split(":")
    return "{%s}%s" % ({"w": W_NS, "w14": W14}[p], t)


d = docx.Document(SRC)
P = list(d.paragraphs)


# ---------------------------------------------------------------- tiện ích
def expect(i, start):
    assert P[i].text.startswith(start), (i, P[i].text[:60], start)
    return P[i]


def clean_copy(p_el):
    e = copy.deepcopy(p_el)
    for b in list(e.iter(q("w:bookmarkStart"))) + list(e.iter(q("w:bookmarkEnd"))):
        b.getparent().remove(b)
    for el in e.iter():
        for a in (q("w14:paraId"), q("w14:textId")):
            if a in el.attrib:
                del el.attrib[a]
    return e


def set_text(p_el, text):
    """Thay toàn bộ chữ của đoạn, giữ định dạng đoạn và định dạng run đầu tiên."""
    runs = [r for r in p_el.iter(q("w:r")) if r.find(q("w:t")) is not None]
    rpr = copy.deepcopy(runs[0].find(q("w:rPr"))) if runs and runs[0].find(q("w:rPr")) is not None else None
    for ch in list(p_el):
        if ch.tag != q("w:pPr"):
            p_el.remove(ch)
    r = p_el.makeelement(q("w:r"), {})
    if rpr is not None:
        for x in list(rpr):
            if x.tag in (q("w:noProof"), q("w:webHidden")):
                rpr.remove(x)
        r.append(rpr)
    t = r.makeelement(q("w:t"), {})
    t.text = text
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    r.append(t)
    p_el.append(r)
    return p_el


TPL = {
    "normal": P[229]._p, "h1": P[553]._p, "h2": P[267]._p, "h3": P[269]._p,
    "cap": P[231]._p, "front": P[52]._p,
}


def new_par(kind, text):
    return set_text(clean_copy(TPL[kind]), text)


def crop(name):
    os.makedirs(CROP, exist_ok=True)
    im = Image.open(os.path.join(IMG, name)).convert("RGB")
    g = im.convert("L").point(lambda v: 0 if v > 245 else 255)
    box = g.getbbox()
    m = 10
    box = (max(0, box[0] - m), max(0, box[1] - m), min(im.width, box[2] + m), min(im.height, box[3] + m))
    out = os.path.join(CROP, name)
    im.crop(box).save(out, dpi=(240, 240))
    scale = 15.5 / 17.5 if ("_tt_" in name or "_lop_" in name) else 1.0
    w = (box[2] - box[0]) / 240 * 2.54 * scale
    h = (box[3] - box[1]) / 240 * 2.54 * scale
    if w > 15.5:
        h, w = h * 15.5 / w, 15.5
    return out, w, h


def fig_par(name):
    path, w, h = crop(name)
    print(f"  {name}: {w:.2f} x {h:.2f} cm")
    p = d.add_paragraph(style="FigureBox")
    p.add_run().add_picture(path, width=Cm(w))
    el = p._p
    el.getparent().remove(el)
    return el


def replace_pic(p_el, name):
    new = fig_par(name)
    p_el.addprevious(new)
    p_el.getparent().remove(p_el)
    return new


def insert_after(anchor, els):
    for e in els:
        anchor.addnext(e)
        anchor = e
    return anchor


def remove(p):
    el = p._p if hasattr(p, "_p") else p
    el.getparent().remove(el)


def table_after(cap_p):
    el = cap_p._p.getnext()
    while el is not None and el.tag != q("w:tbl"):
        el = el.getnext()
    return Table(el, d)


def add_row(tbl, values, after_row=-1):
    rows = tbl.rows
    src = rows[after_row]._tr
    tr = copy.deepcopy(src)
    src.addnext(tr)
    from docx.table import _Row
    row = _Row(tr, tbl)
    for cell, v in zip(row.cells, values):
        ps = cell._tc.findall(q("w:p"))
        for extra in ps[1:]:
            cell._tc.remove(extra)
        set_text(ps[0], v)
    return row


def renumber(p, mapping):
    """Đổi số hình trong đoạn, làm trên từng run để giữ định dạng."""
    for r in p._p.iter(q("w:t")):
        if r.text:
            r.text = re.sub(r"Hình 2\.(\d+)", lambda m: "Hình 2.%s" % mapping.get(int(m.group(1)), m.group(1)),
                            r.text)


def section(fig_items):
    """fig_items: list (kiểu, nội dung) -> danh sách phần tử."""
    out = []
    for kind, val in fig_items:
        if kind == "fig":
            out.append(fig_par(val))
        else:
            out.append(new_par(kind, val))
    return out


# ---------------------------------------------------------------- 2.3 ngữ cảnh
expect(228, "2.3. Biểu đồ ngữ cảnh")
set_text(expect(229, "Biểu đồ ngữ cảnh ở Hình 2.1")._p,
         "Biểu đồ ngữ cảnh ở Hình 2.1 xem toàn bộ DownBeat là một tiến trình duy nhất và chỉ cho thấy dữ liệu "
         "trao đổi với bốn thực thể bên ngoài. Biểu đồ dùng ký hiệu DeMarco–Yourdon [31]: hình tròn đánh số 0 là "
         "hệ thống, hình chữ nhật là thực thể ngoài, mũi tên có nhãn là luồng dữ liệu, nhãn là danh từ chỉ dữ liệu "
         "đi qua luồng.")
replace_pic(P[230]._p, "h2_01_ngu_canh.png")
set_text(expect(231, "Hình 2.1.")._p, "Hình 2.1. Biểu đồ ngữ cảnh của hệ thống DownBeat")
set_text(expect(232, "Khách hàng gồm")._p,
         "Khách vãng lai gửi thông tin đăng ký, từ khoá tìm kiếm, sự kiện xem LUT và nhận danh sách, chi tiết LUT, "
         "gợi ý, bảng giá. Thành viên gửi thêm thông tin đăng nhập, sở thích màu, yêu cầu tải và đơn mua gói, nhận "
         "lại token, link tải, link thanh toán và thông tin gói. Quản trị viên nhập dữ liệu LUT, tệp .cube, lệnh "
         "xuất bản, phân quyền, lệnh khoá tài khoản và nhận bảng số liệu, đặc trưng màu, kết quả đánh giá gợi ý. "
         "payOS nhận yêu cầu tạo link thanh toán (mã đơn, số tiền) và gửi lại webhook kết quả thanh toán cùng "
         "trạng thái link.")

# ---------------------------------------------------------------- 2.4 BFD
set_text(expect(234, "Hình 2.2 phân rã")._p,
         "Hình 2.2 phân rã hệ thống thành bảy nhóm chức năng, mỗi nhóm chia tiếp thành các chức năng con. Biểu đồ "
         "là một cây: gốc là tên hệ thống, mức một là nhóm chức năng, mức hai là chức năng con, các nút nối với nhau "
         "bằng đường thẳng không mũi tên. Đây là các chức năng đã được cài đặt và nghiệm thu; mã số nhóm được dùng "
         "lại làm số tiến trình ở biểu đồ luồng dữ liệu. Đổi mật khẩu mới có API, chưa có giao diện, nên không đưa "
         "vào biểu đồ.")
replace_pic(P[235]._p, "h2_02_bfd.png")

# ---------------------------------------------------------------- 2.5 DFD
set_text(expect(238, "Biểu đồ luồng dữ liệu mức đỉnh")._p,
         "Biểu đồ luồng dữ liệu mức đỉnh (Hình 2.3) mở tiến trình 0 của biểu đồ ngữ cảnh thành bảy tiến trình, đánh "
         "số 1.0 đến 7.0 theo bảy nhóm chức năng ở mục 2.4, cùng sáu kho dữ liệu D1 đến D6. Biểu đồ giữ ký hiệu "
         "DeMarco–Yourdon [31] như Hình 2.1: tiến trình là hình tròn ghi số và tên dạng động từ cộng đối tượng, kho "
         "dữ liệu là hai đường song song hở hai đầu ghi “D1 Tên kho”, thực thể ngoài vẽ lặp lại có gạch chéo ở góc "
         "dưới phải. Ký hiệu Gane và Sarson [12] (tiến trình là hình chữ nhật bo góc) không dùng lẫn trong cùng "
         "biểu đồ. Dưới tên mỗi kho là các bảng cơ sở dữ liệu thuộc kho đó; nhãn luồng là danh từ chỉ dữ liệu.")
replace_pic(P[239]._p, "h2_03_dfd.png")

t23 = table_after(expect(242, "Bảng 2.3."))
six = [i for i, r in enumerate(t23.rows) if r.cells[0].text.strip() == "6.0"][0]
add_row(t23, ["7.0", "Quản trị người dùng, phân quyền",
              "Xem danh sách, chi tiết tài khoản; khoá, mở khoá; đổi chức vụ; quản lý chức vụ, tài nguyên, "
              "module và quyền"], after_row=six)
t24 = table_after(expect(244, "Bảng 2.4."))
add_row(t24, ["7.0", "D1", "D3 (gói đang dùng, đơn hàng), D4 (lượt tải của tài khoản)"])

# ---------------------------------------------------------------- 2.6 use case
set_text(expect(247, "Hình 2.4 cho cái nhìn")._p,
         "Biểu đồ use case dùng ký hiệu UML: tác nhân là hình người, use case là hình elip nằm trong khung hệ thống, "
         "đường liền không mũi tên là liên kết giữa tác nhân và use case, mũi tên nét đứt ghi «include» hoặc "
         "«extend» là quan hệ giữa hai use case, đường liền có đầu tam giác rỗng là tổng quát hoá giữa hai tác nhân. "
         "Hình 2.4 chỉ vẽ các use case mức cao: Thành viên kế thừa mọi use case của Khách vãng lai, Quản trị viên "
         "làm việc với nhóm use case quản trị, payOS tham gia mua gói và xử lý kết quả thanh toán. Mỗi nhóm use case "
         "được phân rã ở Phụ lục, từ Hình PL.1 đến Hình PL.7.")
replace_pic(P[248]._p, "h2_04_uc_tong_quat.png")
set_text(expect(249, "Hình 2.4.")._p, "Hình 2.4. Biểu đồ use case tổng quát")
for i in (250, 251, 252, 253):
    remove(P[i])
set_text(expect(254, "Quan hệ include")._p,
         "Quan hệ include nghĩa là use case gốc luôn gọi use case được include (tải LUT luôn kiểm tra gói còn hạn). "
         "Quan hệ extend nghĩa là use case mở rộng chỉ xảy ra trong một điều kiện (nâng cấp gói chỉ xuất hiện khi "
         "thành viên tải LUT Premium mà gói hiện tại không cho tải). Bảng 2.5 liệt kê các use case.")
t25 = table_after(expect(255, "Bảng 2.5."))
add_row(t25, ["UC22", "Quản lý tài khoản người dùng (khoá, mở khoá, đổi chức vụ)", "Quản trị"])

# ---------------------------------------------------------------- 2.7 tuần tự
expect(267, "2.7. Biểu đồ tuần tự")
seq_intro = expect(268, "Sáu biểu đồ tuần tự")
set_text(seq_intro._p,
         "Biểu đồ tuần tự dùng ký hiệu UML 2. Đầu mỗi đường đời là hình người cho người dùng, biểu tượng boundary "
         "cho thành phần giao diện, control cho controller và service, entity cho nơi lưu dữ liệu; tên ghi dạng "
         "“:TênLớp”. Thanh dọc trên đường đời là khoảng thời gian đối tượng đang xử lý. Mũi tên liền đầu đặc là lời "
         "gọi đồng bộ, mũi tên liền đầu mở là lời gọi không chờ kết quả, mũi tên nét đứt là giá trị trả về; lời gọi "
         "được đánh số theo thứ tự. Khung alt là rẽ nhánh (các nhánh ngăn bằng nét đứt, mỗi nhánh có [điều kiện]), "
         "opt là đoạn chỉ chạy khi điều kiện đúng, loop là vòng lặp. Mọi lời gọi phía máy chủ đều đồng bộ, hệ thống "
         "không dùng hàng đợi thông điệp. Mục này trình bày bốn luồng chính; các luồng làm mới phiên, đăng ký, xuất "
         "bản LUT, gợi ý “Dành cho bạn” và khoá tài khoản nằm ở Phụ lục, từ Hình PL.8 đến Hình PL.12.")
for i in range(269, 293):
    remove(P[i])
insert_after(seq_intro._p, section([
    ("h3", "2.7.1. Đăng nhập"),
    ("normal", "Hình 2.5 mô tả luồng đăng nhập. AuthController lấy người dùng theo email rồi hỏi LoginAttemptService "
               "xem email có đang bị tạm chặn không: sai từ 10 lần trong 15 phút thì trả 429 "
               "LOGIN_TOO_MANY_ATTEMPTS. Bộ đếm số lần sai nằm trong bộ nhớ của máy chủ. Mật khẩu được so bằng "
               "BCrypt; sai thì tăng bộ đếm và trả 400. Tài khoản đã bị khoá nhận 403 LOCK_ACCOUNT ở bước kiểm tra "
               "active. Khi hợp lệ, UserService tạo access token JWT, còn RefreshTokenService sinh refresh token "
               "ngẫu nhiên và chỉ lưu giá trị băm SHA-256 vào bảng refresh_token."),
    ("fig", "h2_05_tt_dang_nhap.png"),
    ("cap", "Hình 2.5. Biểu đồ tuần tự đăng nhập"),
    ("h3", "2.7.2. Tải LUT"),
    ("normal", "Hình 2.6 là luồng tải LUT. LutDownloadService đọc LUT đã xuất bản và gói đang dùng; LUT Premium mà "
               "gói không cho tải thì trả 403 PLAN_REQUIRED và giao diện mở hộp thoại nâng cấp. Máy chủ không trả "
               "đường dẫn cố định của tệp .cube: lần tải đầu tiên đóng gói tệp thành .zip và lưu lại trên MinIO, mỗi "
               "lần tải ký một URL sống 5 phút. Lượt tải được ghi vào download_log và cộng vào lut.download_count "
               "trong cùng giao dịch; trình duyệt tải tệp thẳng từ MinIO qua URL ký sẵn."),
    ("fig", "h2_06_tt_tai_lut.png"),
    ("cap", "Hình 2.6. Biểu đồ tuần tự tải LUT"),
    ("h3", "2.7.3. Tạo đơn mua gói"),
    ("normal", "Hình 2.7 là bước tạo đơn mua gói. Số tiền do máy chủ tính từ bảng plan theo chu kỳ tháng hoặc năm, "
               "không lấy từ trình duyệt. Nếu thành viên chuyển sang gói rẻ hơn trong khi gói cũ còn trên 3 ngày, "
               "máy chủ từ chối bằng PLAN_ACTIVE. Đơn được ghi trạng thái PENDING trước, sau đó PayosClient gọi "
               "payOS để tạo link; nếu payOS lỗi, đơn chuyển CANCELLED và giao diện nhận 502 "
               "PAYMENT_GATEWAY_ERROR. Thành công thì trình duyệt chuyển sang trang thanh toán của payOS."),
    ("fig", "h2_07_tt_tao_don.png"),
    ("cap", "Hình 2.7. Biểu đồ tuần tự tạo đơn mua gói"),
    ("h3", "2.7.4. Nhận kết quả thanh toán"),
    ("normal", "Hình 2.8 là bước nhận kết quả thanh toán. payOS gọi webhook; PayosWebhookService kiểm tra chữ ký "
               "trước mọi truy vấn (sai chữ ký trả 400 INVALID_SIGNATURE), rồi đối chiếu số tiền với đơn. "
               "PaymentActivationService chạy trong một giao dịch: câu UPDATE có điều kiện status = 'PENDING' bảo "
               "đảm mỗi đơn chỉ được kích hoạt một lần dù webhook bị gửi lặp; chỉ khi cập nhật được đúng một dòng, "
               "dịch vụ mới khoá dòng thuê bao hiện tại (SELECT … FOR UPDATE) để tạo mới, gia hạn hoặc nâng cấp. "
               "Trong lúc đó trang kết quả hỏi lại trạng thái đơn mỗi 2 giây, tối đa 60 giây, qua GET /order/get; "
               "nếu đơn vẫn PENDING, OrderService còn hỏi trạng thái từ payOS để đối soát khi webhook đến chậm. "
               "Trang không dùng tham số payOS gắn trên đường dẫn."),
    ("fig", "h2_08_tt_webhook.png"),
    ("cap", "Hình 2.8. Biểu đồ tuần tự nhận kết quả thanh toán từ payOS"),
]))

# ---------------------------------------------------------------- 2.8 hoạt động
expect(293, "2.8. Biểu đồ hoạt động")
act_intro = expect(294, "Các biểu đồ hoạt động")
set_text(act_intro._p,
         "Biểu đồ hoạt động chia làn theo bên thực hiện: người dùng, hệ thống DownBeat và dịch vụ ngoài (MinIO, "
         "payOS). Chấm đen là điểm bắt đầu, chấm đen có vòng bao là điểm kết thúc, hình chữ nhật bo góc là hành "
         "động, mũi tên đầu mở là luồng điều khiển. Hình thoi có các nhánh ghi [điều kiện] là điểm quyết định; hình "
         "thoi nhận nhiều luồng vào là nút gộp, đặt ở mọi chỗ các nhánh nhập lại hoặc vòng lặp quay về. Các biểu đồ "
         "hoạt động đăng ký, sinh danh sách gợi ý và khoá tài khoản nằm ở Phụ lục, từ Hình PL.13 đến Hình PL.15.")
for i in range(295, 311):
    remove(P[i])
set_text(expect(311, "2.8.6.")._p, "2.8.4. Vòng đời đơn hàng và thuê bao")
renumber(expect(312, "Hình 2.18 là"), {18: 12})
set_text(expect(314, "Hình 2.18.")._p, "Hình 2.12. Biểu đồ trạng thái của đơn hàng và thuê bao")
insert_after(act_intro._p, section([
    ("h3", "2.8.1. Tải LUT"),
    ("normal", "Hình 2.9 nhìn luồng tải LUT theo bên thực hiện. Hai lần kiểm tra đầu (đã đăng nhập chưa, gói có cho "
               "tải LUT Premium không) dừng luồng sớm bằng hộp thoại. Nhánh đóng gói .zip chỉ chạy ở lần tải đầu "
               "tiên của mỗi LUT và gộp với nhánh đã có .zip tại một nút gộp trước bước ký URL."),
    ("fig", "h2_09_hd_tai_lut.png"),
    ("cap", "Hình 2.9. Biểu đồ hoạt động tải LUT"),
    ("h3", "2.8.2. Mua gói và xử lý webhook"),
    ("normal", "Hình 2.10 gộp hai bước mua gói và nhận webhook. Thứ tự các điểm quyết định là có chủ ý: chữ ký và số "
               "tiền được kiểm trước, rồi mới đến câu UPDATE có điều kiện; đơn đã xử lý (webhook lặp) kết thúc ngay. "
               "Chưa có gói hoặc gói đã hết hạn thì tạo gói mới; cùng gói thì cộng thêm một kỳ; khác gói thì gói cũ "
               "chuyển sang huỷ và phần giá trị còn lại được quy đổi thành số ngày dùng thêm ở gói mới. Ba nhánh gộp "
               "lại trước khi thành viên thấy gói mới ở trang kết quả."),
    ("fig", "h2_10_hd_mua_goi.png"),
    ("cap", "Hình 2.10. Biểu đồ hoạt động mua gói và xử lý webhook"),
    ("h3", "2.8.3. Xuất bản LUT"),
    ("normal", "Hình 2.11 là luồng xuất bản LUT. Khi nhận tệp .cube, máy chủ đọc, kiểm tra và đo đặc trưng màu rồi "
               "mới lưu. Khi quản trị viên bấm xuất bản, máy chủ kiểm tra đủ ảnh xem trước, tệp, đặc trưng màu, ít "
               "nhất 3 nhãn và một danh mục; thiếu thì trả mã lỗi để quản trị viên bổ sung, luồng quay về nút gộp "
               "trước bước tải lên. Sau khi trạng thái chuyển PUBLISHED và giao dịch commit, chỉ mục gợi ý và bảng "
               "lut_similarity được dựng lại ngay trong luồng xử lý yêu cầu đó (không chạy nền), nên phản hồi trả "
               "về khi chỉ mục đã cập nhật."),
    ("fig", "h2_11_hd_xuat_ban.png"),
    ("cap", "Hình 2.11. Biểu đồ hoạt động xuất bản LUT"),
]))

# ---------------------------------------------------------------- đánh lại số hình phía sau
MAP = {19: 13, 20: 14, 21: 15, 22: 16}
for i in range(315, len(P)):
    renumber(P[i], MAP)
for i in range(315, len(P)):
    m = re.search(r"Hình 2\.(\d+)", P[i].text)
    if m and int(m.group(1)) > 16:
        print("  ⚠ còn số hình cũ:", i, P[i].text[:80])

# ---------------------------------------------------------------- PHỤ LỤC
last_ref = expect(584, "[31].")
PL = [
    ("h1", "PHỤ LỤC"),
    ("normal", "Phụ lục gồm các biểu đồ chi tiết bổ sung cho Chương 2: biểu đồ use case phân rã theo nhóm chức năng, "
               "biểu đồ tuần tự và biểu đồ hoạt động của các luồng phụ, và biểu đồ lớp thực thể. Ký hiệu dùng giống "
               "các mục tương ứng ở Chương 2."),
    ("h2", "PL.1. Biểu đồ use case phân rã"),
    ("normal", "Mỗi hình dưới đây phân rã một nhóm use case của Hình 2.4 thành các use case chi tiết, dùng cùng ký "
               "hiệu UML như mục 2.6."),
    ("normal", "Hình PL.1 phân rã nhóm tài khoản. Đăng ký và đăng nhập đều include việc gộp lịch sử ẩn danh vào tài "
               "khoản; chọn sở thích màu là phần mở rộng ngay sau đăng ký, còn tạm chặn đăng nhập là phần mở rộng "
               "khi sai mật khẩu nhiều lần."),
    ("fig", "pl_uc1_tai_khoan.png"), ("cap", "Hình PL.1. Biểu đồ use case phân rã nhóm quản lý tài khoản"),
    ("normal", "Hình PL.2 phân rã nhóm kho LUT. Lọc, gợi ý từ khoá và xem trước mở rộng việc xem kho; đo đặc trưng "
               "màu mở rộng bước tải lên tệp .cube; xuất bản luôn include bước kiểm tra điều kiện xuất bản; quản trị "
               "viên có thể tính lại đặc trưng màu khi xem."),
    ("fig", "pl_uc2_kho_lut.png"), ("cap", "Hình PL.2. Biểu đồ use case phân rã nhóm quản lý kho LUT"),
    ("normal", "Hình PL.3 phân rã nhóm gói và thanh toán. Gia hạn và nâng cấp là hai trường hợp mở rộng của mua gói; "
               "mua gói include bước tạo link thanh toán với payOS. Ở trang kết quả, đối soát và huỷ đơn chờ là "
               "phần mở rộng; use case nhận kết quả thanh toán của payOS include bước kích hoạt gói."),
    ("fig", "pl_uc3_goi_thanh_toan.png"), ("cap", "Hình PL.3. Biểu đồ use case phân rã nhóm gói và thanh toán"),
    ("normal", "Hình PL.4 phân rã nhóm tải LUT và bộ sưu tập. Tải LUT luôn include kiểm tra gói còn hạn và được mở "
               "rộng bởi nâng cấp gói khi gói không đủ quyền; tạo bộ sưu tập include kiểm tra giới hạn ba bộ."),
    ("fig", "pl_uc4_tai_bo_suu_tap.png"), ("cap", "Hình PL.4. Biểu đồ use case phân rã nhóm tải LUT và bộ sưu tập"),
    ("normal", "Hình PL.5 phân rã nhóm gợi ý. Gợi ý “Dành cho bạn” và “Có thể bạn cũng thích” cùng include bước dựng "
               "hồ sơ người dùng; hoàn tác mở rộng thao tác không quan tâm; quản trị viên xem cấu hình và tính lại "
               "chỉ mục."),
    ("fig", "pl_uc5_goi_y.png"), ("cap", "Hình PL.5. Biểu đồ use case phân rã nhóm gợi ý theo nội dung"),
    ("normal", "Hình PL.6 phân rã nhóm thống kê và đánh giá. Đổi kỳ thống kê, so sánh thuật toán, lọc theo kịch bản "
               "và tải báo cáo Markdown là các phần mở rộng của việc xem số liệu và kết quả đánh giá."),
    ("fig", "pl_uc6_thong_ke.png"), ("cap", "Hình PL.6. Biểu đồ use case phân rã nhóm thống kê và đánh giá"),
    ("normal", "Hình PL.7 phân rã nhóm người dùng và phân quyền. Khoá, mở khoá và đổi chức vụ đều include bước kiểm "
               "tra tài khoản đích (không tự khoá chính mình, không tác động tới tài khoản vận hành khi không đủ "
               "quyền); khoá tài khoản include thu hồi mọi phiên đăng nhập."),
    ("fig", "pl_uc7_nguoi_dung.png"), ("cap", "Hình PL.7. Biểu đồ use case phân rã nhóm người dùng và phân quyền"),

    ("h2", "PL.2. Biểu đồ tuần tự"),
    ("normal", "Các biểu đồ tuần tự dưới đây dùng cùng ký hiệu như mục 2.7."),
    ("normal", "Hình PL.8 là luồng làm mới phiên. Khi một yêu cầu nhận 401 vì access token hết hạn, axiosInstance "
               "gọi POST /auth/refresh một lần chung cho mọi yêu cầu đang chờ. RefreshTokenService tìm token theo "
               "giá trị băm và xoá ngay dòng đó, nên mỗi refresh token chỉ dùng được một lần; token không còn hoặc đã "
               "hết hạn thì trả 401 REFRESH_TOKEN_INVALID và giao diện kết thúc phiên. Nếu tài khoản đã bị khoá, "
               "máy chủ thu hồi mọi refresh token của tài khoản đó."),
    ("fig", "pl_tt_lam_moi_phien.png"), ("cap", "Hình PL.8. Biểu đồ tuần tự làm mới phiên"),
    ("normal", "Hình PL.9 là luồng đăng ký. AccountController chuyển yêu cầu qua AccountService tới UserService; "
               "hình lược bớt lớp trung gian này. Sau khi tạo user_app và cấp token, giao diện gửi anonId tới "
               "POST /recommend/merge-anon mà không chờ kết quả (mũi tên đầu mở) để gộp các sự kiện lúc còn ẩn danh "
               "vào tài khoản. Tiếp đó hộp thoại chọn phong cách mở ra; PreferenceService xoá danh sách sở thích cũ "
               "rồi ghi lại vào user_preference."),
    ("fig", "pl_tt_dang_ky.png"), ("cap", "Hình PL.9. Biểu đồ tuần tự đăng ký và chọn phong cách"),
    ("normal", "Hình PL.10 là luồng xuất bản LUT. LutAdminService đọc LUT cùng nhãn, danh mục, đặc trưng màu rồi "
               "kiểm tra điều kiện; thiếu ảnh xem trước, tệp hoặc đặc trưng thì trả PREVIEW_MISSING, "
               "LUT_FILE_MISSING hoặc LUT_FEATURE_MISSING. Khi đủ điều kiện, trạng thái chuyển PUBLISHED và sự kiện "
               "LutCatalogChangedEvent được phát. LutIndexListener nhận sự kiện sau khi giao dịch commit, trong cùng "
               "luồng xử lý yêu cầu, rồi gọi LutIndexService.rebuild để tính lại bảng lut_similarity và chỉ mục "
               "trong bộ nhớ."),
    ("fig", "pl_tt_xuat_ban.png"), ("cap", "Hình PL.10. Biểu đồ tuần tự xuất bản LUT"),
    ("normal", "Hình PL.11 là một lần gọi API gợi ý. UserProfileService lấy chỉ mục hiện hành và dùng hồ sơ trong bộ "
               "nhớ đệm nếu hồ sơ được dựng trên đúng chỉ mục đó; nếu không, hồ sơ được dựng lại từ năm nguồn tín "
               "hiệu. RecommendService xét gói đang dùng để giới hạn LUT Premium, xếp hạng, lấy thông tin LUT, sinh "
               "lý do gợi ý và ghi một dòng rec_impression. impressionId trả về được giao diện gắn vào sự kiện xem "
               "để đo tỉ lệ bấm."),
    ("fig", "pl_tt_danh_cho_ban.png"), ("cap", "Hình PL.11. Biểu đồ tuần tự lấy gợi ý “Dành cho bạn”"),
    ("normal", "Hình PL.12 là luồng khoá tài khoản. UserAdminService kiểm tra tài khoản đích, đặt active = 0, thu "
               "hồi mọi refresh token và xoá người dùng khỏi bộ nhớ đệm xác thực. Từ yêu cầu kế tiếp, "
               "JwtAuthenticationFilter trả 401 ACCOUNT_LOCKED, nên tài khoản bị khoá mất phiên ngay, không phải chờ "
               "access token hết hạn."),
    ("fig", "pl_tt_khoa_tai_khoan.png"), ("cap", "Hình PL.12. Biểu đồ tuần tự khoá tài khoản"),

    ("h2", "PL.3. Biểu đồ hoạt động"),
    ("normal", "Các biểu đồ hoạt động dưới đây dùng cùng ký hiệu như mục 2.8."),
    ("normal", "Hình PL.13 là luồng đăng ký. Nhánh lỗi (dữ liệu sai hoặc email đã có) quay về bước nhập qua một nút "
               "gộp; nhánh lưu và nhánh bỏ qua bước chọn phong cách gộp lại trước khi khách tiếp tục duyệt cửa hàng."),
    ("fig", "pl_hd_dang_ky.png"), ("cap", "Hình PL.13. Biểu đồ hoạt động đăng ký tài khoản"),
    ("normal", "Hình PL.14 là cách hệ thống sinh danh sách “Dành cho bạn”. Hồ sơ chỉ dựng lại khi chưa có trong bộ "
               "nhớ đệm hoặc chỉ mục đã đổi. Chiến lược POPULAR (chưa có tín hiệu nào) xếp theo lượt tải 30 ngày gần "
               "nhất; chiến lược PROFILE và PREFERENCE xếp theo độ tương đồng với hồ sơ. Hai nhánh gộp lại trước "
               "bước lấy thông tin LUT và ghi rec_impression."),
    ("fig", "pl_hd_goi_y.png"), ("cap", "Hình PL.14. Biểu đồ hoạt động sinh danh sách gợi ý"),
    ("normal", "Hình PL.15 là luồng khoá tài khoản nhìn từ phía quản trị viên; tài khoản không hợp lệ dừng ở thông "
               "báo lỗi, tài khoản hợp lệ được khoá và mất mọi phiên đăng nhập."),
    ("fig", "pl_hd_khoa_tai_khoan.png"), ("cap", "Hình PL.15. Biểu đồ hoạt động khoá tài khoản"),

    ("h2", "PL.4. Biểu đồ lớp"),
    ("normal", "Biểu đồ lớp dùng ký hiệu UML: mỗi lớp là hình chữ nhật gồm ngăn tên lớp và ngăn thuộc tính, dấu “-” "
               "là thuộc tính private, đường liền nối hai lớp là liên kết, số ở hai đầu là bội số (1, 0..1, 0..*, "
               "1..*). Các lớp lấy từ mô-đun entity; chỉ ghi thuộc tính được lưu xuống bảng, còn phương thức nghiệp "
               "vụ nằm ở các lớp service nên không vẽ. Liên kết suy ra từ khoá ngoại trong các migration."),
    ("normal", "Hình PL.16 là nhóm tài khoản, phân quyền, gói và thanh toán. Permission nối Role với Resource; mỗi tài "
               "khoản có một chức vụ. Một đơn thanh toán thành công sinh tối đa một thuê bao."),
    ("fig", "pl_lop_tai_khoan.png"), ("cap", "Hình PL.16. Biểu đồ lớp nhóm tài khoản, phân quyền, gói và thanh toán"),
    ("normal", "Hình PL.17 là nhóm kho LUT, tải và bộ sưu tập. Liên kết nhiều–nhiều giữa Lut và LutCategory được lưu "
               "ở bảng lut_category_map; LutTag và CollectionItem dùng khoá chính ghép."),
    ("fig", "pl_lop_kho_lut.png"), ("cap", "Hình PL.17. Biểu đồ lớp nhóm kho LUT, tải và bộ sưu tập"),
    ("normal", "Hình PL.18 là nhóm gợi ý và đánh giá. LutSimilarity có hai liên kết tới Lut: LUT gốc (lutId) và LUT "
               "tương đồng (similarLutId). UserEvent tham chiếu RecImpression qua impressionId để đo tỉ lệ bấm. "
               "RecEvalRun và RecEvalTest không có khoá ngoại, hai bảng liên hệ với nhau qua mã lô batchCode."),
    ("fig", "pl_lop_goi_y.png"), ("cap", "Hình PL.18. Biểu đồ lớp nhóm gợi ý và đánh giá"),
]
insert_after(last_ref._p, section(PL))

# ---------------------------------------------------------------- DANH MỤC HÌNH
toc_end = expect(125, "")
title = new_par("front", "DANH MỤC HÌNH")
fld = clean_copy(P[125]._p)
for ch in list(fld):
    if ch.tag != q("w:pPr"):
        fld.remove(ch)


def fr(kind=None, instr=None, text=None):
    r = fld.makeelement(q("w:r"), {})
    if kind:
        f = r.makeelement(q("w:fldChar"), {q("w:fldCharType"): kind})
        r.append(f)
    if instr:
        t = r.makeelement(q("w:instrText"), {})
        t.text = instr
        t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        r.append(t)
    if text:
        t = r.makeelement(q("w:t"), {})
        t.text = text
        r.append(t)
    return r


for r in (fr("begin"), fr(instr=' TOC \\h \\z \\t "CaptionFigure,1" '), fr("separate"),
          fr(text="Cập nhật trường để hiện danh mục hình."), fr("end")):
    fld.append(r)
insert_after(toc_end._p, [title, fld])

# ---------------------------------------------------------------- 2.12 viết lại cho dễ hiểu
exec(open(os.path.join(HERE, "muc_2_12.py"), encoding="utf-8").read())

d.save(DST)
print("đã ghi", os.path.abspath(DST))
