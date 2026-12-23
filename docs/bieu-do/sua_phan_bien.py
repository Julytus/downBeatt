"""Sửa docs/BÁO CÁO.docx theo phiếu nhận xét (23/12/2026).

Đọc từ BÁO CÁO.truoc-phan-bien.docx, ghi ra BÁO CÁO.docx; chạy lại bao nhiêu lần cũng ra cùng kết quả.
Số liệu lấy từ tools/danh-gia/ket-qua và tools/benchmark/ket-qua. Sau đó chạy cap_nhat_word.ps1.
Tham số: <kết quả Playwright, ví dụ "495 đạt, 3 lỗi"> [mã commit nghiệm thu]
"""
import copy, csv, json, os, sys
import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Pt
from docx.table import Table
from docx.text.paragraph import Paragraph

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.join(HERE, "..", "..")
d = docx.Document(os.path.join(R, "docs", "BÁO CÁO.truoc-phan-bien.docx"))
E2E = sys.argv[1]
P = list(d.paragraphs)
T = list(d.tables)
SENS = json.load(open(os.path.join(R, "tools/danh-gia/ket-qua/do-nhay-2026-12-23.json"), encoding="utf-8"))
BENCH = {(r["lut"], r["phep_do"]): r for r in csv.DictReader(open(os.path.join(R, "tools/benchmark/ket-qua/2026-12-23.csv"), encoding="utf-8"))}


def find(prefix):
    hit = [p for p in P if p.text.lstrip("-\t ").startswith(prefix) and not p.style.name.startswith("toc")]
    assert len(hit) == 1, (prefix, len(hit))
    return hit[0]


def num(v, n=4, sign=False):
    s = f"{v:+.{n}f}" if sign else f"{v:.{n}f}"
    return s.replace(".", ",").replace("-", "−")


def blank(p):
    for ch in list(p._p):
        if ch.tag != qn("w:pPr"):
            p._p.remove(ch)
    return p


def setp(p, text):
    blank(p)
    p.add_run(text)
    return p


def swap(p, old, new):
    assert p.text.count(old) == 1, (old, p.text[:80])
    for r in p.runs:
        if old in r.text:
            r.text = r.text.replace(old, new)
            return
    raise AssertionError("cụm từ bị tách run: " + old)


TPL = {"n": find("Phần này trả lời năm câu hỏi"), "l": find("B1, ngẫu nhiên"), "h3": find("3.6.1. Ưu điểm"),
       "cap": find("Bảng 3.6. So sánh"), "eq": find("U(u, i)"), "gap": P[553]}
TPL = {k: copy.deepcopy(v._p) for k, v in TPL.items()}


class At:
    """Con trỏ chèn: mỗi lần chèn đặt ngay sau phần tử trước."""

    def __init__(self, el):
        self.el = el if not hasattr(el, "_p") else el._p

    def put(self, el):
        self.el.addnext(el)
        self.el = el

    def par(self, kind, text=""):
        e = copy.deepcopy(TPL[kind])
        self.put(e)
        p = Paragraph(e, d._body)
        setp(p, ("-\t" if kind == "l" else "") + text)
        return self

    def code(self, text):
        self.par("n")
        p = Paragraph(self.el, d._body)
        p.paragraph_format.first_line_indent = Pt(0)
        p.paragraph_format.line_spacing = 1.0
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        r = p.runs[0]
        for i, line in enumerate(text.strip("\n").split("\n")):
            if i:
                r.add_break()
            r.add_text(line)
        r.font.name, r.font.size = "Consolas", Pt(9.5)
        r._r.rPr.rFonts.set(qn("w:cs"), "Consolas")
        return self

    def table(self, caption, widths, rows):
        self.par("cap", caption)
        src = T[37]._tbl
        t = copy.deepcopy(src)
        trs = t.findall(qn("w:tr"))
        head, body = trs[0], trs[1]
        for tr in trs:
            t.remove(tr)
        grid = t.find(qn("w:tblGrid"))
        for g in list(grid):
            grid.remove(g)
        for w in widths:
            g = grid.makeelement(qn("w:gridCol"), {qn("w:w"): str(w)})
            grid.append(g)
        for i, row in enumerate(rows):
            assert len(row) == len(widths), row
            tr = copy.deepcopy(head if i == 0 else body)
            tcs = tr.findall(qn("w:tc"))
            first, other = tcs[0], tcs[1]
            for tc in tcs:
                tr.remove(tc)
            for j, val in enumerate(row):
                tc = copy.deepcopy(first if j == 0 else other)
                tc.tcPr.find(qn("w:tcW")).set(qn("w:w"), str(widths[j]))
                tc.findall(".//" + qn("w:t"))[0].text = val
                for kn in tc.findall(".//" + qn("w:keepNext")):
                    if i == len(rows) - 1:
                        kn.getparent().remove(kn)
                tr.append(tc)
            t.append(tr)
        self.put(t)
        e = copy.deepcopy(TPL["gap"])
        self.put(e)
        return self


def cell(c, text):
    p = c.paragraphs[0]
    p.runs[0].text = text
    for r in p.runs[1:]:
        r._r.getparent().remove(r._r)
    for extra in c.paragraphs[1:]:
        extra._p.getparent().remove(extra._p)


def row_after(tbl, idx, values):
    src = tbl.rows[idx]._tr
    tr = copy.deepcopy(src)
    src.addnext(tr)
    new = Table(tbl._tbl, d._body).rows[idx + 1 if idx >= 0 else -1]
    for c, v in zip(new.cells, values):
        cell(c, v)


# ───────────── Chương 1: LUT, metric
swap(find("Màu RGB không phản ánh"), "Đồ án giả định LUT dùng cho video Rec.709, gần với sRGB.",
     "Đồ án giả định LUT nhận và trả màu Rec.709, xử lý như sRGB; LUT nhận đầu vào Log nằm ngoài phạm vi so sánh.")
