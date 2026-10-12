/*
 * 出片：渲染 + 编码一趟走完。
 *
 * 帧不落盘，直接喂进 ffmpeg 的 stdin。
 * 4920 帧的 PNG 大约 4.2GB，写一遍再读一遍纯属浪费，
 * 管道省掉整个来回，也不占磁盘。
 */
import { launch } from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FPS = Number(process.env.FPS || 60);
const OUT = join(HERE, 'MSubGA.mp4');

/* 静态服务：ES module 在 file:// 下会被 CORS 拦掉 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
};
const server = createServer(async (req, res) => {
  try {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^[/]+/, '') || 'film.html';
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
  args: ['--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
         '--font-render-hinting=none', '--disable-lcd-text'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });

const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`http://127.0.0.1:${PORT}/film.html`, { waitUntil: 'networkidle0' });
await page.waitForFunction('window.__ready === true', { timeout: 30000 });
if (errors.length) {
  console.error('页面报错:\n' + errors.join('\n'));
  await browser.close(); server.close(); process.exit(1);
}

const DURATION = await page.evaluate('window.__film.DURATION');
const total = Math.round(DURATION * FPS);
console.log(`渲染 ${total} 帧  (${DURATION}s @ ${FPS}fps)  ->  ${OUT}`);

/*
 * x264 参数说明：
 *  crf 16      画面大面积是深色渐变，压狠了会出色带，给足码率
 *  preset slow 出片是一次性的，换更好的压缩效率划算
 *  yuv420p     保证各种播放器和浏览器都能解
 *  faststart   moov 移到文件头，网页里能边下边播
 */
const ff = spawn(ffmpegPath, [
  '-y',
  '-f', 'image2pipe', '-vcodec', 'png', '-r', String(FPS), '-i', 'pipe:0',
  '-i', join(HERE, 'score.wav'),
  '-map', '0:v:0', '-map', '1:a:0',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '16',
  '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.2',
  '-x264-params', 'bframes=3:ref=4',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
  '-movflags', '+faststart',
  '-shortest',
  OUT,
], { stdio: ['pipe', 'ignore', 'pipe'] });

let ffErr = '';
ff.stderr.on('data', (d) => { ffErr += d.toString(); if (ffErr.length > 40000) ffErr = ffErr.slice(-20000); });

const done = new Promise((resolve, reject) => {
  ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg 退出码 ' + code + '\n' + ffErr.slice(-3000)))));
  ff.on('error', reject);
});

/** stdin 满了要等它排空，否则内存会被帧堆爆 */
function write(buf) {
  return ff.stdin.write(buf) ? Promise.resolve() : new Promise((r) => ff.stdin.once('drain', r));
}

const t0 = Date.now();
for (let f = 0; f < total; f++) {
  const b64 = await page.evaluate(
    (tt, ff2) => {
      window.__film.renderFrame(tt, ff2);
      return document.getElementById('c').toDataURL('image/png').slice(22);
    },
    f / FPS,
    f,
  );
  await write(Buffer.from(b64, 'base64'));

  if (f % 60 === 0 || f === total - 1) {
    const el = (Date.now() - t0) / 1000;
    const pct = ((f + 1) / total) * 100;
    const eta = (el / (f + 1)) * (total - f - 1);
    process.stdout.write(
      '\r' + pct.toFixed(1).padStart(5) + '%  ' + (f + 1) + '/' + total +
      '  已用 ' + el.toFixed(0) + 's  剩约 ' + eta.toFixed(0) + 's    ',
    );
  }
}

ff.stdin.end();
console.log('\n等待编码收尾…');
await done;

await browser.close();
server.close();

if (errors.length) console.error('渲染期间报错:\n' + errors.join('\n'));
console.log('完成 -> ' + OUT);
