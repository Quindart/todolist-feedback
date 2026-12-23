#!/bin/bash
# Dựng máy ảo (nếu chưa có), cài deployer và Hermes, deploy image từ GHCR. Chạy lại được nhiều lần.
# Merge PR chỉ cập nhật app. Khi đổi file trong deploy/, hermes/ hoặc bot/, chạy lại script này.
set -euo pipefail
cd "$(dirname "$0")/.."
VM=todolist

command -v multipass >/dev/null || { echo "Chưa có Multipass: brew install --cask multipass"; exit 1; }
for f in app.env deployer.env hermes.env github-app.env github-app.pem; do [[ -f env/$f ]] || { echo "Thiếu env/$f"; exit 1; }; done
[[ -z $(git status --porcelain -- deploy hermes bot) ]] ||
  { echo "deploy/, hermes/ hoặc bot/ có thay đổi chưa commit, script chỉ đưa commit hiện tại vào máy ảo"; exit 1; }

vm() { multipass exec "$VM" -- sudo "$@"; }

if ! multipass info "$VM" >/dev/null 2>&1; then
  multipass launch 24.04 --name "$VM" --cpus 2 --memory 4G --disk 20G --timeout 900 --cloud-init deploy/cloud-init.yaml
fi
multipass start "$VM"
multipass exec "$VM" -- cloud-init status --wait

# Gửi qua stdin để secret không nằm trong tham số lệnh hay file tạm.
for f in app.env deployer.env hermes.env github-app.env github-app.pem; do vm install -m 600 /dev/stdin "/etc/todolist/$f" < "env/$f"; done
git archive HEAD deploy hermes bot |
  vm sh -c 'cd /opt/todolist && rm -rf new && mkdir new && tar -x -C new && rm -rf current && mv new current'
vm sh -c 'cp /opt/todolist/current/deploy/*.service /opt/todolist/current/deploy/*.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable -q --now todolist-deploy.timer github-token.timer && systemctl start github-token.service'
vm systemctl start todolist-deploy.service || { vm journalctl -u todolist-deploy -n 40 --no-pager; exit 1; }
vm docker compose -f /opt/todolist/current/deploy/gateway.yml up -d
vm /opt/todolist/current/hermes/setup.sh
# Bot pull request là tuỳ chọn: chưa điền key thì bỏ qua.
if grep -qs '^SLACK_BOT_TOKEN=.' env/pr-bot.env; then
  for f in pr-bot.env pr-bot.pem; do vm install -m 600 /dev/stdin "/etc/todolist/$f" < "env/$f"; done
  vm docker compose -f /opt/todolist/current/deploy/pr-bot.yml up -d --force-recreate
fi

IP=$(multipass info "$VM" --format csv | awk -F, 'NR==1 {for (i=1; i<=NF; i++) if ($i=="Ipv4") c=i} NR==2 {print $c}')
curl -fsS "http://$IP:3000/health"
echo
echo "App chạy ở http://$IP:3000"
echo "Link công khai: $(./deploy/link.sh)"