setp(find("ILD@K (độ đa dạng"), "-\tILD@K (độ đa dạng trong danh sách) là trung bình khoảng cách màu giữa mọi cặp LUT trong danh sách. "
     "ILD không phải 1 trừ độ tương đồng ở mục 2.12.4: đây là khoảng cách Euclid giữa hai vector z-score 10 đặc trưng màu, chia cho √10.")
a = At(find("ILD@K (độ đa dạng"))
a.par("l", "Coverage@K (độ phủ kho) là số LUT khác nhau xuất hiện trong danh sách của mọi người, chia cho số LUT của kho. "
           "Novelty@K (độ mới lạ) [16] là trung bình của −log₂((lượt tải + 1) / (số người + 1)), đơn vị bit; LUT càng ít người tải thì càng cao.")
old = find("Coverage@K (độ phủ kho) và Novelty@K")
old._p.getparent().remove(old._p)
a = At(find("DCG@K = Σ"))
a.par("n", "Công thức của ILD, với z là vector màu đã chuẩn hoá và K(K − 1)/2 là số cặp trong danh sách:")
a.par("eq", "ILD@K = [2 / (K(K − 1))] · Σ ‖zᵢ − zⱼ‖ / √10,   với i < j")
a.par("n", "Vì mỗi đặc trưng z bị cắt trong [−3; 3] nên ILD nằm trong [0; 6], không phải [0; 1]. Ví dụ tính tay: danh sách ba LUT, "
           "trong đó hai LUT đầu lệch nhau 1 ở cả 10 đặc trưng thì khoảng cách của cặp này là √10 / √10 = 1; nếu hai cặp còn lại có khoảng "
           "cách 0,5 và 1,5 thì ILD = (1 + 0,5 + 1,5) / 3 = 1. Hai LUT chọn ngẫu nhiên thường cách nhau hơn 1, nên giá trị 1,2330 của gợi ý "
           "ngẫu nhiên ở Bảng 3.6 là hợp lý. Mọi thuật toán được đo trong cùng một không gian màu, kể cả thuật toán không dùng màu, nên ILD so sánh được với nhau.")

# ───────────── Chương 2
swap(find("Đơn PENDING") if False else find("Hình 2.12 là biểu đồ trạng thái"), "Khách huỷ gói chỉ tắt tự gia hạn, gói vẫn ACTIVE đến hết kỳ.",
     "Khách huỷ gói chỉ tắt nhắc gia hạn, gói vẫn ACTIVE đến hết kỳ; hệ thống không tự trừ tiền, mỗi lần gia hạn là một lần khách tự chuyển khoản. "
     "Nếu tiền đến sau khi đơn đã EXPIRED hoặc CANCELLED, đơn giữ nguyên trạng thái, gói không được kích hoạt và hệ thống ghi nhật ký cảnh báo để hoàn tiền thủ công.")
for t, k in ((7, "tắt tự gia hạn"), (21, "tắt tự gia hạn")):
    for r in T[t].rows:
        for c in r.cells:
            if k in c.text:
                cell(c, c.text.replace(k, "tắt nhắc gia hạn"))
At(find("API theo các quy ước sau")).par(
    "n", "Dùng chung đối tượng của bảng thì phải chặn trường nội bộ lọt ra ngoài. Các trường này được đánh dấu ngay trên lớp: mật khẩu băm bằng "
    "@JsonIgnore; mật khẩu gửi lên, mã người dùng, mã đơn payOS, nội dung webhook và khoá file .cube bằng quyền WRITE_ONLY, nên chỉ nhận vào mà "
    "không trả ra. Truy vấn của khách luôn kèm mã người dùng lấy từ token, nên đơn hàng hay bộ sưu tập của người khác trả 404. Các ca kiểm thử "
    "API kiểm tra danh sách trường của kho LUT, đơn hàng và tài khoản không chứa trường nội bộ.")

a = At(find("Đưa về cùng thang đo"))
a.par("n", "Phạm vi LUT mà phép đo hỗ trợ:")
a.par("l", "LUT 3D kích thước 17, 33 hoặc 65; LUT 1D, kích thước khác, file thiếu dòng hoặc có giá trị không phải số bị từ chối khi tải lên.")
a.par("l", "Đầu vào và đầu ra là màu Rec.709. File .cube không ghi không gian màu, nên hệ thống không phát hiện được LUT chuyển từ Log; "
           "đặc trưng của loại LUT này không so sánh được với LUT Rec.709.")
a.par("l", "Giá trị đầu ra ngoài [0; 1] bị cắt về biên trước khi đổi sang CIELAB.")
a.par("l", "Khi file khai báo DOMAIN_MIN và DOMAIN_MAX khác [0; 1], hệ thống co giãn giá trị đầu ra theo miền này, tức giả định đầu ra cùng miền với "
           "đầu vào. LUT có miền [0; 2] nhưng đầu ra trong [0; 1] sẽ bị đo tối đi. Các LUT mẫu và LUT mô phỏng đều dùng miền [0; 1] nên không bị ảnh hưởng.")
a = At(find("Mười đặc trưng này gần với cách"))
a.par("n", "Ba kiểm chứng khác đi trọn đường từ file .cube đến đặc trưng. Thứ nhất, cùng một phép biến đổi (gamma 0,9, ấm thêm 0,05, bão hoà 1,2) xuất ra "
           "lưới 17, 33 và 65 cho cùng mười đặc trưng, ví dụ độ ấm 7,736 và độ bão hoà 1,100 ở cả ba lưới; kết quả này đúng như thiết kế vì ba lưới được "
           "lấy mẫu ở cùng 4913 màu. Thứ hai, tăng kênh đỏ và giảm kênh xanh dương 0,05 rồi 0,10 cho độ ấm 7,07 rồi 13,87, còn làm ngược lại 0,10 cho "
           "−13,89. Thứ ba, nhân độ bão hoà với 0,5 và 1,3 cho đặc trưng 0,56 và 1,16 so với 1 của identity (thấp hơn 1,3 vì các màu đã bão hoà bị cắt ở biên).")
