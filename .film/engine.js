/*
 * 渲染引擎。
 *
 * 唯一的硬性约定：所有东西都是时间 t 的纯函数。
 * 不用 requestAnimationFrame、不累积状态、随机数按帧号播种。
 * 这样第 N 帧无论什么时候渲染、渲染几次，结果都一模一样——
 * 抓帧就不会掉帧或抖动，快慢只影响出片时间，不影响画面。
 */

export const W = 1920;
export const H = 1080;

/* 直接取产品自己的 token，片子和界面必须是同一套视觉 */
export const C = {
  bg: '#06070a',
  surface: '#0d0f14',
  surface2: '#14171e',
  border: '#1e222b',
  borderStrong: '#2f3542',
  fg: '#e8ecf4',
  fg2: '#a9b2c4',
  muted: '#7d879b',
  accent: '#38bdf8',
  accent2: '#818cf8',
  ok: '#4ade80',
  danger: '#fb7185',
  warn: '#fbbf24',
};

export const MONO = '"JetBrains Mono", ui-monospace, monospace';
export const CJK = '"JetBrains Mono", "Microsoft YaHei", "PingFang SC", sans-serif';

/* ------------------------------ 数学 / 缓动 ------------------------------ */

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => a + (b - a) * clamp(t);

/** 归一化区间进度：t 落在 [s, s+d] 上映射到 0..1 */
export const seg = (t, s, d) => clamp((t - s) / d);

/* 收尾用指数缓出：起步快、落点稳，像仪器而不是弹簧 */
export const outExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
export const outQuint = (x) => 1 - Math.pow(1 - x, 5);
export const outCubic = (x) => 1 - Math.pow(1 - x, 3);
export const inOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const inCubic = (x) => x * x * x;
export const outBack = (x) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};
/** 进出一体：0 -> 1 -> 0，用于「出现再消失」的元素 */
export const pulse = (x) => Math.sin(clamp(x) * Math.PI);

/* ------------------------------ 确定性随机 ------------------------------ */

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------ 颜色 ------------------------------ */

export function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ------------------------------ 绘制原语 ------------------------------ */

export function rrect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 发丝面板：1px 冷边 + 上缘受光，和产品里的卡片同一种做法 */
export function panel(ctx, x, y, w, h, { alpha = 1, r = 6, fill = C.surface, stroke = C.border } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  rrect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + r, y + 0.5);
  ctx.lineTo(x + w - r, y + 0.5);
  ctx.strokeStyle = rgba('#ffffff', 0.05);
  ctx.stroke();
  ctx.restore();
}

