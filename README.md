# Todolist có góp ý tự động thành bản sửa

Khách gửi góp ý trên web, tin hiện ở Slack, agent sửa code và mở PR, người duyệt merge, máy ảo tự deploy.

- Thiết kế: [docs/superpowers/specs](docs/superpowers/specs/2026-12-23-feedback-to-deploy-design.md)
- Luồng Slack: [docs/slack-workflow.md](docs/slack-workflow.md)
- GitHub và máy ảo: [docs/github-vm-workflow.md](docs/github-vm-workflow.md)
- Bot pull request trong Slack: [docs/pr-bot.md](docs/pr-bot.md)
- Lấy key: [docs/step-setup-key.md](docs/step-setup-key.md)

## Chạy trên máy dev

Cần Node.js 24. Chạy `npm install`, rồi mỗi lệnh ở một terminal, sau đó mở http://127.0.0.1:5173:

```bash
npm run fake-slack   # Slack giả
npm run dev          # API, cổng 3000
npm run dev:web      # giao diện React, tự tải lại khi sửa code
```

Kiểm tra: `npm run lint && npm test`

## API

[api.spec.yaml](api.spec.yaml) là nguồn chuẩn của API. Muốn đổi API thì sửa file này trước, rồi chạy `npm run api:gen`
để sinh lại `src/api.gen.ts` (không sửa tay). Server và giao diện trong `web/` dùng chung type này,
nên chỗ nào chưa khớp thì `npm run lint` báo lỗi.

## Máy ảo

`./deploy/vm-up.sh` dựng máy ảo và cài deployer. Sau đó máy ảo tự kéo image mới mỗi phút.
Khi đổi file trong `deploy/`, chạy lại script này.

## Bật tắt server

```bash
./deploy/vm.sh on      # bật và in link mới
./deploy/vm.sh off     # tắt trước khi tắt máy
./deploy/vm.sh status
```

## Link công khai

`./deploy/link.sh` in link Cloudflare hiện tại. Link đổi mỗi khi máy ảo khởi động lại.
App chưa có đăng nhập: ai có link đều xem, sửa, xoá được việc và gửi được góp ý.
