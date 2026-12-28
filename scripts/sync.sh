#!/usr/bin/env bash
# 一键同步：先跑测试，再把仓库里的改动提交并推送到 GitHub。
# 用法：scripts/sync.sh ["自定义提交信息"]
set -euo pipefail
cd "$(dirname "$0")/.."

if command -v node >/dev/null 2>&1; then
  node --test test/core.test.mjs
elif [ -x "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node" ]; then
  "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node" --test test/core.test.mjs
else
  echo "未找到 Node 24，跳过测试（请先安装 Node 24 或从 DSH 应用内运行）。" >&2
fi

git add -A
if git diff --cached --quiet; then
  echo "没有需要发布的更改。"
  exit 0
fi

msg="${1:-chore: sync plugin updates $(date '+%Y-%m-%d %H:%M')}"
git commit -m "$msg"
git push origin HEAD:main
echo "已推送到 GitHub。"