/** 带辉光的文字。glow 是这套视觉的主要「材质」，不是装饰 */
export function text(ctx, str, x, y, opts = {}) {
  const {
    size = 24,
    weight = 400,
    color = C.fg,
    align = 'left',
    baseline = 'alphabetic',
    font = MONO,
    tracking = 0,
    alpha = 1,
    glow = 0,
    glowColor = null,
  } = opts;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.letterSpacing = `${tracking}px`;
  if (glow > 0) {
    ctx.shadowColor = glowColor || color;
    ctx.shadowBlur = glow;
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function measure(ctx, str, opts = {}) {
  const { size = 24, weight = 400, font = MONO, tracking = 0 } = opts;
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.letterSpacing = `${tracking}px`;
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

/**
 * 逐字显形。
 * 不是简单截断字符串——每个字有自己的淡入和一点点下沉，
 * 读起来像信号逐位解出来，而不是打字机在敲。
 */
export function revealText(ctx, str, x, y, p, opts = {}) {
  const chars = [...str];
  const { size = 24, align = 'left', stagger = 0.45 } = opts;
  const total = chars.length;
  let cx = x;
  if (align === 'center') cx = x - measure(ctx, str, opts) / 2;
  else if (align === 'right') cx = x - measure(ctx, str, opts);

  for (let i = 0; i < total; i++) {
    // 每个字的窗口互相重叠，整体读起来是连贯的一道波
    const a = (i / total) * stagger;
    const cp = clamp((p - a) / (1 - stagger || 1));
    if (cp <= 0) {
      cx += measure(ctx, chars[i], opts);
      continue;
    }
    const e = outExpo(cp);
    text(ctx, chars[i], cx, y + (1 - e) * size * 0.25, {
      ...opts,
      align: 'left',
      alpha: (opts.alpha ?? 1) * e,
    });
    cx += measure(ctx, chars[i], opts);
  }
}

/** 按比例画出的描边路径，用于线条「生长」出来 */
export function drawLine(ctx, pts, p, opts = {}) {
  const { color = C.accent, width = 1.5, alpha = 1, glow = 0, dash = null } = opts;
  if (pts.length < 2 || p <= 0) return;
  let total = 0;
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segs.push(d);
    total += d;
  }
  const target = total * clamp(p);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash);
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = segs[i - 1];
    if (acc + d <= target) {
      ctx.lineTo(pts[i][0], pts[i][1]);
      acc += d;
    } else {
      const k = (target - acc) / d;
      ctx.lineTo(lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k));
      break;
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** 节点圆点：核心 + 外环 + 辉光，整片的基本粒子 */
export function nodeDot(ctx, x, y, r, opts = {}) {
  const { color = C.accent, alpha = 1, glow = 18, ring = true } = opts;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
  if (ring) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.35;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

/* ------------------------------ 环境层 ------------------------------ */

/** 背景氛围光。照搬产品 body::before 的两团冷色光晕，加极缓慢的漂移 */
export function ambience(ctx, t, intensity = 1) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  const drift = Math.sin(t * 0.08) * 40;
  const g1 = ctx.createRadialGradient(W * 0.12 + drift, -H * 0.1, 0, W * 0.12 + drift, -H * 0.1, 980);
  g1.addColorStop(0, rgba(C.accent, 0.1 * intensity));
  g1.addColorStop(1, rgba(C.accent, 0));
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W * 1.05 - drift, H * 0.08, 0, W * 1.05 - drift, H * 0.08, 900);
  g2.addColorStop(0, rgba('#6366f1', 0.11 * intensity));
  g2.addColorStop(1, rgba('#6366f1', 0));
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);
}

/** 极淡的技术网格，给画面一个可读的坐标感 */
export function grid(ctx, t, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha * 0.4;
  ctx.strokeStyle = rgba(C.borderStrong, 0.5);
  ctx.lineWidth = 1;
  const step = 60;
  const off = (t * 6) % step;
  ctx.beginPath();
  for (let x = -off; x < W; x += step) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, H);
  }
  for (let y = -off; y < H; y += step) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(W, Math.round(y) + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

/** 暗角。收边，让注意力留在中间 */
export function vignette(ctx, strength = 0.55) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/**
 * 胶片颗粒。
 * 每帧换种子，所以它会「动」——这是画面有质感还是像 PPT 的分界线。
 * 用一张小噪声图平铺放大，比逐像素画快两个数量级。
 */
let grainCanvas = null;
export function grain(ctx, frame, amount = 0.035) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = 320;
    grainCanvas.height = 180;
  }
  const g = grainCanvas.getContext('2d');
  const img = g.createImageData(320, 180);
  const r = rng(frame * 7919 + 13);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = amount;
  ctx.globalCompositeOperation = 'overlay';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(grainCanvas, 0, 0, W, H);
  ctx.restore();
}

/** 扫描线掠过，用在转场和启动 */
export function scanline(ctx, y, alpha = 1, color = C.accent) {
  if (alpha <= 0) return;
  ctx.save();
  const g = ctx.createLinearGradient(0, y - 120, 0, y + 6);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(1, rgba(color, 0.28 * alpha));
  ctx.fillStyle = g;
  ctx.fillRect(0, y - 120, W, 126);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rgba(color, 0.9);
  ctx.fillRect(0, y, W, 1.5);
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillRect(0, y, W, 1.5);
  ctx.restore();
}

/** 章节角标，左上角的小标识，全片统一 */
export function chapterMark(ctx, label, index, alpha) {
  if (alpha <= 0) return;
  const x = 96;
  const y = 92;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = C.accent;
  ctx.fillRect(x, y - 13, 2.5, 18);
  text(ctx, String(index).padStart(2, '0'), x + 16, y, {
    size: 15,
    color: C.accent,
    tracking: 2,
    weight: 700,
  });
  text(ctx, label, x + 52, y, { size: 15, color: C.muted, tracking: 3, font: CJK });
  ctx.restore();
}