swap(find("Em không dùng cosine cho khối màu"), "Với kho 1000 LUT, tính lại cả bảng mất chưa tới một giây, nên mỗi lần kho đổi em tính lại toàn bộ cho đơn giản.",
     "So mọi cặp có chi phí O(N²·d), nên thời gian tăng theo bình phương số LUT. Với kho 1000 LUT, riêng phép tính mất khoảng 1,1 giây và cả lượt dựng lại, "
     "gồm đọc kho và ghi 50.000 dòng, mất khoảng 6 giây (mục 3.5.4). Việc này chạy ngoài luồng phục vụ khách, nên em vẫn tính lại toàn bộ mỗi khi kho đổi cho đơn giản.")
swap(find("Trong đó n là số LUT khác nhau"), "Trong đó n là số LUT khác nhau mà người dùng có tín hiệu dương,",
     "Trong đó n là số LUT khác nhau mà người dùng có tín hiệu dương trong 180 ngày gần nhất (khác với n ở Bảng 3.9, vốn là số sự kiện đầu tiên được giữ lại),")
swap(find("Ở mức 3, khi chưa biết gì"), "danh sách là các LUT được tải nhiều trong 30 ngày,",
     "danh sách là các LUT được tải nhiều trong 30 ngày (tiêu đề “Phổ biến tuần này” trên giao diện chỉ là cách gọi, cửa sổ đếm thật là 30 ngày),")
a = At(find("score(u, i) = Σ"))
a.par("n", "Khác với độ tương đồng giữa hai LUT, điểm này có thể âm. Phản hồi “Không quan tâm” làm một số thành phần nhãn của hồ sơ âm, nên cosine của năm khối "
           "nhãn nằm trong [−1; 1], còn khối màu luôn trong [0; 1]. Với trọng số màu 0,25, điểm nằm trong [−0,75; 1]. Điểm chỉ dùng để xếp thứ tự nên giá trị âm "
           "không gây lỗi: LUT giống thứ người dùng đã bỏ qua chỉ xếp sau. Các trường hợp biên được xử lý như sau và đều có kiểm thử đơn vị:")
a.par("l", "Vector 0 hoặc khối rỗng (thiếu thẻ, tác giả, phong cách; hoặc tín hiệu dương và âm triệt tiêu nhau): cosine lấy bằng 0, khối đó không góp điểm.")
a.par("l", "Chỉ có phản hồi âm và không khai báo sở thích: n = 0, hệ thống chuyển sang danh sách phổ biến và vẫn loại các LUT đã bỏ qua. Nếu có khai báo thì dùng hồ sơ khai báo.")
a.par("l", "Đặc trưng màu có độ lệch chuẩn bằng 0 trên cả kho: z lấy bằng 0 cho mọi LUT, tức đặc trưng đó không phân biệt được LUT nào.")
a.par("l", "LUT chưa có đặc trưng màu: z lấy bằng 0, tức coi như LUT trung bình của kho. LUT đã xuất bản không rơi vào trường hợp này vì điều kiện xuất bản đòi có đặc trưng.")
a = At(find("chọn i trong (top100"))
a.par("n", "Toàn bộ bước xếp hạng viết dưới dạng mã giả:")
a.code("""
GỢI-Ý(u, K):
  H ← tín hiệu của u trong 180 ngày, tối đa 200 cặp gần nhất
  n ← số LUT khác nhau có tín hiệu dương trong H
  nếu n = 0 và u không khai báo sở thích và H không có tìm kiếm / lọc:
      trả PHỔ-BIẾN(30 ngày, xen kẽ phong cách) bỏ LUT đã DISMISS
  P ← α·E + (1 − α)·H_u,  α = 5/(5 + n)   (không khai báo: α = 0)
  với mỗi LUT i chưa tải, chưa DISMISS:
      score(i) ← Σ_b w_b · sim_b(P^b, x_i^b)   (‖P^b‖ = 0 hoặc ‖x_i^b‖ = 0 → 0)
  C ← 100 LUT điểm cao nhất;  S ← ∅
  lặp đến khi |S| = K:
      i* ← argmax trong C \\ S của  λ·score(i) − (1 − λ)·max_{j∈S} sim(i, j)
      bỏ qua LUT Premium nếu đã đủ hạn mức;  S ← S ∪ {i*}
  trả S
""")
a.par("n", "Gọi N là số LUT, d là số thành phần khác 0 của một LUT, H là số tín hiệu và C = 100 là số ứng viên. Dựng hồ sơ tốn O(H·d), chấm điểm và sắp xếp "
           "tốn O(N·d + N·log N), MMR tốn O(K²·C·d). Với K = 12, phần MMR không tăng theo kích thước kho.")

# ───────────── 3.1 tình trạng chức năng
rows = T[31].rows
assert rows[-1].cells[0].text == "Chưa làm"
cell(rows[-1].cells[1], "Quản lý danh mục, tác giả, gói, đơn hàng ở trang quản trị; plugin; đánh giá trên người dùng thật")
cell(rows[-1].cells[2], "Chưa làm, ngoài phạm vi bản này")
cell(rows[-1].cells[0], "Chưa làm")
row_after(T[31], len(rows) - 2, ["Làm một phần", "Gói Studio: đã mua và dùng được quyền tải, chưa có nhiều thành viên. Khách hàng: đã có danh sách, khoá "
                                 "và đổi chức vụ tài khoản, chưa có màn hình đơn hàng của khách. Gia hạn: khách tự thanh toán từng kỳ, chưa tự trừ tiền", "Làm một phần"])

