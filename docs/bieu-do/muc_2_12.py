# Viết lại các đoạn văn mục 2.12 (thuật toán gợi ý) bằng lời dễ hiểu.
# Chạy bên trong chen_bao_cao.py (dùng chung d, P, set_text, new_par).
# Giữ nguyên tiêu đề, bảng và công thức; chỉ thay đoạn văn, khớp theo phần đầu đoạn gốc.

S212 = [
    ("Hệ gợi ý gồm hai phần",
     "Có thể hình dung hệ gợi ý như một nhân viên bán hàng làm việc theo hai ca, như Hình 2.16. Ca thứ nhất là "
     "chuẩn bị trước: mỗi khi kho thay đổi (xuất bản, sửa hoặc ẩn một LUT), khi máy chủ khởi động và lúc 03:00 "
     "hằng đêm, hệ thống đọc lại toàn bộ kho, ghi lại mỗi LUT trông ra sao dưới dạng một dãy số (gọi là vector "
     "đặc trưng) và lập sẵn danh sách 50 LUT giống nó nhất. Ca thứ hai diễn ra mỗi lần người dùng mở trang: hệ "
     "thống xem người đó đã xem, tải, lưu những LUT nào để đoán gu của họ, chấm điểm từng LUT theo mức hợp gu, "
     "sắp xếp lại cho đa dạng và kèm một câu giải thích vì sao gợi ý LUT đó."),
    ("Mỗi LUT được biểu diễn bằng sáu khối",
     "Để máy so sánh được hai LUT, mỗi LUT được mô tả bằng sáu nhóm thông tin, gọi là sáu khối đặc trưng "
     "(Bảng 2.18): thẻ, màu, danh mục, phong cách, văn bản và tác giả. Em giữ riêng từng khối thay vì gộp tất cả "
     "thành một dãy số dài vì hai lý do. Thứ nhất, mỗi khối cần một cách so sánh riêng: khối màu là các con số "
     "đo được, còn các khối khác là danh sách nhãn. Thứ hai, khi mỗi khối có trọng số riêng thì dễ giải thích kết "
     "quả (chẳng hạn “LUT này được gợi ý chủ yếu vì cùng tông màu”), dễ tinh chỉnh và dễ thử bỏ bớt một khối để "
     "xem khối đó đóng góp bao nhiêu."),
    ("Thẻ và màu là hai nguồn",
     "Cột “Mã hoá” cho biết cách đổi mỗi khối thành dãy số: one-hot và multi-hot nghĩa là đánh dấu có hay không "
     "có từng nhãn; TF-IDF và z-score được giải thích ngay dưới đây. Trọng số cho biết mỗi khối được tính nặng "
     "bao nhiêu khi so sánh. Thẻ và màu mô tả chi tiết nhất việc “LUT trông ra sao” nên nặng nhất. Danh mục và "
     "phong cách cũng là nhãn nhưng chia thô hơn. Tiêu đề và mô tả thường để đặt tên cho hay hơn là để tả màu, "
     "nên chỉ được tính nhẹ. Tác giả chỉ là tín hiệu phụ. Đây là bộ trọng số ban đầu; mục 3.5 làm thí nghiệm để "
     "chỉnh lại."),
    ("Với khối thẻ, trọng số TF-IDF",
     "Với khối thẻ, không phải thẻ nào cũng có giá trị như nhau. Thẻ mà rất nhiều LUT cùng có thì hầu như không "
     "giúp phân biệt, còn thẻ hiếm như “hoàng hôn” nói lên nhiều điều hơn. Cách tính TF-IDF thể hiện đúng điều "
     "đó: thẻ t có mặt ở LUT i thì được điểm tf × idf, với tf bằng 1 nếu LUT có thẻ và 0 nếu không, còn idf càng "
     "lớn khi thẻ càng hiếm trong kho:"),
    ("N là số LUT đã xuất bản",
     "Trong đó N là số LUT đã xuất bản và df(t) là số LUT có thẻ t. Sau đó dãy số của mỗi LUT được chuẩn hoá L2, "
     "tức là co giãn về cùng một độ dài, để mọi LUT được so trên cùng một thang dù có nhiều hay ít thẻ. Thẻ được "
     "đưa về chữ thường, bỏ khoảng trắng thừa và giữ nguyên dấu tiếng Việt. Một bảng đồng nghĩa nhỏ trong cấu "
     "hình gộp các cách viết khác nhau của cùng một ý, như “đen trắng”, “trắng đen” và “b&w”."),
    ("Một LUT chỉ được xuất bản khi",
     "Hệ thống chỉ cho xuất bản một LUT khi LUT đó đã có file .cube được đo màu, có ít nhất 3 thẻ và ít nhất một "
     "danh mục ngoài nhóm phần mềm. Nhờ quy định này, LUT nào cũng đủ sáu khối thông tin và thuật toán không phải "
     "xử lý trường hợp thiếu dữ liệu."),
    ("Đây là khối cần nhiều công nhất",
     "Đây là phần khó nhất về chuyên môn. Thẻ và danh mục do con người gán nên có thể thiếu, sai, hoặc mỗi tác "
     "giả gọi một kiểu. Còn file .cube ghi chính xác LUT biến mỗi màu thành màu nào, nên có thể đo bằng số, "
     "giống như đặt LUT lên cân thay vì hỏi người bán. Quy trình gồm năm bước:"),
    ("-\tĐọc file",
     "-\tĐọc file: kiểm tra file có khai báo kích thước (LUT_3D_SIZE), đủ số dòng và mọi giá trị đều là số. "
     "File LUT 1D hoặc file thiếu dòng bị từ chối."),
    ("-\tLấy mẫu",
     "-\tLấy mẫu: dù LUT có kích thước 17, 33 hay 65, hệ thống đều dùng cùng một bộ 17 × 17 × 17 = 4913 màu thử "
     "(LUT 17 lấy hết, LUT 33 cứ 2 điểm lấy 1, LUT 65 cứ 4 điểm lấy 1). Nhờ vậy mọi LUT được chấm trên cùng một "
     "bộ màu và so sánh mới công bằng."),
    ("-\tĐổi sang CIELAB",
     "-\tĐổi màu thử và màu kết quả sang không gian màu CIELAB, nơi khoảng cách giữa hai màu gần với cảm nhận "
     "của mắt người (đi từ sRGB qua XYZ với điểm trắng D65; giá trị ngoài [0, 1] bị cắt)."),
    ("-\tTính 10 đặc trưng",
     "-\tTính 10 đặc trưng ở Bảng 2.19 bằng cách so màu kết quả với màu thử, rồi lấy trung bình trên các điểm "
     "mẫu."),
    ("-\tChuẩn hoá",
     "-\tĐưa về cùng thang đo: mỗi đặc trưng có thang riêng (độ tương phản quanh 1, độ ấm có thể tới 20), nên "
     "được đổi sang z-score, tức là đo xem LUT lệch bao nhiêu so với mức trung bình của cả kho. Giá trị quá xa "
     "(ngoài [−3, 3]) bị cắt về biên để một LUT đặc biệt không kéo lệch cả kho."),
    ("Các đặc trưng này khớp",
     "Mười đặc trưng này gần với cách người chỉnh màu vẫn mô tả một “look”. Chẳng hạn LUT đen trắng có độ bão hoà "
     "gần 0 và is_mono bằng 1; LUT teal & orange làm vùng tối ngả xanh (shadow_b âm) và vùng sáng ngả cam "
     "(highlight_b dương); LUT hoàng hôn có độ ấm dương rõ rệt. LUT không đổi gì (identity) cho độ sáng 0, tương "
     "phản 1, bão hoà 1 và mọi độ lệch màu bằng 0; em dùng nó làm ca kiểm thử để chắc rằng phép đo đúng."),
    ("Với các khối rời rạc",
     "Với các khối nhãn (thẻ, danh mục, phong cách, văn bản, tác giả), hai LUT được so bằng độ tương đồng cosine, "
     "hiểu đơn giản là xem hai danh sách nhãn trùng nhau đến mức nào. Với khối màu, hệ thống đo khoảng cách giữa "
     "hai bộ 10 con số rồi đổi khoảng cách thành độ giống bằng hàm RBF: càng gần thì càng gần 1, càng xa thì "
     "càng tiến về 0:"),
    ("Em không dùng cosine",
     "Em không dùng cosine cho khối màu vì cosine chỉ xét hai LUT có cùng hướng hay không, nên một LUT hơi ấm "
     "(độ ấm z = 0,5) và một LUT rất ấm (z = 2,5) bị coi là giống hệt nhau. Với màu, người xem cảm nhận rõ hiệu "
     "ứng mạnh hay nhẹ, nên phải dùng khoảng cách. Chia cho 2D để kết quả không phụ thuộc số đặc trưng. Độ giống "
     "luôn nằm trong [0, 1], một LUT so với chính nó cho 1, và so A với B cũng bằng so B với A. Bảng "
     "lut_similarity lưu sẵn 50 LUT giống nhất của mỗi LUT. Với kho 1000 LUT, tính lại cả bảng mất chưa tới một "
     "giây, nên mỗi lần kho đổi em tính lại toàn bộ cho đơn giản."),
    ("Hồ sơ người dùng nằm cùng",
     "Hồ sơ người dùng là bản mô tả gu của một người, viết bằng đúng sáu khối như một LUT. Nhờ vậy có thể so một "
     "người với một LUT giống như so hai LUT với nhau. Hồ sơ được tổng hợp từ những gì người đó đã làm "
     "(Bảng 2.20). Hành động càng thể hiện sự quan tâm thật thì càng được tính nặng: xem (1) < xem trước (2) < "
     "lưu vào bộ sưu tập (4) < tải (5) < trả tiền (6); bấm “Không quan tâm” bị tính âm."),
    ("Không đưa vào hồ sơ",
     "Có ba thứ không đưa vào hồ sơ: những LUT chỉ hiện ra mà người dùng không bấm (quá nhiễu), gói người dùng "
     "đang dùng (không nói lên gu màu, chỉ dùng lúc xếp hạng) và thông tin cá nhân."),
    ("Các sự kiện được gộp",
     "Các hành động được gộp theo cặp (LUT, loại hành động), ví dụ “đã xem LUT A” hay “đã tải LUT B”. Mỗi cặp e "
     "được tính một hệ số c, phụ thuộc vào loại hành động, số lần lặp lại và hành động đã cách đây bao lâu:"),
    ("Logarit để xem",
     "Công thức có hai ý. Thứ nhất, logarit làm cho việc xem một LUT mười lần không bị tính nặng gấp mười lần "
     "xem một lần: lặp lại vẫn thêm điểm nhưng thêm ít dần. Thứ hai, cứ sau 30 ngày một hành động chỉ còn một "
     "nửa giá trị, vì gu của người làm video đổi theo dự án (tháng này phim cưới, tháng sau vlog du lịch). Hệ "
     "thống chỉ xét 180 ngày gần nhất và tối đa 200 cặp gần nhất. Với các khối nhãn, hồ sơ là trung bình của "
     "các LUT người dùng đã tương tác, LUT nào có hệ số lớn thì góp phần nhiều hơn:"),
    ("Sự kiện SEARCH đóng góp",
     "Từ khoá tìm kiếm góp vào hồ sơ các thẻ khớp với từ khoá; lần bấm lọc theo phong cách góp phong cách đó. "
     "Lần bấm “Không quan tâm” có hệ số âm nên đẩy hồ sơ ra xa LUT bị bỏ qua. Riêng khối màu chỉ lấy trung bình "
     "các LUT có tín hiệu dương, vì hồ sơ màu giống một điểm trên bản đồ màu: nếu trừ đi, điểm này có thể bị đẩy "
     "tới vùng không có LUT nào."),
    ("Khách vãng lai vẫn có hồ sơ",
     "Khách chưa đăng nhập vẫn có hồ sơ, nhận diện bằng anonId, một mã ngẫu nhiên (UUID) do trình duyệt tạo và "
     "lưu trong localStorage. Khi khách đăng nhập hoặc đăng ký, giao diện gọi API gộp và máy chủ gắn các hành "
     "động ẩn danh đó vào tài khoản (UPDATE user_event SET user_id = ? WHERE anon_id = ? AND user_id IS NULL), "
     "nên những gì khách đã xem trước khi đăng ký không bị mất. Hồ sơ được tính khi cần và giữ trong bộ nhớ đệm "
     "5 phút. Bộ nhớ đệm bị xoá ngay khi người dùng tải, thêm vào bộ sưu tập, bấm “Không quan tâm” hoặc lưu sở "
     "thích, vì sau những thao tác này người dùng mong thấy gợi ý đổi ngay."),
    ("Bước “Bạn thích phong cách",
     "Người dùng mới chưa có lịch sử nên hệ thống chưa biết gu của họ. Để có điểm xuất phát, ngay sau khi đăng ký "
     "có bước hỏi “Bạn thích phong cách màu nào?”. Từ câu trả lời, hệ thống tạo hồ sơ khai báo E_u: khối phong "
     "cách và danh mục lấy thẳng từ lựa chọn; các khối thẻ, màu và văn bản lấy trung bình của những LUT thuộc "
     "các danh mục đã chọn. Nói cách khác, hệ thống “mượn” đặc trưng của sản phẩm: người chọn “Phim nhựa” và "
     "“Ấm áp” nhận hồ sơ màu bằng trung bình màu của các LUT phim nhựa và ấm áp trong kho. Khi người dùng bắt "
     "đầu có hành động thật, hồ sơ cuối cùng trộn hai phần:"),
    ("n là số LUT khác nhau",
     "Trong đó n là số LUT khác nhau mà người dùng có tín hiệu dương, còn α là phần dành cho lời khai báo. Chưa "
     "có hành động nào thì α = 1, tức là chỉ dựa vào khai báo; đã tương tác với 5 LUT thì khai báo và hành vi "
     "mỗi bên một nửa; với 20 LUT thì khai báo chỉ còn 20%. Lời khai báo không bao giờ mất hẳn nhưng nhường chỗ "
     "dần cho hành vi thật, vì lúc đăng ký người dùng thường chọn theo cảm tính. Giao diện biết hệ thống đang ở "
     "mức nào nhờ trường strategy trong kết quả trả về (Bảng 2.21)."),
    ("Với mức 3",
     "Ở mức 3, khi chưa biết gì về người dùng, danh sách là các LUT được tải nhiều trong 30 ngày, nhưng xếp xen "
     "kẽ theo phong cách (lần lượt lấy LUT phổ biến nhất của từng phong cách) để người dùng thấy đủ các kiểu màu. "
     "Mỗi lần bấm vào một LUT được ghi lại là một lượt xem, nên chỉ sau vài lần bấm hệ thống đã chuyển sang gợi ý "
     "theo hồ sơ. LUT vừa xuất bản đã có đủ đặc trưng nội dung ngay khi đăng, nên được chấm điểm như mọi LUT khác "
     "và có thể lên đầu danh sách của người hợp gu ngay trong ngày. Cách gợi ý chỉ dựa vào độ phổ biến không làm "
     "được điều này, vì LUT mới chưa có lượt tải nào."),
    ("Điểm của LUT i với người dùng u",
     "Để chấm mức hợp gu của LUT i với người dùng u, hệ thống dùng đúng công thức so sánh hai LUT ở mục 2.12.4, "
     "chỉ thay LUT thứ nhất bằng hồ sơ người dùng:"),
    ("Các bước xếp hạng",
     "Danh sách “Dành cho bạn” được lập theo bốn bước: bỏ các LUT người dùng đã tải hoặc đã bấm “Không quan "
     "tâm”; chấm điểm mọi LUT còn lại; giữ 100 LUT điểm cao nhất; rồi sắp xếp lại bằng MMR để danh sách không "
     "toàn những LUT na ná nhau. MMR chọn lần lượt từng LUT: LUT đầu tiên là LUT điểm cao nhất; mỗi LUT tiếp "
     "theo được cộng điểm vì hợp gu nhưng bị trừ điểm nếu quá giống những LUT đã chọn. Với λ\u00a0=\u00a00,7, mức hợp gu "
     "chiếm 70% và độ khác biệt chiếm 30%:"),
    ("Với khách Miễn phí",
     "Với người dùng gói Miễn phí và khách chưa đăng nhập, LUT Premium chiếm tối đa khoảng một phần ba danh sách: "
     "đủ để người dùng biết đến và muốn nâng cấp, nhưng không biến khối gợi ý thành quảng cáo. Hai LUT bằng điểm "
     "thì LUT nhiều lượt tải hơn đứng trước, nếu vẫn bằng thì xếp theo mã. Ở trang chi tiết của một LUT c, khối "
     "“Có thể bạn cũng thích” lấy ứng viên từ 50 LUT giống c nhất đã tính sẵn trong bảng lut_similarity, nên "
     "không phải tính lại cả kho. Điểm của mỗi ứng viên chủ yếu dựa vào độ giống với LUT đang xem (80%), phần "
     "còn lại dựa vào gu của người xem (20%):"),
    ("Phần 0,2 cá nhân hoá nhẹ",
     "Phần 20% này cá nhân hoá nhẹ: hai người cùng xem một LUT phim nhựa, nhưng người hay tải LUT ấm sẽ thấy các "
     "LUT phim nhựa tông ấm xếp lên trước. Mỗi LUT được gợi ý đều kèm một câu giải thích. Câu này được chọn theo "
     "khối đóng góp nhiều điểm nhất và theo LUT trong lịch sử của người dùng giống LUT được gợi ý nhất, ví dụ "
     "“Cùng phong cách Ấm áp với Hoàng Hôn Sài Gòn bạn đã tải” hay “Vì bạn thích phong cách Phim nhựa”."),
    ("Để dễ theo dõi, ví dụ chỉ dùng",
     "Ví dụ sau tính tay một trường hợp nhỏ để thấy thuật toán chạy thế nào. Cho gọn, ví dụ chỉ dùng ba khối với "
     "trọng số minh hoạ: thẻ 0,4, phong cách 0,3, màu 0,3; coi mọi thẻ hiếm như nhau (idf bằng 1); khối màu chỉ "
     "giữ hai đặc trưng là độ ấm (warmth) và độ bão hoà (saturation), đã đổi sang z-score, nên D = 2. Kho có năm "
     "LUT như Bảng 2.22."),
    ("Người dùng hôm nay tải A",
     "Giả sử người dùng hôm nay tải A (trọng số 5, còn nguyên giá trị, c = 5) và 30 ngày trước có xem C (trọng "
     "số 1, đã giảm một nửa, c = 0,5). Tổng hệ số là 5,5, nên trong hồ sơ A chiếm khoảng 91% còn C chỉ khoảng 9%. "
     "Cụ thể, ở khối thẻ, hai thẻ “hoàng hôn” và “ấm” của A mỗi thẻ được 5 × 0,707 / 5,5 = 0,643, còn ba thẻ của "
     "C mỗi thẻ được 0,5 × 0,577 / 5,5 = 0,0525. Ở khối phong cách, am-ap được 0,909 và lanh được 0,091. Hồ sơ "
     "màu là (0,973; 0,709), nghiêng hẳn về phía ấm và tươi như A. A đã tải nên bị loại; điểm của bốn LUT còn "
     "lại ở Bảng 2.23."),
    ("Thứ tự khi dùng đủ khối",
     "Khi dùng đủ ba khối, thứ tự là D, B, E, C; khi chỉ dùng thẻ, thứ tự là D, B, C, E. Khác biệt nằm ở E “Cam "
     "Cháy”. Tác giả của E ghi thẻ “cam” chứ không ghi “ấm”, nên E không chung thẻ nào với A; nếu chỉ dựa vào "
     "thẻ, E được 0 điểm và xếp sau cả C, một LUT tông lạnh mà người dùng chỉ lướt qua một lần từ lâu. Nhưng khi "
     "đo trực tiếp từ file, E ấm và tươi gần như A, nên cách dùng đủ khối xếp E thứ ba. Ví dụ nhỏ này chính là "
     "giả thuyết H2 ở mục 3.5 thu nhỏ: đo màu từ file giúp tìm ra những LUT hợp gu mà thẻ bỏ sót."),
]

_h = [i for i, p in enumerate(P) if p.style.name == "Heading 2" and p.text.startswith("2.12.")]
_e = [i for i, p in enumerate(P) if p.style.name == "Heading 2" and p.text.startswith("2.13.")]
assert len(_h) == 1 and len(_e) == 1, (_h, _e)
_sec = P[_h[0]:_e[0]]
for _start, _text in S212:
    _m = [p for p in _sec if p.text.startswith(_start)]
    assert len(_m) == 1, (_start, len(_m))
    set_text(_m[0]._p, _text)

# 2.12.4 bắt đầu thẳng bằng công thức: thêm một câu dẫn trước công thức sim.
_h4 = [p for p in _sec if p.text.startswith("2.12.4.")]
assert len(_h4) == 1
_h4[0]._p.addnext(new_par(
    "normal",
    "Độ giống nhau của hai LUT được tính bằng cách so từng khối rồi cộng lại theo trọng số: khối nào giống nhau "
    "và có trọng số lớn thì đóng góp nhiều. Kết quả nằm từ 0 (khác hẳn) đến 1 (giống hệt):"))
print("  2.12: đã viết lại", len(S212), "đoạn")
