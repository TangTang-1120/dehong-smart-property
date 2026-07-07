#!/bin/bash
cd "$(dirname "$0")"
node deploy.js
echo ""
read -p "按回车键关闭..."
