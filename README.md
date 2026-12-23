# Todolist có góp ý tự động thành bản sửa

Khách gửi góp ý trên web, tin hiện ở Slack, agent sửa code và mở PR, người duyệt merge, máy ảo tự deploy.

- Thiết kế: [docs/superpowers/specs](docs/superpowers/specs/2026-12-23-feedback-to-deploy-design.md)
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
