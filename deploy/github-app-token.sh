#!/bin/bash
# In ra token GitHub App ngắn hạn (1 giờ), chỉ dùng được cho GITHUB_REPO.
# Cần GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, GITHUB_APP_PRIVATE_KEY_PATH, GITHUB_REPO.
set -euo pipefail
: "${GITHUB_APP_ID:?}" "${GITHUB_APP_INSTALLATION_ID:?}" "${GITHUB_APP_PRIVATE_KEY_PATH:?}" "${GITHUB_REPO:?}"

b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

now=$(date +%s)
unsigned="$(printf '{"alg":"RS256","typ":"JWT"}' | b64).$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' $((now - 60)) $((now + 540)) "$GITHUB_APP_ID" | b64)"
signature=$(printf '%s' "$unsigned" | openssl dgst -sha256 -sign "$GITHUB_APP_PRIVATE_KEY_PATH" | b64)

response=$(printf 'Authorization: Bearer %s' "$unsigned.$signature" |
  curl -fsS -m 20 -X POST -H @- -H 'Accept: application/vnd.github+json' \
    -d "{\"repositories\":[\"${GITHUB_REPO#*/}\"]}" \
    "https://api.github.com/app/installations/$GITHUB_APP_INSTALLATION_ID/access_tokens")
token=$(sed -n 's/.*"token": *"\([^"]*\)".*/\1/p' <<<"$response" | head -1)
[[ -n $token ]] || { echo "GitHub không trả token" >&2; exit 1; }
printf '%s\n' "$token"