# ───────────── 3.2 dữ liệu
swap(find("Để đo chất lượng gợi ý, 36 LUT"), "Em dựng bộ dữ liệu mô phỏng D1 gồm 300 LUT và 500 người dùng.",
     "Em dựng bộ dữ liệu mô phỏng D1 gồm 300 LUT và 500 người dùng. Vì cả kho lẫn hành vi đều do luật sinh ra, phần đánh giá này là kiểm chứng có kiểm soát "
     "trên dữ liệu tổng hợp: nó cho biết thuật toán phản ứng thế nào dưới các giả định đã nêu, không dự báo được kết quả với khách thật.")
a = At(find("Dữ liệu chia theo thời gian"))
a.par("n", "Quy trình chia được áp như nhau cho mọi thuật toán. Mỗi người có một mốc t₀ riêng, là thời điểm của sự kiện đầu tiên trong phần kiểm tra, và mọi thứ được đóng băng tại mốc đó:")
a.par("l", "Hồ sơ chỉ dùng sự kiện của người đó trước t₀; độ suy giảm theo thời gian cũng tính đến t₀.")
a.par("l", "Độ phổ biến đếm lượt tải của mọi người xảy ra trước t₀: B2 đếm toàn bộ, danh sách phổ biến trong M đếm 30 ngày.")
a.par("l", "Ứng viên là LUT đã xuất bản tính đến t₀, bỏ các LUT người đó đã xem, xem trước, yêu thích, tải hoặc bỏ qua.")
a.par("l", "LUT liên quan là LUT được tải hoặc yêu thích trong phần kiểm tra và thuộc tập ứng viên. Precision, Recall và HitRate chỉ tính các LUT này; NDCG tính thêm LUT được xem trước với mức 1.")
a.par("n", "Một giới hạn của quy trình: IDF, trung bình và độ lệch chuẩn của z-score được tính một lần trên cả 300 LUT, gồm cả LUT xuất bản sau t₀. "
           "Các đại lượng này chỉ dùng nội dung LUT, không dùng hành vi, nên không làm lộ đáp án, nhưng vẫn khác đôi chút so với kho thật tại thời điểm t₀.")
a.par("n", "Nhóm người mới ở Bảng 3.9 gồm người có khai báo sở thích, có hơn 5 sự kiện và có ít nhất một LUT liên quan ở cả bốn mức n = 0, 1, 3, 5, để bốn mức so trên "
           "cùng những người đó; số người theo từng hạt giống là 355, 341, 338, 349 và 337. Ở mức n, hồ sơ chỉ gồm n sự kiện đầu tiên và phần còn lại làm phần kiểm tra.")

# ───────────── 3.3.5, 3.4
swap(find("Trang Gói của tôi hiện thẻ"), "rồi chỉ tắt tự gia hạn;", "rồi chỉ tắt nhắc gia hạn (payOS là chuyển khoản từng lần nên không có tự trừ tiền);")
row = T[33].rows
cell(row[1].cells[2], "235 test trong 56 lớp (mô-đun business và authenticate)")
cell(row[1].cells[3], "Chạy lại ngày 23/12/2026: 0 lỗi, 0 bỏ qua")
cell(row[2].cells[2], "498 ca trong 24 tệp (nhóm “API” và nhóm giao diện)")
cell(row[2].cells[3], "Chạy lại toàn bộ ngày 24/12/2026 trên cùng phiên bản: " + E2E)
anchor = P[541]
assert P[540].text.startswith("Bảng 3.4") and not anchor.text
a = At(anchor)
a.par("n", "Các ca trọng yếu về thanh toán và quyền tải. Lệnh tạo đơn gọi payOS ở môi trường thử; webhook do bộ kiểm thử tự ký và gửi, còn bước trả tiền dùng điểm thanh toán "
           "giả lập, nên đây không phải bằng chứng của giao dịch tiền thật:")
for x in ["Webhook sai chữ ký trả 400 và không đổi dữ liệu; webhook gửi lặp không cộng thêm thời hạn; webhook sai số tiền không kích hoạt gói.",
          "Tiền đến sau khi đơn đã huỷ hoặc quá hạn: webhook nhận 200, đơn giữ nguyên trạng thái, tài khoản vẫn ở gói Miễn phí.",
          "Đơn hàng và bộ sưu tập của người khác trả 404; không có token trả 401; tài khoản thiếu quyền vào API quản trị trả 403.",
          "Gói hết hạn thì không xin được link tải LUT Premium mới (403). Link đã cấp trước đó vẫn tải được cho đến khi hết hạn ký 5 phút, sau đó MinIO trả 403.",
          "Hệ thống ghi một lượt tải khi cấp link, không phải khi tải xong, nên số lượt tải có thể cao hơn số lần tải thành công."]:
    a.par("l", x)

# ───────────── 3.5
At(P[542]).par("h3", "3.5.1. Thiết kế thực nghiệm")
M = SENS["A"]["metrics"]
md = M["m-mac-dinh"]
row_after(T[35], len(T[35].rows) - 1, ["M-mac-dinh (đang chạy)"] + [
    f"{num(md[k][0], n)}\n({num(md[k][1], n)})" for k, n in
    (("precision", 4), ("recall", 4), ("ndcg", 4), ("hitRate", 4), ("ild", 4), ("coverage", 4), ("novelty", 2))])
