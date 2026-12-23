#!/bin/bash
# Chạy bằng root trong máy ảo, do deploy/vm-up.sh gọi. Chạy lại được nhiều lần.
set -euo pipefail
SRC=/opt/todolist/current/hermes
HERMES_COMMIT=a6a705983d77be85fa50121eb5f7768f4f6c321d # v1.0.8
INSTALLER_SHA256=4ce214a9ab9b862c1c950f2fa7fc5cb7d8da4e62fae82e3f775e82ce8ed0265c
ROOTLESS_SHA256=8eb00d61b5e78ffc0dcd628f056389b5859cc61d6fe3ce17b4a3a4b08143c8a5

DEBIAN_FRONTEND=noninteractive apt-get install -y -qq uidmap dbus-user-session slirp4netns rootlesskit git libatomic1 >/dev/null
id hermes >/dev/null 2>&1 || useradd -m -s /bin/bash hermes
chmod 700 /home/hermes
loginctl enable-linger hermes
uid=$(id -u hermes)
as_hermes() {
  runuser -u hermes -- env -C /home/hermes HOME=/home/hermes XDG_RUNTIME_DIR="/run/user/$uid" \
    DOCKER_HOST="unix:///run/user/$uid/docker.sock" PATH=/home/hermes/.local/bin:/usr/local/bin:/usr/bin:/bin "$@"
}
fetch() { # url sha256 đích
  local tmp; tmp=$(mktemp)
  curl -fsSL --retry 3 "$1" -o "$tmp"
  echo "$2  $tmp" | sha256sum -c --quiet
  install -m 755 "$tmp" "$3"; rm "$tmp"
}

[[ -x /usr/local/bin/dockerd-rootless.sh ]] ||
  fetch https://raw.githubusercontent.com/moby/moby/docker-v29.1.3/contrib/dockerd-rootless.sh "$ROOTLESS_SHA256" /usr/local/bin/dockerd-rootless.sh

units=/home/hermes/.config/systemd/user
as_hermes mkdir -p "$units"
install -m 644 "$SRC/docker.service" "$SRC/hermes-gateway.service" "$units/"
as_hermes systemctl --user daemon-reload
as_hermes systemctl --user enable -q --now docker
for _ in $(seq 20); do as_hermes docker info >/dev/null 2>&1 && break; sleep 1; done
tar -c -C "$SRC" sandbox.Dockerfile fb gh-wrapper | as_hermes docker build -q -t hermes-sandbox:local -f sandbox.Dockerfile - 2>/dev/null

if [[ ! -x /home/hermes/.local/bin/hermes ]]; then
  # Bộ cài thay đổi thì dừng lại để người xem, không chạy bản lạ.
  fetch https://hermesagent.com/install.sh "$INSTALLER_SHA256" /opt/todolist/hermes-install.sh
  as_hermes bash /opt/todolist/hermes-install.sh --non-interactive --skip-browser --skip-computer-use --commit "$HERMES_COMMIT"
fi

# App nghe trên IP của máy ảo; sandbox không vào được localhost của máy chủ.
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.*src \([0-9.]*\).*/\1/p')
channel_skills=$(sed -n 's/^SLACK_ALLOWED_CHANNELS=//p' /etc/todolist/hermes.env | sed -E 's/([^,]+)/{id: "\1", skill: fix-feedback}/g')
repo=$(sed -n 's/^GITHUB_REPO=//p' /etc/todolist/github-app.env)
as_hermes mkdir -p /home/hermes/.hermes
{ grep -vE '^(FEEDBACK_API_URL|SLACK_DISABLE_DMS)=|^[A-Z_]+=$' /etc/todolist/hermes.env
  echo "FEEDBACK_API_URL=http://$ip:3000"
  echo "SLACK_DISABLE_DMS=true"
} | install -m 600 -o hermes -g hermes /dev/stdin /home/hermes/.hermes/.env
sed -e "s|@CHANNEL_SKILLS@|$channel_skills|" -e "s|@REPO@|$repo|" "$SRC/config.yaml" |
  install -m 600 -o hermes -g hermes /dev/stdin /home/hermes/.hermes/config.yaml

as_hermes systemctl --user enable -q hermes-gateway
as_hermes systemctl --user restart hermes-gateway
