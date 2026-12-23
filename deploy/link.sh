#!/bin/bash
# In link Cloudflare hiện tại. Link đổi mỗi khi máy ảo khởi động lại.
set -euo pipefail
for _ in 1 2 3 4 5 6; do
  # "multipass exec" có lúc treo khi máy ảo vừa bật, nên cắt sau 10 giây (macOS không có lệnh timeout).
  host=$(perl -e 'alarm 10; exec @ARGV' multipass exec todolist -- curl -fsS -m 5 http://127.0.0.1:2000/quicktunnel 2>/dev/null </dev/null |
    sed -n 's/.*"hostname":"\([^"]*\)".*/\1/p') || true
  [[ -z $host ]] || { echo "https://$host"; exit 0; }
  sleep 2
done
echo "Chưa có link. Xem lỗi: multipass exec todolist -- sudo docker logs gateway-cloudflared-1" >&2
exit 1
