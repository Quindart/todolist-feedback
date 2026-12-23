# Bot pull request trong Slack

Mỗi pull request có một thẻ trong kênh git, tự cập nhật theo CI, mô tả và trạng thái PR (chậm nhất khoảng 30 giây).
Thẻ hiện phần đầu của mô tả; bấm tiêu đề để xem đầy đủ trên GitHub.

| Nút | Khi bấm |
|---|---|
| **Merge** | Hỏi xác nhận, approve rồi squash merge. Chỉ chạy khi PR nhắm vào `main`, CI xanh và không có commit mới hơn thẻ. Máy ảo tự deploy sau đó |
| **Cancel** | Hỏi xác nhận, rồi đóng PR mà không merge. Nhánh vẫn còn, mở lại được trên GitHub |
| **Comment** | Mở ô nhập, gửi thành comment trên PR kèm tên bạn |

Chỉ người trong `SLACK_ALLOWED_USERS` của `env/pr-bot.env` bấm được. Comment gửi từ nút **không** gọi Hermes; muốn Hermes sửa
tiếp thì nhắn `@Hermes sửa tiếp FB-12: ...`.

## Cài đặt

`env/pr-bot.env` đã có sẵn kênh, người được phép và repo. Bạn cần điền 4 giá trị và một file key.

### 1. Slack app

1. Copy manifest: `pbcopy < env/slack-pr-bot.manifest.json`
2. Mở https://api.slack.com/apps → **Create New App** → **From a manifest** → chọn workspace → tab **JSON**, dán vào → **Create**.
3. **Basic Information** → **App-Level Tokens** → **Generate Token and Scopes**, thêm scope `connections:write`. Copy `xapp-...` vào `SLACK_APP_TOKEN`.
4. **Install App** → **Install to Workspace**. Copy `xoxb-...` vào `SLACK_BOT_TOKEN`.
5. Trong kênh git, gõ `/invite @PR Bot`.

### 2. GitHub App

Phải là App **khác** với App của Hermes, để Hermes không approve được code của chính nó.

1. Mở https://github.com/settings/apps/new. Đặt tên, ví dụ `pr-bot-<owner>`; Homepage URL điền link repo; bỏ tick **Webhook → Active**.
2. **Repository permissions**: Contents và Pull requests **Read and write**, Checks **Read-only**.
3. Chọn **Only on this account** → **Create GitHub App**. Copy **App ID** vào `GITHUB_APP_ID`.
4. **Private keys** → **Generate a private key**. Đổi tên file tải về thành `env/pr-bot.pem`, rồi chạy `chmod 600 env/pr-bot.pem`.
5. **Install App** → **Only select repositories** → chọn repo. Copy số cuối của URL vào `GITHUB_APP_INSTALLATION_ID`.

### 3. Chạy

```bash
./env/check.sh     # phải in "Đủ key."
./vm.sh apply
./vm.sh log-bot    # phải thấy "Đã nối Slack"
```

## Giới hạn

- PR sửa `.github/workflows/` có thể bị GitHub từ chối merge vì bot không có quyền Workflows. Merge PR đó trên GitHub.
- PR mở rồi đóng ngay trong vòng 30 giây có thể không có thẻ.
- Bot giữ key có quyền merge. Lộ `pr-bot.pem` thì xoá key ở trang GitHub App rồi tạo key mới.

## Thông báo git khác

Commit, nhánh, review, comment và CI do app GitHub chính thức đăng. Cài app GitHub vào Slack, rồi gõ trong kênh git:

```
/invite @GitHub
/github subscribe Quindart/todolist-feedback reviews comments workflows branches commits:*
/github unsubscribe Quindart/todolist-feedback pulls
```

Dòng cuối tắt thông báo PR bị trùng với thẻ của bot.
