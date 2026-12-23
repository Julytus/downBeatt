# DownBeat

Cửa hàng LUT chỉnh màu cho người làm video. Người dùng xem trước LUT bằng ảnh trước/sau hoặc video, tải miễn phí các LUT thường, còn LUT có dấu ★ (Premium) cần gói Pro hoặc Studio.

Đồ án môn học: ứng dụng thương mại điện tử. Monorepo gồm `backend/` (Spring Boot) và `frontend/` (React).

![Trang chủ](docs/img/readme/00-trang-chu.jpg)

## Trạng thái hiện tại

| Phần | Trạng thái |
|---|---|
| Kho LUT, chi tiết, tìm kiếm, danh mục, bộ sưu tập | Xong, dữ liệu thật từ backend |
| Tài khoản khách, sở thích màu, gói của tôi | Xong; chưa có quên mật khẩu và đăng nhập mạng xã hội |
| Gói Miễn phí / Pro / Studio, thanh toán payOS | Xong; payOS là chuyển khoản từng lần, không tự trừ tiền. Gói Studio chưa có phần thành viên nhóm |
| Tải LUT có kiểm quyền, link ký sẵn 5 phút | Xong |
| Hệ gợi ý theo nội dung + bộ đánh giá offline | Xong, đánh giá trên dữ liệu mô phỏng |
| Quản trị: LUT, đặc trưng màu, tài khoản, phân quyền, bảng số liệu, gợi ý | Xong |
| Quản trị: danh mục, tác giả, gói, đơn hàng | Chưa làm |
| Plugin cho phần mềm dựng phim | Chưa làm |

Video demo luồng khách (khoảng 45 giây, bước trả tiền là giả lập): [docs/video/demo-downbeat.mp4](docs/video/demo-downbeat.mp4)

## Giao diện

### Trang chủ

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/00-trang-chu-tinh-nang.jpg" alt="Băng tính năng trên trang chủ"><br><sub>Băng tính năng; header hiện menu khi đã cuộn qua hero</sub></td>
    <td width="50%"><img src="docs/img/readme/01-kho-lut.jpg" alt="Kho LUT"><br><sub>Kho LUT, giao diện sáng</sub></td>
  </tr>
</table>

Trang chủ có nút sáng / tối như các trang khác. Ở giao diện tối, các khối dùng xen kẽ hai tông nền.

### Cửa hàng

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/02-kho-lut-toi.jpg" alt="Kho LUT giao diện tối"><br><sub>Kho LUT, giao diện tối</sub></td>
    <td width="50%"><img src="docs/img/readme/03-tim-kiem.jpg" alt="Gợi ý tìm kiếm"><br><sub>Gợi ý khi gõ tìm kiếm</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/04-chi-tiet-lut.jpg" alt="Chi tiết LUT, so sánh trước sau"><br><sub>Chi tiết LUT: kéo thanh giữa để so sánh trước/sau</sub></td>
    <td><img src="docs/img/readme/05-chi-tiet-video.jpg" alt="Chi tiết LUT Premium xem trước bằng video"><br><sub>LUT ★ Premium, xem trước bằng video</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/06-danh-muc.jpg" alt="Trang danh mục"><br><sub>Trang danh mục (<code>/luts/danh-muc/dien-anh</code>)</sub></td>
    <td><img src="docs/img/readme/07-bang-gia.jpg" alt="Bảng giá"><br><sub>Bảng giá: Miễn phí, Pro, Studio; trả theo tháng hoặc năm</sub></td>
  </tr>
</table>

### Tài khoản và thanh toán

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/08-dang-ky.jpg" alt="Đăng ký"><br><sub>Đăng ký bằng email (không có đăng nhập Google)</sub></td>
    <td width="50%"><img src="docs/img/readme/09-dang-nhap.jpg" alt="Đăng nhập"><br><sub>Đăng nhập</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/10-nang-cap.jpg" alt="Mời nâng cấp khi tải LUT Premium"><br><sub>Tài khoản miễn phí bấm tải LUT ★ thì được mời nâng cấp</sub></td>
    <td><img src="docs/img/readme/11-thanh-toan.jpg" alt="Thanh toán gói Pro"><br><sub>Mua gói Pro qua payOS (bản demo, chưa trừ tiền thật)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/readme/12-tai-khoan.jpg" alt="Menu tài khoản gói Pro"><br><sub>Menu tài khoản: gói đang dùng và ngày hết hạn</sub></td>
    <td></td>
  </tr>
</table>

### Điện thoại

<p>
  <img src="docs/img/readme/13-dien-thoai.jpg" alt="Kho LUT trên điện thoại" width="260">
  &nbsp;
  <img src="docs/img/readme/14-dien-thoai-chi-tiet.jpg" alt="Chi tiết LUT trên điện thoại, giao diện tối" width="260">
</p>

### Quản trị

<table>
  <tr>
    <td width="50%"><img src="docs/img/readme/15-admin-dang-nhap.jpg" alt="Đăng nhập quản trị"><br><sub>Đăng nhập quản trị (<code>/login</code>)</sub></td>
    <td width="50%"><img src="docs/img/readme/16-admin.jpg" alt="Trang quản trị"><br><sub>Trang quản trị (đang là khung)</sub></td>
  </tr>
</table>

## Công nghệ

| | |
|---|---|
| **Backend** | Java 21, Spring Boot 3.2, jOOQ, Flyway, MySQL 8.4, MinIO (lưu file), JWT |
| **Frontend** | React 19, Vite 7, TypeScript, TanStack Router + Query + Form, Tailwind CSS 4, shadcn/ui (Radix), zustand, zod |
| **Kiểm thử** | JUnit (backend), Playwright + axe-core (E2E, kiểm tra khả năng truy cập WCAG) |
| **Hạ tầng local** | Docker Compose: MySQL, MinIO, phpMyAdmin |