p = find("Kết quả dưới đây") if False else find("Tinh chỉnh gồm 500 bộ")
At(p).par("h3", "3.5.2. Kết quả")
p = find("B2 đạt NDCG@10 cao nhất")
pd = SENS["A"]["pairs"]
At(p).par("n", "Dòng M-mac-dinh là cấu hình đang chạy trong sản phẩm (trọng số ở Bảng 2.18, λ = 0,7). So với B2, cấu hình này kém "
          f"{num(abs(pd['m-mac-dinh|popular']['rel']), 1)}% về NDCG@10; so với B3, cao hơn {num(pd['m-mac-dinh|cbf-tag']['rel'], 1)}%; so với M, không khác biệt có ý nghĩa. "
          "Em chọn nó vì bộ trọng số tinh chỉnh không ổn định giữa các hạt giống, không phải vì nó tốt nhất. Lợi thế của M và M-mac-dinh so với B2 nằm ở độ phủ và "
          "LUT mới, không nằm ở độ chính xác, nên không thể gọi M là thuật toán tốt nhất nói chung.")
At(find("Chỉ M-mmr khác M")).par(
    "n", "Như vậy chưa đủ bằng chứng để nói riêng đặc trưng màu làm gợi ý chính xác hơn. Phần M hơn B3 đến từ cả năm khối thêm vào, gồm danh mục, phong cách, văn bản, tác giả và màu. "
    "Đánh đổi của MMR cũng cần nhìn từ hai phía: với λ = 0,7, danh sách mất khoảng 6,5% NDCG@10 để ILD@10 tăng khoảng 19% (từ 0,530 lên 0,634). "
    "Em giữ MMR vì khối gợi ý chỉ có 12 thẻ, và 12 LUT gần giống nhau thì ít có ích cho người đang tìm màu.")

a = At(find("Phần tinh chỉnh có dấu hiệu quá khớp"))
a.par("n", "Các kiểm định ở Bảng 3.7 gộp 1700 cặp như thể chúng độc lập, trong khi người dùng cùng hạt giống dùng chung một kho và một bảng lượt tải. Bảng 3.12 vì vậy tách chênh lệch "
           "theo từng hạt giống và tính lại khoảng tin cậy bằng bootstrap hai tầng: rút lại hạt giống trước, rồi rút lại người dùng trong mỗi hạt giống.")
NAMES = [("cbf-full|popular", "M với B2"), ("cbf-full|cbf-tag", "M với B3"), ("cbf-full|m-mau", "M với M-mau"), ("cbf-full|m-mac-dinh", "M với M-mac-dinh"),
         ("m-mac-dinh|popular", "M-mac-dinh với B2"), ("m-mac-dinh|cbf-tag", "M-mac-dinh với B3")]
ci = lambda v: f"[{num(v[0], 4, True)}; {num(v[1], 4, True)}]"
a.table("Bảng 3.12. Chênh lệch NDCG@10 theo từng hạt giống", [1330, 1030, 1030, 1030, 1030, 1030, 1030, 1561],
        [["So sánh", "42", "7", "123", "2026", "4242", "Chung", "KTC 95% hai tầng"]] +
        [[n] + [num(v, 4, True) for v in pd[k]["seed"]] + [num(pd[k]["mean"], 4, True), ci(pd[k]["ci2"])] for k, n in NAMES])
a.par("n", "M hơn B3 ở cả năm hạt giống và khoảng tin cậy hai tầng vẫn nằm trên 0, nhưng cận dưới chỉ còn +0,0026, nên kết luận của H2 đứng được nhưng yếu hơn con số p = 0,012 gợi ra. "
           "Riêng khối màu, chênh lệch dao động từ −0,0184 đến +0,0406 giữa các hạt giống và khoảng tin cậy chứa 0. Chỉ có năm hạt giống nên khoảng tin cậy hai tầng cũng chỉ là ước lượng thô.")

a.par("h3", "3.5.3. Độ nhạy theo giả định mô phỏng")
a.par("n", "Kết quả “M kém B2” có thể do cách sinh dữ liệu. Để kiểm tra, em chạy lại với hai giả định được thay đổi: số LUT phổ biến trong 24 LUT hiện ra mỗi phiên (12, 6 hoặc 0, phần còn lại "
           "ngẫu nhiên) và hệ số nhân của mức chạy theo số đông β (1 hoặc 0). Hạt giống, chỉ số, thuật toán và cách tinh chỉnh giữ nguyên. Cấu hình gốc chạy lại cho đúng các số ở Bảng 3.6.")
CFG = [("A", "Gốc: 12/24 phổ biến, β × 1"), ("B", "6/24 phổ biến, β × 1"), ("C", "0/24 phổ biến, β × 1"), ("D", "12/24 phổ biến, β × 0"), ("E", "0/24 phổ biến, β × 0")]
pct = lambda v: num(v, 1, True) + "%"
a.table("Bảng 3.13. NDCG@10 khi thay đổi giả định mô phỏng", [2471, 900, 900, 900, 1200, 1150, 1550],
        [["Cấu hình", "B2", "B3", "M", "M-mac-dinh", "M so với B2", "M so với B3 (KTC hai tầng)"]] +
        [[n] + [num(SENS[c]["metrics"][x]["ndcg"][0]) for x in ("popular", "cbf-tag", "cbf-full", "m-mac-dinh")] +
         [pct(SENS[c]["pairs"]["cbf-full|popular"]["rel"]), pct(SENS[c]["pairs"]["cbf-full|cbf-tag"]["rel"]) + " " + ci(SENS[c]["pairs"]["cbf-full|cbf-tag"]["ci2"])] for c, n in CFG])
