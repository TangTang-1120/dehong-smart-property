#!/bin/bash
# 德宏智慧物业平台 - 一键部署到 GitHub Pages
# 用法: bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
node deploy.js
