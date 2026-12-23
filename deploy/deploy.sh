#!/bin/bash
# Kéo image mới, chạy thử, quay lại bản cũ nếu hỏng. systemd timer gọi mỗi phút.
# Cần APP_IMAGE, APP_URL, HEALTH_TIMEOUT_SECONDS, INTERNAL_DEPLOYER_TOKEN trong môi trường.
set -euo pipefail
: "${APP_IMAGE:?}" "${APP_URL:?}" "${HEALTH_TIMEOUT_SECONDS:?}" "${INTERNAL_DEPLOYER_TOKEN:?}"
STATE_DIR=${STATE_DIR:-/var/lib/todolist}
COMPOSE_FILE=${COMPOSE_FILE:-/opt/todolist/current/deploy/compose.yml}
mkdir -p "$STATE_DIR"

state() { cat "$STATE_DIR/$1" 2>/dev/null || true; }

run_image() {
  # "set -e" không có tác dụng trong hàm được gọi từ "if", nên phải tự trả lỗi.
  docker tag "$1" todolist:live || return 1
  docker compose -f "$COMPOSE_FILE" up -d || return 1
  local deadline=$((SECONDS + HEALTH_TIMEOUT_SECONDS))
  until curl -fsS -m 5 -o /dev/null "$APP_URL/health" 2>/dev/null; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
}

# Token đi qua stdin để không hiện trong danh sách tiến trình.
report() {
  printf 'Authorization: Bearer %s' "$INTERNAL_DEPLOYER_TOKEN" |
    curl -fsS -m 10 --retry 3 -o /dev/null -H @- -H 'content-type: application/json' -d "$1" "$APP_URL/internal/releases"
}

docker pull -q "$APP_IMAGE" >/dev/null
new=$(docker image inspect --format '{{.Id}}' "$APP_IMAGE")
good=$(state good)
[[ $new != "$good" && $new != "$(state bad)" ]] || exit 0

version=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$APP_IMAGE")
[[ $version =~ ^[0-9a-f]{7,40}$ ]] || version=unknown
echo "Deploy $version"

if run_image "$new"; then
  # Ghi "good" sau khi báo xong: nếu bị ngắt giữa chừng, lần sau làm lại từ đầu và không báo trùng.
  report '{"status":"success"}'
  echo "$new" > "$STATE_DIR/good"
  docker tag "$new" todolist:good
  docker image prune -f >/dev/null
  echo "Deploy $version thành công"
  exit 0
fi

echo "$new" > "$STATE_DIR/bad"
if [[ -z $good ]]; then
  echo "Deploy $version thất bại, chưa có bản cũ để quay lại"
  exit 1
fi
echo "Deploy $version thất bại, quay lại bản trước"
run_image "$good" || { echo "Bản trước cũng không khoẻ"; exit 1; }
report "{\"status\":\"failed\",\"version\":\"$version\"}"
exit 1
