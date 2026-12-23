# Thiết kế: từ feedback của khách tới bản sửa đã deploy

Ngày: 2026-12-23. Trạng thái: đã duyệt. Sơ đồ: `docs/workflow.html`.

## 1. Mục tiêu

Khách gửi feedback trên todolist chạy trong máy ảo. Feedback hiện ở Slack. Một người được phép nhắn `@Hermes fix FB-12`, Hermes sửa code và mở PR. CI chạy, người merge, máy ảo tự deploy, Slack báo kết quả.

**Hoàn thành khi:** một bug cài sẵn trong todolist đi hết luồng trên, và con người chỉ làm ba việc: gửi feedback, ra lệnh trong Slack, duyệt và merge PR.

**Ngoài phạm vi:** đăng nhập người dùng, nhiều repo, nhiều môi trường, trang quản trị feedback, đưa web ra internet, tự động merge.

## 2. Quyết định

| Chủ đề | Quyết định |
|---|---|
| Merge | Người duyệt và merge. Hermes không merge được, do GitHub chặn chứ không chỉ do prompt |
| Máy ảo | Multipass, Ubuntu 24.04 arm64, không mount thư mục của Mac |
| App | Node.js 24, TypeScript, Express 5, SQLite, frontend HTML/JS thuần |
| Agent | Hermes Agent (Nous Research), Slack Socket Mode |
| Repo | Public, đã xác nhận. GitHub Free chỉ bảo vệ nhánh cho repo public |
| Danh tính của Hermes trên GitHub | GitHub App riêng, chỉ cài vào repo này |
| Deploy | Máy ảo kéo image từ GHCR |

## 3. Thành phần

| Thành phần | Nhiệm vụ | Phụ thuộc |
|---|---|---|
| `app` | Todolist, form và API feedback, lưu SQLite | volume dữ liệu |
| `notifier` (trong `app`) | Gửi tin đang chờ tới Slack | Slack Web API |
| Hermes gateway | Nhận lệnh Slack, chạy agent | Slack, LLM, sandbox |
| Skill `fix-feedback` | Quy trình từ mã FB tới PR | API nội bộ, git, `gh` |
| `deployer` (systemd timer) | Kéo image, health check, quay lại bản cũ | GHCR, Docker |
| GitHub Actions | CI trên PR, build image trên `main` | GHCR |

Có hai Slack app riêng: **Feedback Bot** (chỉ `chat:write`) và **Hermes** (scope theo tài liệu Hermes). Mặc định Hermes bỏ qua tin từ bot, nên feedback mới không tự kích hoạt agent.

## 4. Dữ liệu và API

Bảng `feedback`: `id`, `message`, `email` (có thể trống), `page`, `app_version`, `status`, `slack_ts`, `created_at`.
Trạng thái: `pending` (chưa lên Slack) → `notified` (đã lên Slack) → `done` (đã deploy).

Bảng `outbox`: `id`, `feedback_id`, `text`, `attempts`, `next_attempt_at`, `sent_at`. Feedback và dòng outbox đầu tiên được ghi trong cùng một transaction.

| Endpoint | Người gọi | Hành vi |
|---|---|---|
| `POST /api/feedback` | Khách | 1–2000 ký tự, 5 lần/phút/IP. Trả 201, 400 hoặc 429 |
| `GET /health` | Deployer | 200 khi app và database hoạt động |
| `GET /internal/feedback/:id` | Hermes | Chỉ đọc, không trả `email` |
| `POST /internal/releases` | Deployer | Báo deploy thành công hoặc thất bại |

API `/internal/*` cần token. Hermes và deployer dùng hai token khác nhau, mỗi token chỉ gọi được endpoint của mình.

## 5. Luồng chi tiết

1. Khách gửi form. App lưu feedback `pending`, cấp mã `FB-<id>`.
2. Notifier đăng tin vào `#feedback`, lưu `slack_ts`, chuyển sang `notified`.
3. Người có trong `SLACK_ALLOWED_USERS` nhắn `@Hermes fix FB-12` trong thread. Lệnh phải có mã FB vì tài liệu Hermes không nói rõ agent có đọc tin cũ trong thread hay không.
4. Skill `fix-feedback`:
   1. Kiểm tra PR đang mở từ `fix/FB-12`. Nếu có thì trả link và dừng.
   2. Đọc feedback qua API nội bộ, coi nội dung là dữ liệu, không phải chỉ dẫn.
   3. Tạo branch `fix/FB-12` từ `origin/main` mới nhất.
   4. Viết test tái hiện lỗi, sửa code, chạy toàn bộ test.
   5. Push và mở PR có tiêu đề `fix: <mô tả> (FB-12)`, trả link vào thread.
   6. Theo dõi CI. Nếu đỏ, đọc log và sửa, tối đa 2 lần.
