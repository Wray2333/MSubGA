/*
 * 抓帧。
 *
 * 关键点：按时间戳逐帧渲染，不是录屏。
 * 页面里 renderFrame(t) 是纯函数，所以渲染快慢完全不影响画面——
 * 慢只是出片久一点，绝不会掉帧、不会抖。
 */
import { launch } from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const sampleMode = process.argv[2] === '--sample';
const FPS = Number(process.env.FPS || 60);

const outDir = join(HERE, sampleMode ? 'samples' : 'frames');
if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

/*
 * 临时静态服务。
 * file:// 下 Chrome 按 CORS 拦掉 <script type=module> 的 import，必须走 http。
 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
};
const server = createServer(async (req, res) => {
  try {
    const raw = decodeURIComponent(req.url.split('?')[0]);
    const rel = raw.replace(/^[/]+/, '') || 'film.html';
    // 浏览器必然会去要 favicon，给个空响应，免得它在控制台报 404 干扰错误检查
    if (rel === 'favicon.ico') return void res.writeHead(204).end();
    const file = join(HERE, rel);
    if (!file.startsWith(HERE)) return void res.writeHead(403).end();
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[rel.slice(rel.lastIndexOf('.'))] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;

const browser = await launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--font-render-hinting=none',
    '--disable-lcd-text', // 次像素渲染在视频压缩后会出彩边
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });

const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  // 浏览器自己会去要 favicon，404 是常态，不算片子的问题
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
});

const bail = async (msg) => {
  console.error(msg);
  console.error(errors.length ? errors.join('\n') : '(没有收集到错误)');
  await browser.close();
  server.close();
  process.exit(1);
};

await page.goto(`http://127.0.0.1:${PORT}/film.html`, { waitUntil: 'networkidle0' });
try {
  await page.waitForFunction('window.__ready === true', { timeout: 30000 });
} catch {
  await bail('页面没就绪:');
}
if (errors.length) await bail('页面报错:');

const DURATION = await page.evaluate('window.__film.DURATION');
console.log(`片长 ${DURATION}s @ ${FPS}fps`);

/** 取 canvas 内容。比 page.screenshot 少一整条截图管线 */
async function grab(t, frame) {
  return page.evaluate(
    (tt, ff) => {
      window.__film.renderFrame(tt, ff);
      return document.getElementById('c').toDataURL('image/png').slice(22);
    },
    t,
    frame,
  );
}

if (sampleMode) {
  const times = [
    1.2, 3.6, 5.6,
    9.0, 11.0, 16.5,
    20.5, 24.0, 30.0,
    34.5, 38.0, 41.5,
    46.0, 49.0, 52.5, 57.0,
    61.0, 64.0, 68.5,
    73.0, 76.5, 79.0,
  ];
  for (const t of times) {
    const b64 = await grab(t, Math.round(t * FPS));
    const name = 't' + t.toFixed(1).replace('.', '_') + '.png';
    writeFileSync(join(outDir, name), Buffer.from(b64, 'base64'));
  }
  console.log(`抽检 ${times.length} 帧 -> ${outDir}`);
} else {
  const total = Math.round(DURATION * FPS);
  const t0 = Date.now();
  for (let f = 0; f < total; f++) {
    const b64 = await grab(f / FPS, f);
    writeFileSync(join(outDir, 'f' + String(f).padStart(6, '0') + '.png'), Buffer.from(b64, 'base64'));
    if (f % 120 === 0 || f === total - 1) {
      const el = (Date.now() - t0) / 1000;
      const pct = ((f + 1) / total) * 100;
      const eta = (el / (f + 1)) * (total - f - 1);
      process.stdout.write(
        '\r' + pct.toFixed(1) + '%  ' + (f + 1) + '/' + total +
        '  已用 ' + el.toFixed(0) + 's  剩约 ' + eta.toFixed(0) + 's   ',
      );
    }
  }
  console.log('\n完成 ' + total + ' 帧 -> ' + outDir);
}

if (errors.length) console.error('渲染期间报错:\n' + errors.join('\n'));
await browser.close();
server.close();
