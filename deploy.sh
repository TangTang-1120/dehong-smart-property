#!/bin/bash
set -euo pipefail

PROJECT_DIR="/Users/tangtang/Desktop/德宏智慧物业平台"
REPO_NAME="dehong-smart-property"
GIT_DIR="$HOME/.dehong-smart-property.git"

CREDS=$(printf "protocol=https\nhost=github.com\n\n" | git credential-osxkeychain get)
USER=$(echo "$CREDS" | awk -F= '/^username=/{print $2}')
TOKEN=$(echo "$CREDS" | awk -F= '/^password=/{print $2}')

if [ -z "$USER" ] || [ -z "$TOKEN" ]; then
  echo "错误：未找到 GitHub 凭据，请先登录 GitHub Desktop 或运行 gh auth login"
  exit 1
fi

echo ">>> GitHub 用户: $USER"

if [ ! -d "$GIT_DIR" ]; then
  git init "$GIT_DIR"
fi

export GIT_DIR="$GIT_DIR"
export GIT_WORK_TREE="$PROJECT_DIR"
cd "$PROJECT_DIR"

git add -A
if ! git diff --cached --quiet; then
  git -c user.name="tangtang" -c user.email="tangtang@users.noreply.github.com" \
    commit -m "Initial commit: 德宏州智慧物业管理平台静态页面"
fi

echo ">>> 检查/创建仓库..."
VIEW_CODE=$(curl -fsSL -o /tmp/view_repo.json -w "%{http_code}" \
  -H "Authorization: token $TOKEN" \
  "https://api.github.com/repos/${USER}/${REPO_NAME}" || echo "000")

if [ "$VIEW_CODE" = "404" ]; then
  curl -fsSL -H "Authorization: token $TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -X POST "https://api.github.com/user/repos" \
    -d "{\"name\":\"$REPO_NAME\",\"description\":\"德宏州智慧物业管理平台静态页面\",\"private\":false}" \
    | python3 -c "import sys,json; d=json.load(sys.stdin); print('已创建:', d.get('html_url', d.get('message')))"
elif [ "$VIEW_CODE" = "200" ]; then
  echo ">>> 仓库已存在"
else
  echo ">>> 警告：无法确认仓库状态 (HTTP $VIEW_CODE)，继续尝试推送..."
fi

echo ">>> 推送到 GitHub..."
git push "https://x-access-token:${TOKEN}@github.com/${USER}/${REPO_NAME}.git" HEAD:main --force

echo ">>> 启用 GitHub Pages..."
PAGES_CODE=$(curl -fsSL -o /tmp/pages.json -w "%{http_code}" \
  -H "Authorization: token $TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -X POST "https://api.github.com/repos/${USER}/${REPO_NAME}/pages" \
  -d '{"source":{"branch":"main","path":"/"}}' || echo "000")

if [ "$PAGES_CODE" != "201" ] && [ "$PAGES_CODE" != "409" ]; then
  curl -fsSL -H "Authorization: token $TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -X PUT "https://api.github.com/repos/${USER}/${REPO_NAME}/pages" \
    -d '{"source":{"branch":"main","path":"/"}}' >/tmp/pages.json || true
fi

echo ""
echo "=========================================="
echo "部署完成！"
echo "仓库地址: https://github.com/${USER}/${REPO_NAME}"
echo "预览地址: https://${USER}.github.io/${REPO_NAME}/"
echo "（Pages 可能需要 1-2 分钟生效）"
echo "=========================================="