## Cấu trúc thư mục

```
backend/            Spring Boot, nhiều module Maven
  entity/           Lớp sinh từ CSDL (jOOQ codegen)
  base/             Hạ tầng dùng chung: repository, xử lý lỗi, phân quyền
  authenticate/     Đăng nhập, refresh token (bảng MySQL), đếm đăng nhập sai (bộ nhớ)
  business/         Nghiệp vụ cửa hàng: LUT, gói, thanh toán, bộ sưu tập, gợi ý, đánh giá
  app/              Điểm khởi chạy, cấu hình, migration Flyway (src/main/resources/db)
frontend/
  src/routes/       Trang theo file (TanStack Router): index (trang chủ), _shop/luts, _plain/pricing, _auth/login, admin
  src/components/   shop/ (cửa hàng, trang chủ ở shop/home), admin/ (quản trị), ui/ (shadcn)
  tests/e2e/        Test Playwright
plan/               Thiết kế tổng quát + plan từng chức năng
docs/               Tài liệu chức năng, ảnh chụp giao diện
scripts/ai/         Script hỗ trợ (restart backend, chụp ảnh README, quay video demo)
tools/              Dựng dữ liệu mẫu, chạy lại số liệu đánh giá và đo hiệu năng
```

## Chạy trên máy

Cần: JDK 21, Maven, Node 22+, pnpm, Docker.

```bash
# 1. Biến môi trường (sửa mật khẩu nếu muốn)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 2. MySQL, MinIO
docker compose -f docker-compose.local.yml --env-file backend/.env up -d

# 3. Backend: http://localhost:9500/api
#    Flyway tự tạo bảng, dữ liệu mẫu (36 LUT) và tài khoản; file mẫu tự nạp lên MinIO.
#    Lần đầu CSDL còn trống nên phải bỏ qua bước sinh mã jOOQ (mã sinh sẵn đã có trong repo).
cd backend && mvn -q -DskipTests -Djooq.codegen.skip=true package && java -jar app/target/aeoc-backend.jar
#    Các lần sau trên Windows / Git Bash: sh scripts/ai/backend-restart.sh

# 4. Frontend: http://localhost:4500
cd frontend && pnpm install && pnpm dev
```

Muốn tạo đơn thanh toán thì điền `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` trong `backend/.env` (lấy ở my.payos.vn). Không có khoá thì các phần khác vẫn chạy.

Các địa chỉ khác khi chạy local:

| | |
|---|---|
| Tài liệu API (Swagger) | http://localhost:9500/api/swagger-ui.html |
| phpMyAdmin | http://localhost:8092 |
| MinIO console | http://localhost:9021 |

### Tài khoản mẫu

| Khu vực | Email | Mật khẩu | Ghi chú |
|---|---|---|---|
| Quản trị `/login` | `admin@downbeat.local` | `Admin@123` | Toàn quyền |
| Quản trị `/login` | `noaccess@downbeat.local` | `Admin@123` | Không có quyền nào |
| Cửa hàng (nút Đăng nhập) | `free@downbeat.local` | `Admin@123` | Gói Miễn phí |

Các tài khoản này chỉ có ở môi trường local (`db/seed`).

## Kiểm tra chất lượng

```bash
cd frontend && pnpm build && pnpm lint
cd frontend && pnpm test:e2e                       # Playwright, cần backend :9500, MySQL, MinIO và khoá payOS
cd backend  && mvn -q "-Djooq.codegen.skip=true" test
```

Bộ E2E của cửa hàng chạy trên 4 cỡ màn hình × 2 giao diện sáng/tối, kiểm tra luồng tải LUT, đăng ký, nâng cấp, thanh toán, và quét lỗi truy cập bằng axe (độ tương phản, cỡ vùng bấm tối thiểu 24px…).

Chạy lại số liệu đánh giá gợi ý và hiệu năng trong báo cáo: [tools/danh-gia/README.md](tools/danh-gia/README.md).

## Nguồn tài nguyên

| Tài nguyên | Nguồn, giấy phép |
|---|---|
| 38 ảnh gốc của LUT mẫu | Lorem Picsum, ảnh lấy từ Unsplash ([Unsplash License](https://unsplash.com/license)) |
| 2 video xem trước | Kho mdn/interactive-examples, thư mục `cc0-videos` (kho dùng CC0 1.0) |
| 38 file `.cube` | Tự sinh bằng mã của dự án, không lấy LUT của bên khác |

Dự án có dùng công cụ AI làm một phần mã, test và tài liệu; quy trình ghi ở [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) và `plan/`.

## Tài liệu

- [plan/thiet-ke-tong-quat.md](plan/thiet-ke-tong-quat.md): thiết kế CSDL, API, luồng thanh toán payOS và các lát chức năng sẽ làm.
- [plan/README.md](plan/README.md): danh sách plan.
- `docs/chuc-nang/`: tài liệu từng chức năng khi làm xong (phục vụ báo cáo).

Ảnh trong README chụp tự động bằng `node scripts/ai/chup-anh-readme.mjs` (chỉ chụp lại ảnh trang chủ: `README_ONLY=trang-chu node scripts/ai/chup-anh-readme.mjs`) (cần frontend :4500; ảnh quản trị cần thêm backend :9500). Giao diện đổi thì chạy lại lệnh này.
