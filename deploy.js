#!/usr/bin/env node
const { execSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { URL } = require('url');

const PROJECT_DIR = path.dirname(__filename);
const REPO_NAME = 'dehong-smart-property';
const GIT_DIR = path.join(process.env.HOME, '.dehong-smart-property.git');

const PROXY_KEYS = [
  'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy',
  'ALL_PROXY', 'all_proxy', 'GIT_HTTP_PROXY', 'GIT_HTTPS_PROXY',
  'SOCKS_PROXY', 'SOCKS5_PROXY', 'socks_proxy', 'socks5_proxy',
];

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of PROXY_KEYS) delete env[key];
  return env;
}

function getCreds() {
  const out = execSync('printf "protocol=https\\nhost=github.com\\n\\n" | git credential-osxkeychain get', {
    encoding: 'utf8',
    env: cleanEnv(),
  });
  const user = out.match(/^username=(.+)$/m)?.[1];
  const token = out.match(/^password=(.+)$/m)?.[1];
  if (!user || !token) throw new Error('未找到 GitHub 凭据，请先登录 GitHub');
  return { user, token };
}

function gitEnv() {
  return cleanEnv({ GIT_DIR, GIT_WORK_TREE: PROJECT_DIR });
}

function git(cmd) {
  execSync(cmd, { env: gitEnv(), stdio: 'inherit' });
}

function api(method, url, token, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'dehong-smart-property-deploy',
        ...(data ? {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        } : {}),
      },
    }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = text ? JSON.parse(text) : {}; } catch {}
        resolve({ status: res.statusCode, data: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function apiWithRetry(method, url, token, body, retries = 5) {
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      last = await api(method, url, token, body);
      if (last.status && last.status !== 0) return last;
    } catch (e) {
      last = { status: 0, data: { message: e.message } };
    }
    if (i < retries - 1) await sleep(2000);
  }
  return last;
}

async function main() {
  const { user, token } = getCreds();
  console.log('>>> GitHub 用户:', user);

  if (!fs.existsSync(GIT_DIR)) {
    execSync(`git init "${GIT_DIR}"`, { env: gitEnv() });
  }

  git('git add -A');
  try {
    git('git diff --cached --quiet');
  } catch {
    const msg = `更新: 德宏州智慧物业管理平台 ${new Date().toISOString().slice(0, 10)}`;
    git(`git -c user.name=tangtang -c user.email=tangtang@users.noreply.github.com commit -m "${msg}"`);
  }

  const repoUrl = `https://api.github.com/repos/${user}/${REPO_NAME}`;
  const check = await apiWithRetry('GET', repoUrl, token);

  if (check.status === 404) {
    console.log('>>> 创建仓库...');
    const created = await apiWithRetry('POST', 'https://api.github.com/user/repos', token, {
      name: REPO_NAME,
      description: '德宏州智慧物业管理平台静态页面',
      private: false,
    });
    if (created.status !== 201) {
      throw new Error(`创建仓库失败 (${created.status}): ${created.data.message || '请检查 Token 权限是否包含 repo'}`);
    }
    console.log('>>> 仓库创建成功');
  } else if (check.status === 200) {
    console.log('>>> 仓库已存在');
  } else {
    throw new Error(`检查仓库失败 (${check.status}): ${check.data.message || '网络异常，请稍后重试'}`);
  }

  console.log('>>> 推送到 GitHub...');
  execSync(
    `git -c http.proxy= -c https.proxy= push https://x-access-token:${token}@github.com/${user}/${REPO_NAME}.git HEAD:main --force`,
    { env: gitEnv(), stdio: 'inherit' },
  );

  console.log('>>> 启用 GitHub Pages...');
  const pages = await apiWithRetry('POST', `${repoUrl}/pages`, token, {
    source: { branch: 'main', path: '/' },
  });
  if (pages.status !== 201 && pages.status !== 409) {
    await apiWithRetry('PUT', `${repoUrl}/pages`, token, {
      source: { branch: 'main', path: '/' },
    });
  }

  const pagesUrl = `https://${user.toLowerCase()}.github.io/${REPO_NAME}/`;
  console.log('\n==========================================');
  console.log('部署完成！');
  console.log(`仓库地址: https://github.com/${user}/${REPO_NAME}`);
  console.log(`预览地址: ${pagesUrl}`);
  console.log('（Pages 可能需要 1-2 分钟生效）');
  console.log('==========================================');
}

main().catch((err) => {
  console.error('\n部署失败:', err.message);
  process.exit(1);
});
