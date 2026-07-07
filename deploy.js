#!/usr/bin/env node
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { URL } = require('url');

const PROJECT_DIR = path.dirname(__filename);
const REPO_NAME = 'dehong-smart-property';
const GIT_DIR = path.join(process.env.HOME, '.dehong-smart-property.git');
const TIMEOUT_MS = 15000;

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

function gitEnv(useProxy = false) {
  const base = { GIT_DIR, GIT_WORK_TREE: PROJECT_DIR, GIT_TERMINAL_PROMPT: '0' };
  return useProxy ? { ...process.env, ...base } : cleanEnv(base);
}

function git(cmd) {
  execFileSync('git', cmd.split(' ').filter(Boolean), { env: gitEnv(false), stdio: 'inherit' });
}

function redact(msg, token) {
  return String(msg).split(token).join('***');
}

function testNetwork() {
  try {
    execSync('curl -sI --connect-timeout 10 https://github.com', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    });
    return true;
  } catch {
    return false;
  }
}

function gitPush(user, token, useProxy) {
  const args = [
  ];
  if (!useProxy) {
    args.push('-c', 'http.proxy=', '-c', 'https.proxy=');
  }
  args.push(
    '-c', 'http.lowSpeedLimit=1000',
    '-c', 'http.lowSpeedTime=300',
    'push', '--progress',
    `https://x-access-token:${token}@github.com/${user}/${REPO_NAME}.git`,
    'HEAD:main', '--force',
  );

  execFileSync('git', args, { env: gitEnv(useProxy), stdio: 'inherit', timeout: 600000 });
}

function api(method, url, token, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method,
      timeout: TIMEOUT_MS,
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
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  const { user, token } = getCreds();
  console.log('>>> GitHub 用户:', user);

  console.log('>>> 检测网络...');
  if (!testNetwork()) {
    console.log('>>> 警告: 无法连接 github.com，请确认已开启 VPN 或代理');
  } else {
    console.log('>>> 网络正常');
  }

  if (!fs.existsSync(GIT_DIR)) {
    console.log('>>> 初始化 Git...');
    execFileSync('git', ['init', GIT_DIR], { env: gitEnv(false) });
  }

  console.log('>>> 提交本地更改...');
  execFileSync('git', ['add', '-A'], { env: gitEnv(false), stdio: 'inherit' });
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { env: gitEnv(false), stdio: 'inherit' });
    console.log('>>> 无新更改');
  } catch {
    const msg = `更新: 德宏州智慧物业管理平台 ${new Date().toISOString().slice(0, 10)}`;
    execFileSync('git', [
      '-c', 'user.name=tangtang',
      '-c', 'user.email=tangtang@users.noreply.github.com',
      'commit', '-m', msg,
    ], { env: gitEnv(false), stdio: 'inherit' });
  }

  console.log('>>> 推送到 GitHub（约 71MB，首次上传可能需要 2-5 分钟）...');

  const modes = [
    { label: '系统网络', useProxy: true },
    { label: '直连（无代理）', useProxy: false },
  ];

  let pushed = false;
  let lastErr;
  for (const mode of modes) {
    try {
      console.log(`>>> 尝试${mode.label}...`);
      gitPush(user, token, mode.useProxy);
      pushed = true;
      break;
    } catch (err) {
      lastErr = err;
      console.log(`>>> ${mode.label}失败${mode === modes[0] ? '，换另一种方式重试' : ''}`);
    }
  }

  if (!pushed) {
    throw new Error(redact(lastErr.message, token));
  }
  console.log('>>> 推送成功');

  console.log('>>> 启用 GitHub Pages...');
  const repoUrl = `https://api.github.com/repos/${user}/${REPO_NAME}`;
  try {
    const pages = await api('POST', `${repoUrl}/pages`, token, {
      source: { branch: 'main', path: '/' },
    });
    if (pages.status === 201 || pages.status === 409) {
      console.log('>>> Pages 已启用');
    } else {
      await api('PUT', `${repoUrl}/pages`, token, {
        source: { branch: 'main', path: '/' },
      });
      console.log('>>> Pages 已更新');
    }
  } catch {
    console.log('>>> Pages 自动配置跳过（可稍后在 GitHub 仓库 Settings → Pages 手动开启）');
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
  console.error('\n排查建议:');
  console.error('  1. 确认 VPN/代理已开启，能打开 https://github.com');
  console.error('  2. 终端测试: curl -I https://github.com');
  console.error('  3. 网络正常后重新运行: node deploy.js');
  process.exit(1);
});