a.par("n", "Thứ hạng giữa M và B2 phụ thuộc vào giả định. Khi một nửa số LUT hiện ra là LUT phổ biến, B2 thắng; khi LUT hiện ra hoàn toàn ngẫu nhiên, B2 giảm từ 0,3330 còn 0,0612 và M cao "
           "gấp khoảng 2 lần. Phơi bày là yếu tố chính: chỉ tắt β mà giữ phơi bày thì B2 vẫn hơn M 0,0284. Vì vậy số liệu này không cho phép kết luận M kém hay hơn B2 ở cửa hàng thật; "
           "điều đó tuỳ vào việc khách thật thấy LUT qua đâu, và cần đo bằng dữ liệu thật.")
a.par("n", "Hai kết quả khác thì ổn định hơn. M có trung bình cao hơn B3 ở cả năm cấu hình (từ 7,2% đến 18,9%), nhưng khoảng tin cậy hai tầng chỉ nằm trọn trên 0 ở hai cấu hình đầu. Chênh lệch giữa M và "
           "M-mau không cấu hình nào vượt được 0 (từ −1,0% đến +7,2%), nên đóng góp riêng của khối màu vẫn chưa được chứng minh. Các cấu hình này vẫn dùng chung cách sinh gu người dùng "
           "theo phong cách và màu, vốn có lợi cho thuật toán theo nội dung.")

a.par("h3", "3.5.4. Hiệu năng")
a.par("n", "Phép đo chạy ngày 23/12/2026 trên máy tính xách tay AMD Ryzen 7 5800H, RAM 16 GB, Windows 11, Java 21 (bộ nhớ heap tối đa 1 GB), MySQL trong Docker cùng máy. Kho 300 và 1000 LUT được nhân "
           "bản từ 36 LUT mẫu, thêm nhiễu vào đặc trưng màu, đặt ở cơ sở dữ liệu riêng. Yêu cầu gửi tuần tự từ một máy khách sau 100 lượt làm nóng, đo từ lúc gửi đến khi nhận đủ phản hồi. "
           "Cache lạnh là lần gọi đầu của một khách, máy chủ phải dựng hồ sơ; cache nóng là lần gọi lại của chính khách đó.")
B = lambda n, k: f"{num(float(BENCH[n, k]['p50_ms']), 0 if k.startswith('dung') else 1)} / {num(float(BENCH[n, k]['p95_ms']), 0 if k.startswith('dung') else 1)}"
line = lambda name, cnt, k: [name, cnt] + [B(n, k) for n in ("36", "300", "1000")]
a.table("Bảng 3.14. Thời gian phản hồi và dựng chỉ mục, p50 / p95 (mili giây)", [3471, 1100, 1500, 1500, 1500],
        [["Phép đo", "Số lượt", "36 LUT", "300 LUT", "1000 LUT"],
         line("API danh sách LUT", "300", "danh_sach"), line("API tìm kiếm", "300", "tim_kiem"), line("API LUT liên quan", "300", "lien_quan"),
         line("API “Dành cho bạn”, cache lạnh", "200", "for_you_lanh"), line("API “Dành cho bạn”, cache nóng", "200", "for_you_nong"),
         ["Chỉ tính ma trận tương đồng", "20", "0,7 / 0,7", "60 / 74", "1088 / 2377"],
         ["Chỉ xếp hạng và MMR (một người)", "500", "1,6 / 2,1", "11,1 / 15,0", "16,3 / 23,6"],
         ["Dựng lại cả chỉ mục, gồm ghi CSDL", "5"] + [f"{num(float(BENCH[n, 'dung_lai_chi_muc']['p50_ms']), 0)} / {num(float(BENCH[n, 'dung_lai_chi_muc']['max_ms']), 0)} (*)" for n in ("36", "300", "1000")]])
a.par("n", "(*) Chỉ có 5 lượt nên số thứ hai là giá trị lớn nhất, không phải p95.")
a.par("n", "Yêu cầu 200 ms ở mục 2.2.2 đạt được với kho 1000 LUT khi có một người dùng: p95 cao nhất là 53,0 ms. Em chưa đo khi nhiều người truy cập đồng thời. Cache nóng không nhanh hơn "
           "cache lạnh rõ rệt, vì dựng hồ sơ chỉ mất khoảng 1 ms; phần lớn thời gian nằm ở truy vấn và ghi cơ sở dữ liệu.")
a.par("n", "Dựng lại chỉ mục là điểm yếu khi kho lớn lên: từ 300 lên 1000 LUT, thời gian tăng từ khoảng 0,6 lên 5,9 giây. Khách không phải chờ vì trong lúc dựng, hệ thống vẫn phục vụ bằng chỉ mục cũ. "
           "Về bộ nhớ, chỉ mục 1000 LUT chiếm khoảng 4,2 MB và ma trận tạm thời 7,6 MB; cả tiến trình máy chủ dùng 459, 468 và 523 MB ở ba cỡ kho. Khi kho lên nhiều nghìn LUT nên chuyển sang "
           "chỉ cập nhật các cặp liên quan đến LUT vừa đổi.")

# ───────────── 3.6, kết luận
swap(find("Trang quản trị chưa có màn hình quản lý danh mục, tác giả, gói, đơn hàng và khách hàng"), "gói, đơn hàng và khách hàng;",
     "gói và đơn hàng (khách hàng chỉ quản lý được ở mức tài khoản: xem, khoá, đổi chức vụ);")
swap(find("Hoàn thiện trang quản trị (danh mục"), "gói, đơn hàng, khách hàng)", "gói, đơn hàng)")
swap(find("Gợi ý chạy được từ ngày đầu"), "không cần hạ tầng ngoài MySQL và MinIO.", "không cần hạ tầng ngoài MySQL và MinIO; với kho 1000 LUT, API gợi ý có p95 khoảng 53 ms khi đo một người dùng.")
swap(find("Đánh giá có phương pháp"), "so với baseline công bằng,", "so với baseline trên cùng tập ứng viên, có kiểm tra độ nhạy theo giả định mô phỏng,")
swap(find("Đánh giá gợi ý mới chạy trên dữ liệu"), "Trên D1, M không vượt B2 về NDCG.",
     "Trên D1 gốc, M không vượt B2 về NDCG, và thứ hạng này đảo ngược khi đổi giả định phơi bày. Đóng góp riêng của đặc trưng màu chưa có ý nghĩa thống kê ở cấu hình nào.")
