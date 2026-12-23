# Slack hoạt động thế nào trong dự án này

Slack là nơi **nhận góp ý của khách, ra lệnh cho Hermes và nhận kết quả**. Mọi việc diễn ra trong kênh `#feedback`, mỗi góp ý là một thread có mã `FB-<số>`.

## Toàn bộ luồng

```mermaid
sequenceDiagram
    actor K as Khách
    participant A as Todolist (máy ảo)
    participant S as Slack (kênh feedback)
    actor B as Bạn
    participant H as Hermes (máy ảo)
    participant G as GitHub

    K->>A: Gửi góp ý trên web
    A->>S: Feedback Bot đăng "FB-12 · feedback mới"
    B->>S: @Hermes fix FB-12 (trong thread)
    S->>H: Chuyển lệnh
    H->>A: Đọc nội dung FB-12
    H->>G: Sửa code, mở PR, chờ CI
    H->>S: Trả link PR và kết quả CI
    B->>G: Xem code, approve, merge
    G->>G: Build image mới
    A->>G: Kiểm tra mỗi phút, kéo image về
    A->>S: Feedback Bot báo "FB-12 đã deploy" (cùng thread)
```

Bạn chỉ làm hai việc: **ra lệnh trong Slack** và **merge PR trên GitHub**.

## Hai bot, hai nhiệm vụ

| | Feedback Bot | Hermes |
|---|---|---|
| Nhiệm vụ | Đăng góp ý mới, báo kết quả deploy | Nhận lệnh, sửa code, mở PR |
| Chiều tin | Chỉ gửi | Nhận và gửi |
| Cách kết nối | Gọi `chat.postMessage` | Socket Mode: Hermes tự nối ra Slack, máy ảo không cần mở cổng |
| Token | `xoxb-` trong `env/app.env` | `xoxb-` và `xapp-` trong `env/hermes.env` |
| Chạy ở đâu | Bên trong app todolist (`src/notifier.ts`) | Dịch vụ `hermes-gateway` |

Mặc định Hermes bỏ qua tin do bot gửi. Vì vậy góp ý mới **không** tự kích hoạt việc sửa code, phải có người ra lệnh.

## Cách dùng

| Bạn muốn | Nhắn trong thread của góp ý |
|---|---|
| Sửa một góp ý | `@Hermes fix FB-12` |
| Sửa tiếp PR đang mở | `@Hermes sửa tiếp FB-12: đổi nút sang màu xanh` |

- **Luôn ghi mã FB**, kể cả khi nhắn trong thread. Thiếu mã thì Hermes hỏi lại.
- Góp ý mơ hồ như "UI xấu quá" thì Hermes hỏi lại chứ không đoán. Nên nói rõ muốn sửa gì ngay trong lệnh.
- Đã có PR đang mở thì `fix` chỉ trả lại link PR đó.
- CI đỏ thì Hermes tự sửa tối đa 2 lần, sau đó dừng và báo bạn.
- Khi merge, **giữ `(FB-12)` trong tiêu đề commit**. Hệ thống dựa vào đó để biết góp ý nào đã xong; mất mã thì không có tin "đã deploy".

Hermes chỉ nghe người có trong `SLACK_ALLOWED_USERS`, ở kênh trong `SLACK_ALLOWED_CHANNELS`. Tin nhắn riêng đã bị tắt.

## Vì sao tin không bị mất

App không gửi thẳng lên Slack mà ghi vào bảng `outbox` trước:

1. Góp ý và tin Slack được lưu cùng lúc vào SQLite, rồi trả lời khách ngay.
2. Cứ 2 giây, app gửi các tin đang chờ.
3. Slack lỗi thì thử lại sau 5 giây, 10 giây, 20 giây... tối đa 15 phút một lần.
4. Tin đầu gửi xong, app lưu `slack_ts` của nó để tin "đã deploy" vào đúng thread.

Đổi lại, tin có thể bị gửi trùng nếu Slack đã nhận nhưng phản hồi bị mất giữa đường.

Trạng thái góp ý: `pending` (chưa lên Slack) → `notified` (đã lên Slack) → `done` (đã deploy).

## Khi có trục trặc

| Hiện tượng | Kiểm tra |
|---|---|
| Góp ý không hiện trên Slack | `./vm.sh outbox` xem tin `CHƯA GỬI`, `./vm.sh log-app` xem lỗi. `not_in_channel`: gõ `/invite @Feedback Bot`. `invalid_auth`: token sai |
| `@Hermes` không trả lời | `./vm.sh status` xem Hermes có `active` không, rồi `./vm.sh log-slack`. Kiểm tra Hermes đã được mời vào kênh và ID của bạn có trong `SLACK_ALLOWED_USERS` |
| Hermes nhận lệnh nhưng không ra PR | `./vm.sh log-hermes` và `./vm.sh log-error` |
| Đã merge mà chưa báo deploy | `./vm.sh prs` xem build xong chưa, `./vm.sh log-deploy` xem deploy, và tiêu đề commit có mã FB không |
| Kênh báo "Deploy bản ... thất bại" | Bản mới không qua health check, app đã quay về bản cũ. Tin này nằm ngoài thread vì không gắn với một góp ý cụ thể |

Sửa key trong `env/` xong thì chạy `./vm.sh apply` để áp dụng. Lệnh này cần `deploy/` và `hermes/` không còn thay đổi chưa commit.

Cách tạo hai Slack app và lấy token: [step-setup-key.md](step-setup-key.md).
