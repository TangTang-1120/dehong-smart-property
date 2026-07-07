#!/usr/bin/env node
/**
 * 德宏智慧物业平台 - GitHub 部署脚本
 * 用法: node deploy.js
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.dirname(__filename);
const REPO_NAME = 'dehong-smart-property';
const GIT_DIR = path.join(process.env.HOME, '.dehong-smart-property.git');

function getCreds() {
  const out = execSync('printf "protocol=https\\nhost=github.com\\n\\n" | git credential-osxkeychain get', { encoding: 'utf8' });
  const user = out.match(/^username=(.+)$/m)?.[1];
  const token = out.match(/^password=(.+)$/m)?.[1];
  if (!user || !token) throw new Error('未找到 GitHub 凭据，请先登录 GitHub');
  return { user, token };
}

function gitEnv() {
  return { ...process.env, GIT_DIR, GIT_WORK_TREE: PROJECT_DIR };
}

function git(cmd) {
  execSync(cmd, { env: gitEnv(), stdio: 'inherit' });
}

function api(method, url, token, body) {
  const args = [
    '-s', '-w', '\\n__HTTP__%{http_code}',
    '-H', `Authorization: Bearer ${token}`,
    '-H', 'Accept: application/vnd.github+json',
    '-X', method,
  ];
  if (body) {
    args.push('-H', 'Content-Type: application/json', '-d', JSON.stringify(body));
  }
  args.push(url);

  const out = execSync(`curl ${args.map(a => `'${a.replace(/'/g, "'\\''")}'`).join(' ')}`, { encoding: 'utf8' });
  const idx = out.lastIndexOf('__HTTP__');
  const status = parseInt(out.slice(idx + 8).trim(), 10);
  const text = out.slice(0, idx).trim();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch {}
  return { status, data };
}

function main() {
  const { user, token } = getCreds();
  console.log('>>> GitHub 用户:', user);

  if (!fs.existsSync(GIT_DIR)) execSync(`git init "${GIT_DIR}"`);

  git('git add -A');
  try { git('git diff --cached --quiet'); } catch {
    git('git -c user.name=tangtang -c user.email=tangtang@users.noreply.github.com commit -m "Initial commit: 德宏州智慧物业管理平台静态页面"');
  }

  const repoUrl = `https://api.github.com/repos/${user}/${REPO_NAME}`;
  const check = api('GET', repoUrl, token);

  if (check.status === 404) {
    console.log('>>> 创建仓库...');
    const created = api('POST', 'https://api.github.com/user/repos', token, {
      name: REPO_NAME,
      description: '德宏州智慧物业管理平台静态页面',
      private: false,
    });
    if (created.status !== 201) {
      throw new Error(`创建仓库失败 (${created.status}): ${created.data.message || JSON.stringify(created.data)}`);
    }
    console.log('>>> 仓库创建成功');
  } else if (check.status === 200) {
    console.log('>>> 仓库已存在');
  } else {
    throw new Error(`检查仓库失败 (${check.status}): ${check.data.message || JSON.stringify(check.data)}`);
  }

  console.log('>>> 推送到 GitHub...');
  execSync(`git push https://x-access-token:${token}@github.com/${user}/${REPO_NAME}.git HEAD:main --force`, { env: gitEnv(), stdio: 'inherit' });

  console.log('>>> 启用 GitHub Pages...');
  const pages = api('POST', `${repoUrl}/pages`, token, { source: { branch: 'main', path: '/' } });
  if (pages.status !== 201 && pages.status !== 409) {
    api('PUT', `${repoUrl}/pages`, token, { source: { branch: 'main', path: '/' } });
  }

  console.log('\n==========================================');
  console.log('部署完成！');
  console.log(`仓库地址: https://github.com/${user}/${REPO_NAME}`);
  console.log(`预览地址: https://${user.toLowerCase()}.github.io/${REPO_NAME}/`);
  console.log('（Pages 可能需要 1-2 分钟生效）');
  console.log('==========================================');
}

try {
  main();
} catch (err) {
  console.error('\n部署失败:', err.message);
  process.exit(1);
}
