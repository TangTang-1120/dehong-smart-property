#!/bin/bash
set -euo pipefail

PROJECT_DIR="/Users/tangtang/Desktop/德宏智慧物业平台"
REPO_NAME="dehong-smart-property"
GH_BIN="$HOME/.local/bin/gh"
GH_VERSION="2.74.2"
GH_URL="https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_macOS_arm64.zip"

mkdir -p "$HOME/.local/bin"

if [ ! -x "$GH_BIN" ]; then
  echo ">>> 下载 GitHub CLI..."
  TMP_ZIP=$(mktemp /tmp/gh.XXXXXX.zip)
  curl -fsSL "$GH_URL" -o "$TMP_ZIP"
  TMP_DIR=$(mktemp -d /tmp/gh.XXXXXX)
  unzip -q "$TMP_ZIP" -d "$TMP_DIR"
  cp "$TMP_DIR/gh_${GH_VERSION}_macOS_arm64/bin/gh" "$GH_BIN"
  chmod +x "$GH_BIN"
  rm -rf "$TMP_ZIP" "$TMP_DIR"
fi

export PATH="$HOME/.local/bin:$PATH"
echo ">>> GitHub CLI: $($GH_BIN --version)"

cd "$PROJECT_DIR"

if [ ! -d .git ]; then
  echo ">>> 初始化 Git 仓库..."
  git init -b main
fi

git add -A
if git diff --cached --quiet; then
  echo ">>> 没有新的变更需要提交"
else
  git commit -m "$(cat <<'EOF'
Initial commit: 德宏州智慧物业管理平台静态页面

包含物业公示查阅页面及相关静态资源。
EOF
)"
fi

echo ">>> 检查 GitHub 登录状态..."
if ! $GH_BIN auth status >/dev/null 2>&1; then
  echo ">>> 需要登录 GitHub，请在浏览器中完成授权..."
  $GH_BIN auth login -h github.com -p https -w
fi

GITHUB_USER=$($GH_BIN api user -q .login)
echo ">>> 当前 GitHub 用户: $GITHUB_USER"

if $GH_BIN repo view "$GITHUB_USER/$REPO_NAME" >/dev/null 2>&1; then
  echo ">>> 仓库已存在，直接推送..."
  git remote remove origin 2>/dev/null || true
  git remote add origin "https://github.com/$GITHUB_USER/$REPO_NAME.git"
else
  echo ">>> 创建 GitHub 仓库..."
  $GH_BIN repo create "$REPO_NAME" --public --source=. --remote=origin --push --description "德宏州智慧物业管理平台静态页面"
fi

git push -u origin main

echo ">>> 启用 GitHub Pages..."
$GH_BIN api "repos/$GITHUB_USER/$REPO_NAME/pages" -X POST \
  -f build_type=legacy \
  -f source[branch]=main \
  -f source[path]=/ 2>/dev/null || \
$GH_BIN api "repos/$GITHUB_USER/$REPO_NAME/pages" -X PUT \
  -f build_type=legacy \
  -f source[branch]=main \
  -f source[path]=/

echo ""
echo "=========================================="
echo "部署完成！"
echo "仓库地址: https://github.com/$GITHUB_USER/$REPO_NAME"
echo "预览地址: https://$GITHUB_USER.github.io/$REPO_NAME/"
echo "=========================================="
