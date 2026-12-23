#!/bin/bash
# Dựng máy ảo (nếu chưa có), cài deployer rồi deploy image từ GHCR. Chạy lại được nhiều lần.
# Merge PR chỉ cập nhật app. Khi đổi file trong deploy/, chạy lại script này.
set -euo pipefail
cd "$(dirname "$0")/.."
VM=todolist

command -v multipass >/dev/null || { echo "Chưa có Multipass: brew install --cask multipass"; exit 1; }
for f in app deployer; do [[ -f env/$f.env ]] || { echo "Thiếu env/$f.env"; exit 1; }; done
[[ -z $(git status --porcelain -- deploy) ]] ||
  { echo "deploy/ có thay đổi chưa commit, script chỉ đưa commit hiện tại vào máy ảo"; exit 1; }

vm() { multipass exec "$VM" -- sudo "$@"; }

if ! multipass info "$VM" >/dev/null 2>&1; then
  multipass launch 24.04 --name "$VM" --cpus 2 --memory 4G --disk 20G --timeout 900 --cloud-init deploy/cloud-init.yaml
fi
multipass start "$VM"
multipass exec "$VM" -- cloud-init status --wait

# Gửi qua stdin để secret không nằm trong tham số lệnh hay file tạm.
for f in app deployer; do vm install -m 600 /dev/stdin "/etc/todolist/$f.env" < "env/$f.env"; done
git archive HEAD deploy |
  vm sh -c 'cd /opt/todolist && rm -rf new && mkdir new && tar -x -C new && rm -rf current && mv new current'
vm sh -c 'cp /opt/todolist/current/deploy/todolist-deploy.* /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now todolist-deploy.timer'
vm systemctl start todolist-deploy.service || { vm journalctl -u todolist-deploy -n 40 --no-pager; exit 1; }

IP=$(multipass info "$VM" --format csv | awk -F, 'NR==1 {for (i=1; i<=NF; i++) if ($i=="Ipv4") c=i} NR==2 {print $c}')
curl -fsS "http://$IP:3000/health"
echo
echo "App chạy ở http://$IP:3000"
