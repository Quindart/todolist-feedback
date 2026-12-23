# Nơi agent chạy lệnh. Không có key nào trong image.
FROM node:24-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends bash ca-certificates curl git jq procps python3 ripgrep \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli.gpg \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && rm -rf /var/lib/apt/lists/*
COPY gh-wrapper /usr/local/bin/gh
COPY fb /usr/local/bin/fb
RUN chmod 755 /usr/local/bin/gh /usr/local/bin/fb && mkdir -p /workspace \
 && git config --system credential.https://github.com.helper '!f() { echo username=x-access-token; echo "password=$(cat /run/github/token)"; }; f'
RUN git config --system user.name "hermes-quindart[bot]" \
 && git config --system user.email "372611036+hermes-quindart[bot]@users.noreply.github.com"