swap(find("Tìm kiếm dùng so khớp chuỗi"), "chấp nhận được với vài nghìn LUT.", "mất khoảng 6 giây với 1000 LUT và tăng theo bình phương số LUT.")
At(find("Bộ trọng số tinh chỉnh quá khớp")).par(
    "l", "Phép đo màu giả định LUT Rec.709 có đầu ra cùng miền với đầu vào; chưa hỗ trợ LUT Log. Tiền đến sau khi đơn quá hạn phải hoàn thủ công. Chưa đo tải nhiều người dùng đồng thời.")
swap(find("Thực nghiệm trên dữ liệu mô phỏng cho"), "Ngược lại, trên bộ dữ liệu này gợi ý phổ biến cho NDCG@10 cao hơn rõ rệt,",
     "Ngược lại, ở cấu hình mô phỏng gốc gợi ý phổ biến cho NDCG@10 cao hơn rõ rệt và chỉ thua khi LUT hiện ra ngẫu nhiên, đóng góp riêng của đặc trưng màu chưa chứng minh được,")

# ───────────── Tên đề tài theo bìa, khảo sát nền tảng (bảng mới đánh số 1.2), phụ lục tái lập
OLD_TITLE = "“Xây dựng nền tảng thương mại điện tử bán LUT màu cho người làm video, tích hợp hệ gợi ý sản phẩm theo nội dung”"
TITLE = "“Xây dựng nền tảng kinh doanh LUTs và plugins cho ngành sản xuất phim và hậu kì sử dụng thuật toán Content Based Filtering”"
swap(find("Em xin cam đoan đồ án"), OLD_TITLE, TITLE)
swap(find("Từ đó em chọn đề tài"), OLD_TITLE + ".", TITLE + ". Trong phạm vi đồ án, phần kinh doanh LUT đã làm trọn luồng; phần plugin chưa triển khai và được nêu ở hướng phát triển.")
swap(find("Các số liệu, kết quả kiểm thử và hình ảnh"), "đều được trích dẫn trong danh mục tài liệu tham khảo.",
     "đều được trích dẫn trong danh mục tài liệu tham khảo. Việc sử dụng công cụ AI được khai báo ở phụ lục PL.7.")

for p in P:  # chỉ các đoạn có sẵn; mục lục và danh mục do Word cập nhật
    if not p.style.name.startswith("toc"):
        for r in p.runs:
            for k in (4, 3, 2):
                if f"Bảng 1.{k}" in r.text:
                    r.text = r.text.replace(f"Bảng 1.{k}", f"Bảng 1.{k + 1}")
cell(T[2].rows[1].cells[2], "Giá bằng đô la, giao diện tiếng Anh; các trang giới thiệu đã đọc không nêu cách gợi ý LUT tương tự")
gap = find("Từ khảo sát có thể thấy khoảng trống")
a = At(gap._p.getprevious())
a.par("n", "Để cụ thể hơn, em xem ba nền tảng nước ngoài thuộc nhóm thứ nhất (Bảng 1.2). Khảo sát ngày 24/12/2026, dựa trên trang trợ giúp và trang giá công khai, chưa dùng tài khoản trả phí; giá có thể đã thay đổi.")
a.table("Bảng 1.2. So sánh ba nền tảng LUT với DownBeat", [1500, 1950, 1950, 1950, 1950], [
    ["Tiêu chí", "Artlist", "Motion Array", "Lutify.me", "DownBeat"],
    ["Cách bán", "Theo gói năm, không bán lẻ từng LUT", "Theo gói thuê bao Everything", "Gói Professional và các bộ LUT", "Gói Miễn phí, Pro, Studio"],
    ["Giá", "Tuỳ gói, không ghi nhận", "24,99 đô la/tháng, trả theo năm", "59 đô la năm đầu, 19,90 đô la mỗi năm sau", "Pro 79.000 đ/tháng khi trả theo năm"],
    ["Xem trước", "Chọn clip mẫu gần với cảnh quay, kéo thanh so sánh", "Cửa sổ xem trước của từng LUT", "Công cụ LUTs Previewer đi kèm gói", "Ảnh trước / sau có thanh kéo, hoặc video"],
    ["Tìm, lọc", "Phong cách, tông, bão hoà, nhiệt độ, tương phản", "Phong cách, tông, bão hoà, nhiệt độ, tương phản", "Không thấy nêu bộ lọc", "Từ khoá, phong cách, danh mục"],
    ["Gợi ý LUT tương tự", "Không thấy nêu", "Không thấy nêu", "Không thấy nêu", "Theo màu đo từ file .cube, thẻ, danh mục, văn bản"],
])
a.par("n", "Nguồn: Artlist, Using Artlist’s LUTs, https://help.artlist.io/hc/en-us/articles/29597260820509; Motion Array, https://motionarray.com/luts/ và https://motionarray.com/learn/motion-array/motion-array-plans/; "
           "Lutify.me, https://lutify.me/pricing/ và https://lutify.me/products/3d-luts-packages/professional/. “Không thấy nêu” chỉ có nghĩa là các trang này không mô tả, không khẳng định nền tảng không có.")
