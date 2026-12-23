#!/bin/bash
# Dựng máy ảo (nếu chưa có) rồi build và chạy app từ commit hiện tại. Chạy lại được nhiều lần.
set -euo pipefail
cd "$(dirname "$0")/.."
VM=todolist

command -v multipass >/dev/null || { echo "Chưa có Multipass: brew install --cask multipass"; exit 1; }
[[ -f env/app.env ]] || { echo "Thiếu env/app.env"; exit 1; }
[[ -z $(git status --porcelain -- Dockerfile .dockerignore package.json package-lock.json src public deploy) ]] ||
  { echo "Có thay đổi chưa commit, script chỉ đưa commit hiện tại vào máy ảo"; exit 1; }

if ! multipass info "$VM" >/dev/null 2>&1; then
  multipass launch 24.04 --name "$VM" --cpus 2 --memory 4G --disk 20G --timeout 900 --cloud-init deploy/cloud-init.yaml
fi
multipass start "$VM"
multipass exec "$VM" -- cloud-init status --wait

# Gửi qua stdin để secret không nằm trong tham số lệnh hay file tạm.
multipass exec "$VM" -- sudo install -m 600 /dev/stdin /etc/todolist/app.env < env/app.env
git archive HEAD Dockerfile .dockerignore package.json package-lock.json src public deploy |
  multipass exec "$VM" -- sudo sh -c 'rm -rf /opt/todolist/src.new && mkdir /opt/todolist/src.new && tar -x -C /opt/todolist/src.new && rm -rf /opt/todolist/current && mv /opt/todolist/src.new /opt/todolist/current'
multipass exec "$VM" -- sudo docker build -t todolist:local /opt/todolist/current
multipass exec "$VM" -- sudo docker compose -f /opt/todolist/current/deploy/compose.yml up -d

for _ in $(seq 30); do
  if multipass exec "$VM" -- curl -fsS http://127.0.0.1:3000/health; then
    echo
    echo "App chạy ở http://$(multipass info "$VM" --format csv | awk -F, 'NR==1 {for (i=1; i<=NF; i++) if ($i=="Ipv4") c=i} NR==2 {print $c}'):3000"
    exit 0
  fi
  sleep 2
done
echo "App không khoẻ sau 60 giây. Log:"
multipass exec "$VM" -- sudo docker compose -f /opt/todolist/current/deploy/compose.yml logs --tail 50
exit 1