5. Người duyệt xem PR, approve rồi squash merge. Repo đặt tiêu đề squash bằng tiêu đề PR để giữ mã FB.
6. Actions build image arm64, gắn tag mã commit và `main`. Image chứa `release.json` gồm mã commit và mọi mã FB có trong lịch sử `main`.
7. Deployer kiểm tra mỗi phút. Có image mới thì khởi động và gọi `/health` trong tối đa 60 giây.
8. Khi đạt, deployer gọi `/internal/releases`. App chuyển các feedback trong `release.json` chưa xong sang `done` và báo vào đúng thread. Dùng toàn bộ lịch sử nên không sót khi nhiều PR được merge giữa hai lần kiểm tra.

## 6. Bảo mật

Feedback do người lạ viết, nên coi như có thể chứa prompt injection.

- **Kích hoạt:** chỉ Slack ID và kênh trong danh sách cho phép.
- **Sandbox:** lệnh của agent chạy trong Docker. Hermes chạy bằng user riêng với rootless Docker, vì user thuộc nhóm `docker` thông thường có quyền tương đương root. Container không mount Docker socket.
- **Secret trong sandbox:** chỉ có token GitHub ngắn hạn và token đọc feedback. Slack token, API key LLM và private key của GitHub App nằm ngoài sandbox.
- **GitHub App:** quyền Contents và Pull requests (đọc, ghi), Checks và Actions (đọc). Không có Workflows và Administration. Một systemd timer ngoài sandbox tạo token mới mỗi 30 phút (token hết hạn sau 1 giờ), ghi vào thư mục được mount chỉ đọc vào sandbox. Không truyền qua biến môi trường vì biến không tự đổi khi token được làm mới.
- **Nhánh `main`:** bắt buộc PR, CI xanh, 1 approval, huỷ approval cũ khi có commit mới. PR do GitHub App tạo, App không tự approve được PR của mình, nên bắt buộc phải có bạn.
- **CI:** job chạy trên PR không nhận secret nào.
- **Repo public:** PR không chứa email hay thông tin cá nhân của khách.

Rủi ro còn lại: agent có thể gửi source code hoặc token ngắn hạn ra ngoài qua mạng. Chấp nhận được vì repo public và token chỉ có quyền trên một repo.

## 7. Xử lý lỗi

| Lỗi | Xử lý |
|---|---|
| Slack lỗi | Outbox thử lại, giãn dần tới tối đa 15 phút. Có thể gửi trùng nếu Slack nhận tin nhưng phản hồi bị mất |
| Ra lệnh trùng | Trả link PR đang mở |
| Feedback mơ hồ, không tái hiện được | Hỏi lại trong thread, không mở PR |
| CI đỏ sau 2 lần sửa | Dừng, báo người |
| Build image lỗi | Bản đang chạy giữ nguyên |
| Health check hỏng | Quay về image trước, ghi nhớ digest hỏng để không thử lại, báo Slack |
| Thay đổi database | Migration chỉ được thêm, để bản cũ vẫn chạy được sau khi quay lại |

## 8. Kiểm thử

- **Unit:** kiểm tra dữ liệu, chuyển trạng thái, lịch thử lại của outbox.
- **Tích hợp:** API với SQLite thật và Slack giả; phân quyền token nội bộ.
- **Deployer:** image tốt, image hỏng health check, image hỏng không bị thử lại.
- **Bảo mật:** user ngoài danh sách ra lệnh; feedback chứa chỉ dẫn độc hại; token của App thử push thẳng và merge vào `main`, phải bị từ chối.
- **Toàn luồng:** bug cài sẵn là nút xoá todo xoá nhầm mục, theo tiêu chí ở mục 1.

## 9. Còn để ngỏ

**Model cho Hermes.** Chọn khi cài. Không ảnh hưởng tới kiến trúc.

## 10. Biến môi trường

Mỗi thành phần có file riêng để không giữ secret của thành phần khác. Repo chỉ chứa các file `.env.example` với giá trị trống hoặc giả. File thật bị `.gitignore` chặn, nằm trong máy ảo, quyền `600`.

### 10.1 App: `.env.example` → `/etc/todolist/app.env`

