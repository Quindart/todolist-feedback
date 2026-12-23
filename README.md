# Todolist có góp ý tự động thành bản sửa

Khách gửi góp ý trên web, tin hiện ở Slack, agent sửa code và mở PR, người duyệt merge, máy ảo tự deploy.

- Thiết kế: [docs/superpowers/specs](docs/superpowers/specs/2026-12-23-feedback-to-deploy-design.md)
- Lấy key: [docs/step-setup-key.md](docs/step-setup-key.md)

## Chạy trên máy dev

Cần Node.js 24. Chạy hai lệnh ở hai terminal, rồi mở http://127.0.0.1:3000:

```bash
npm install
npm run fake-slack
npm run dev
```

Kiểm tra: `npm run lint && npm test`

## Máy ảo

`./deploy/vm-up.sh` dựng máy ảo và cài deployer. Sau đó máy ảo tự kéo image mới mỗi phút.
Khi đổi file trong `deploy/`, chạy lại script này.
