#!/bin/bash
# Bật, tắt, xem trạng thái server: ./deploy/vm.sh on|off|status
set -euo pipefail
cd "$(dirname "$0")"
VM=todolist

# "multipass exec" có lúc treo khi máy ảo vừa bật, nên cắt sau 10 giây (macOS không có lệnh timeout).
ready() (
  exec >/dev/null 2>&1 </dev/null
  perl -e 'alarm 10; exec @ARGV' multipass exec "$VM" -- curl -fsS -m 5 -o /dev/null "$1" || exit 1
)
wait_for() { # tên url
  local deadline=$((SECONDS + 90))
  until ready "$2"; do
    ((SECONDS < deadline)) || { echo "$1 chưa sẵn sàng sau 90 giây"; exit 1; }
    sleep 2
  done
}

case "${1:-}" in
  on)
    multipass start "$VM"
    wait_for "App" http://127.0.0.1:3000/health
    wait_for "Tunnel" http://127.0.0.1:2000/ready
    link=$(./link.sh)
    echo "Đã bật. Link: $link"
    ;;
  off)
    multipass stop "$VM"
    echo "Đã tắt. Bật lại: ./deploy/vm.sh on"
    ;;
  status)
    state=$(multipass info "$VM" --format csv | awk -F, 'NR==1 {for (i=1; i<=NF; i++) if ($i=="State") c=i} NR==2 {print $c}')
    echo "VM: $state"
    [[ $state == Running ]] || exit 0
    ready http://127.0.0.1:3000/health && echo "App: chạy" || echo "App: lỗi"
    ready http://127.0.0.1:2000/ready && echo "Link: $(./link.sh)" || echo "Tunnel: chưa kết nối"
    ;;
  *) echo "Cách dùng: $0 on|off|status"; exit 2 ;;
esac