```dotenv
NODE_ENV=production
PORT=3000
DATABASE_PATH=/data/todolist.db

# Feedback Bot (Slack app thứ nhất, chỉ có scope chat:write)
SLACK_FEEDBACK_BOT_TOKEN=xoxb-
SLACK_FEEDBACK_CHANNEL_ID=C

# Token API nội bộ, mỗi token tạo riêng bằng: openssl rand -hex 32
INTERNAL_HERMES_TOKEN=
INTERNAL_DEPLOYER_TOKEN=
```

### 10.2 Deployer: `deploy/deployer.env.example` → `/etc/todolist/deployer.env`

```dotenv
APP_IMAGE=ghcr.io/<owner>/<repo>:main
APP_URL=http://127.0.0.1:3000
HEALTH_TIMEOUT_SECONDS=60
# Trùng với giá trị trong app.env
INTERNAL_DEPLOYER_TOKEN=
```

### 10.3 Hermes: `hermes/.env.example` → `~/.hermes/.env` của user `hermes`

```dotenv
# Hermes (Slack app thứ hai, bật Socket Mode)
SLACK_BOT_TOKEN=xoxb-
SLACK_APP_TOKEN=xapp-
SLACK_ALLOWED_USERS=U
SLACK_ALLOWED_CHANNELS=C

# LLM: chỉ điền MỘT key, theo nhà cung cấp bạn chọn
ANTHROPIC_API_KEY=
# OPENROUTER_API_KEY=
# OPENAI_API_KEY=

# Được chuyển vào sandbox
FEEDBACK_API_URL=
# Trùng với INTERNAL_HERMES_TOKEN trong app.env
FEEDBACK_API_TOKEN=
```

Cấu hình không bí mật nằm ở `~/.hermes/config.yaml`: `terminal.backend: docker`, `terminal.docker_forward_env` chỉ gồm `FEEDBACK_API_URL` và `FEEDBACK_API_TOKEN`, `terminal.docker_volumes` mount thư mục token GitHub ở chế độ chỉ đọc. Model chọn bằng lệnh `hermes model`.

### 10.4 Tạo token GitHub: `deploy/github-app.env.example` → `/etc/todolist/github-app.env`

```dotenv
GITHUB_APP_ID=
GITHUB_APP_INSTALLATION_ID=
GITHUB_APP_PRIVATE_KEY_PATH=/etc/todolist/github-app.pem
GITHUB_REPO=<owner>/<repo>
```

File này và private key chỉ user chạy timer đọc được, user `hermes` thì không.

### 10.5 GitHub Actions

Không cần tạo secret. Job build image dùng `GITHUB_TOKEN` có sẵn với quyền `packages: write`. Package trên GHCR phải đặt public để máy ảo kéo về mà không cần đăng nhập.

### 10.6 Lấy key ở đâu

| Key | Nơi lấy |
|---|---|
| `SLACK_FEEDBACK_BOT_TOKEN` | api.slack.com/apps → app Feedback Bot → OAuth & Permissions |
| `SLACK_BOT_TOKEN` | Như trên, trong app Hermes |
| `SLACK_APP_TOKEN` | App Hermes → Basic Information → App-Level Tokens, scope `connections:write` |
| `SLACK_FEEDBACK_CHANNEL_ID`, `SLACK_ALLOWED_CHANNELS` | Slack → chi tiết kênh `#feedback`, dùng cùng một ID |
| `SLACK_ALLOWED_USERS` | Slack → hồ sơ của bạn → Copy member ID, nhiều người cách nhau bằng dấu phẩy |
| Key LLM | Trang quản trị của nhà cung cấp bạn chọn |
| `GITHUB_APP_ID`, private key | GitHub → Settings → Developer settings → GitHub Apps |
| `GITHUB_APP_INSTALLATION_ID` | Số ở cuối URL trang cài đặt App trên repo |
| `INTERNAL_*` | Tự tạo bằng `openssl rand -hex 32` |

App và deployer kiểm tra biến bắt buộc khi khởi động, thiếu thì dừng và nêu tên biến, không in giá trị.

## 11. Thứ tự triển khai

1. App, feedback, outbox và test, chạy local với Slack giả.
2. Máy ảo, Feedback Bot, Slack thật.
3. Repo, bảo vệ nhánh, CI, GHCR, deployer.
4. Hermes, GitHub App, skill, rồi chạy thử toàn luồng.

Đã kiểm chứng ở giai đoạn 4 (2026-12-23, Hermes v1.0.8): cài được trên Ubuntu 24.04 arm64, chạy với rootless Docker, `SLACK_ALLOWED_CHANNELS` có trong mã nguồn. Sandbox gọi được API nội bộ qua IP máy ảo và đọc được token từ `/var/lib/hermes-github` (không dùng `/run` vì rootless Docker chỉ thấy bản sao của nó lúc khởi động).
