# Mô phỏng định tuyến đa chặng trong WSN

Web phát lại các lượt chạy của năm giao thức Shortest-hop, MTE, AODV, GEAR và ARPEES, dùng song song với slide.

## Cách chạy

Cần Node.js 20 trở lên.

```sh
make run     # mở web trong trình duyệt, tự cài thư viện nếu chưa có
make build   # dựng thành một file dist/index.html, mở được khi không có mạng
```

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| `1` `2` | Chọn cảnh |
| `Q` `W` `E` `R` `T` | Chọn giao thức |
| `Space` | Chạy hoặc dừng |
| `←` `→` | Nhảy giữa các mốc |
| `↑` `↓` | Đổi tốc độ tua |
| `F` | Toàn màn hình |
| `H` | Ẩn hoặc hiện các nút |

Ở cảnh So sánh năm giao thức, bấm vào một node để xem lịch sử đổi đường.

## Dữ liệu

Dữ liệu trong `src/data/` được ghi từ bộ mô phỏng ở thư mục `wsn` đặt bên cạnh. Ghi lại bằng `make -C ../wsn web-data`.
