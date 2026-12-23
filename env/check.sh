#!/bin/bash
# Kiểm tra đã điền đủ key chưa. Chỉ in tên biến, không in giá trị.
cd "$(dirname "$0")" || exit 1
bad=0
get(){ sed -n "s/^$2=//p" "$1" | head -1; }
need(){ local v; v=$(get "$1" "$2"); if [[ -z $v ]]; then echo "THIẾU    $1  $2"; bad=1; elif [[ ! $v =~ $3 ]]; then echo "SAI DẠNG $1  $2"; bad=1; else echo "OK       $1  $2"; fi; }
need app.env SLACK_FEEDBACK_BOT_TOKEN '^xoxb-[^[:space:]]+$'
need app.env SLACK_FEEDBACK_CHANNEL_ID '^[CG][A-Z0-9]+$'
need hermes.env SLACK_BOT_TOKEN '^xoxb-[^[:space:]]+$'
need hermes.env SLACK_APP_TOKEN '^xapp-[^[:space:]]+$'
need hermes.env SLACK_ALLOWED_USERS '^[UW][A-Z0-9]+(,[UW][A-Z0-9]+)*$'
need hermes.env SLACK_ALLOWED_CHANNELS '^[CG][A-Z0-9]+(,[CG][A-Z0-9]+)*$'
need github-app.env GITHUB_REPO '^[^/[:space:]]+/[^/[:space:]]+$'
need github-app.env GITHUB_APP_ID '^[0-9]+$'
need github-app.env GITHUB_APP_INSTALLATION_ID '^[0-9]+$'
need deployer.env APP_IMAGE '^ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+:main$'
n=0; for k in ANTHROPIC_API_KEY OPENROUTER_API_KEY OPENAI_API_KEY; do [[ -n $(get hermes.env $k) ]] && n=$((n+1)); done
[[ $n == 1 ]] && echo "OK       hermes.env  key LLM" || { echo "CẦN ĐÚNG 1 key LLM trong hermes.env, đang có $n"; bad=1; }
a=$(get app.env SLACK_FEEDBACK_BOT_TOKEN); [[ -n $a && $a == "$(get hermes.env SLACK_BOT_TOKEN)" ]] && { echo "TRÙNG    Hai Slack app phải có bot token khác nhau"; bad=1; }
[[ ",$(get hermes.env SLACK_ALLOWED_CHANNELS)," == *",$(get app.env SLACK_FEEDBACK_CHANNEL_ID),"* ]] || { echo "LỆCH     SLACK_ALLOWED_CHANNELS trong hermes.env phải có ID kênh góp ý của app.env"; bad=1; }
grep -q 'PRIVATE KEY' github-app.pem 2>/dev/null && echo "OK       github-app.pem" || { echo "THIẾU    github-app.pem"; bad=1; }
# Bot pull request là tuỳ chọn, chỉ kiểm tra khi đã điền token.
if [[ -n $(get pr-bot.env SLACK_BOT_TOKEN 2>/dev/null) ]]; then
  need pr-bot.env SLACK_BOT_TOKEN '^xoxb-[^[:space:]]+$'
  need pr-bot.env SLACK_APP_TOKEN '^xapp-[^[:space:]]+$'
  need pr-bot.env SLACK_CHANNEL_ID '^[CG][A-Z0-9]+$'
  need pr-bot.env SLACK_ALLOWED_USERS '^[UW][A-Z0-9]+(,[UW][A-Z0-9]+)*$'
  need pr-bot.env GITHUB_REPO '^[^/[:space:]]+/[^/[:space:]]+$'
  need pr-bot.env GITHUB_APP_ID '^[0-9]+$'
  need pr-bot.env GITHUB_APP_INSTALLATION_ID '^[0-9]+$'
  [[ $(get pr-bot.env GITHUB_APP_ID) != "$(get github-app.env GITHUB_APP_ID)" ]] || { echo "TRÙNG    Bot phải dùng GitHub App khác với Hermes"; bad=1; }
  grep -q 'PRIVATE KEY' pr-bot.pem 2>/dev/null && echo "OK       pr-bot.pem" || { echo "THIẾU    pr-bot.pem"; bad=1; }
else echo "BỎ QUA   pr-bot.env (chưa dùng bot pull request)"; fi
[[ $bad == 0 ]] && echo "Đủ key." || echo "Chưa đủ."
exit $bad
