# Chạy lại số liệu bổ sung (phiếu nhận xét 23/12/2026)

## Độ nhạy mô phỏng (Bảng 3.12, 3.13)

Chạy trong `backend/`, mỗi cấu hình và hạt giống một lệnh. Thư mục xuất đặt tên `<cấu hình>-<hạt giống>`:

```bash
java -jar app/target/aeoc-backend.jar --spring.profiles.active=local,eval --eval.save=false \
  --eval.seeds=42 --eval.scenarios=standard \
  --eval.algorithms=random,popular,cbf-tag,cbf-full,m-mau,m-mac-dinh \
  --eval.sim-popular-shown=12 --eval.sim-popularity-weight=1 --eval.export-dir=<thư mục>/A-42
python -X utf8 ../tools/danh-gia/phan_tich.py <thư mục>
```

| Cấu hình | `sim-popular-shown` | `sim-popularity-weight` |
|---|---|---|
| A (gốc) | 12 | 1 |
| B | 6 | 1 |
| C | 0 | 1 |
| D | 12 | 0 |
| E | 0 | 0 |

Hạt giống: 42, 7, 123, 2026, 4242. `eval.save=false` để không ghi vào `rec_eval_run`. Mỗi lệnh khoảng 100 giây khi chạy 4 lệnh song song.

## Hiệu năng (Bảng 3.14)

```bash
cd backend
mvn "-Djooq.codegen.skip=true" -pl business -am test -Dtest=RecommendBenchmark -Dsurefire.failIfNoSpecifiedTests=false
bash ../tools/benchmark/tao_csdl_do.sh downBeat_b1000 1000
# bật backend với SPRING_DATASOURCE_URL trỏ CSDL đo, BACKEND_PORT=9601, SEED_MINIO_ENABLED=false
python -X utf8 ../tools/benchmark/http_bench.py 9601 1000
```

Đo khi máy rảnh. Kết quả đã dùng trong báo cáo nằm ở `ket-qua/` và `../benchmark/ket-qua/`.