setp(gap, "Artlist và Motion Array đã có bộ lọc theo tính chất màu, tốt hơn bộ lọc hiện tại của DownBeat, nên lọc theo màu không phải điểm mới. Khoảng trống mà đề tài hướng tới là một cửa hàng bằng tiếng Việt, giá theo VND, "
          "thanh toán bằng mã QR trong nước, và gợi ý LUT tương tự tính từ chính hiệu ứng màu đo được trong file .cube.")

swap(find("Mã nguồn đặt trong một kho"), "Mã nguồn đặt trong một kho", "Mã nguồn đặt trong một kho (https://github.com/Julytus/downBeatt)")
At(find("Mã nguồn đặt trong một kho")).par("n", "Cách dựng hệ thống từ đầu ở phụ lục PL.5. Video demo dài khoảng 45 giây (docs/video/demo-downbeat.mp4 trong kho mã) đi từ xem LUT, đăng ký, mua gói đến tải file; "
    "đơn và link payOS được tạo thật, còn bước trả tiền là webhook giả lập, không có giao dịch tiền.")

h2 = copy.deepcopy(find("PL.4. Biểu đồ lớp")._p)
end = [e for e in d.element.body if e.tag != qn("w:sectPr")][-1]
a = At(end)


def heading(text):
    e = copy.deepcopy(h2)
    a.put(e)
    setp(Paragraph(e, d._body), text)


heading("PL.5. Hướng dẫn dựng hệ thống")
a.par("n", "Cần JDK 21, Maven, Node 22 trở lên, pnpm và Docker. Các lệnh chạy từ thư mục gốc của kho mã:")
a.code("""
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
docker compose -f docker-compose.local.yml --env-file backend/.env up -d
cd backend
mvn -q -DskipTests -Djooq.codegen.skip=true package
java -jar app/target/aeoc-backend.jar        # http://localhost:9500/api
cd ../frontend                               # mở cửa sổ lệnh khác
pnpm install && pnpm dev                     # http://localhost:4500
""")
a.par("l", "Flyway tự tạo bảng, 36 LUT mẫu đã xuất bản và tài khoản; ảnh, video và file .cube mẫu tự nạp lên MinIO khi máy chủ khởi động. Ngày 24/12/2026 em đã thử phần máy chủ từ bản mã sạch với cơ sở dữ liệu trống: 21 migration chạy xong và API trả đủ 36 LUT.")
a.par("l", "Lần dựng đầu phải có tham số jooq.codegen.skip, vì khi cơ sở dữ liệu còn trống thì không sinh được mã jOOQ; mã sinh sẵn đã có trong kho.")
a.par("l", "Thanh toán cần ba khoá payOS điền vào backend/.env; không có khoá thì các phần khác vẫn chạy. Tài khoản demo cho môi trường local ghi trong README.")
a.par("l", "Kiểm thử: mvn test trong thư mục backend, pnpm test:e2e trong thư mục frontend. Số liệu ở Bảng 3.12 đến 3.14 chạy lại theo tools/danh-gia/README.md, hạt giống 42, 7, 123, 2026, 4242.")
if len(sys.argv) > 2:
    a.par("l", "Phiên bản nghiệm thu: commit " + sys.argv[2] + ".")

heading("PL.6. Nguồn tài nguyên và giấy phép")
a.table("Bảng PL.1. Tài nguyên sử dụng", [2900, 3900, 2500], [
    ["Tài nguyên", "Nguồn", "Giấy phép"],
    ["38 ảnh gốc của LUT mẫu", "Lorem Picsum (picsum.photos), ảnh lấy từ Unsplash", "Unsplash License"],
    ["2 video xem trước (flower, friday)", "Kho mdn/interactive-examples, thư mục cc0-videos", "Kho dùng CC0 1.0"],
    ["38 file .cube mẫu", "Tự sinh bằng mã của đồ án từ tham số màu", "Không lấy của bên khác"],
    ["Bộ dữ liệu D1", "Sinh bằng mã trong gói recommend/eval, hạt giống cố định", "Không lấy của bên khác"],
    ["Spring Boot, jOOQ bản mã nguồn mở, Flyway Community", "Kho Maven", "Apache License 2.0"],
    ["React, Vite, TanStack, Tailwind CSS, Recharts", "Kho npm", "MIT"],
    ["MySQL Community, MinIO", "Docker image", "GPLv2; AGPLv3"],
])
a.par("n", "Tên một số LUT mẫu như Kodak 400 hay Fuji Classic chỉ gợi phong cách màu; các LUT này không do hãng tương ứng phát hành.")

heading("PL.7. Khai báo sử dụng công cụ AI")
a.par("n", "Đồ án có sử dụng công cụ AI làm một phần công việc, gồm một phần mã nguồn:")
a.par("l", "Claude (Claude Code): soạn kế hoạch từng lát chức năng, viết các ca kiểm thử Playwright, rà soát mã, soạn tài liệu chức năng; viết phần xuất số liệu, đo hiệu năng, kiểm thử bổ sung và chỉnh sửa báo cáo theo phiếu nhận xét ngày 23/12/2026.")
a.par("l", "Gemini (qua Antigravity) và Codex: viết một phần mã máy chủ và giao diện theo các kế hoạch đó.")
a.par("l", "Phần của sinh viên: chọn đề tài và phạm vi, đọc, sửa và duyệt từng kế hoạch trước khi cài đặt, quyết định gộp mã vào nhánh chính và chịu trách nhiệm về nội dung báo cáo.")
a.par("n", "Kế hoạch, bản giao việc và quy tắc cho công cụ AI được giữ trong kho mã (thư mục plan, các tệp CLAUDE.md và AGENTS.md) để đối chiếu. Số liệu trong báo cáo lấy từ các lần chạy thật của hệ thống, không do AI ước lượng.")

d.save(os.path.join(R, "docs", "BÁO CÁO.docx"))
print("xong")
