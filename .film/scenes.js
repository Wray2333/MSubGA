/*
 * 分镜。
 *
 * 叙事骨架：先立住问题（订阅拉不上规则是个死循环），再给解法，
 * 最后才是功能罗列。功能先行的片子没人看得进去。
 */

import {
  C, W, H, MONO, CJK, clamp, lerp, mix, seg, rgba, rng,
  outExpo, outQuint, outCubic, inOutCubic, inCubic, outBack, pulse,
  panel, text, measure, revealText, drawLine, nodeDot, rrect,
  grid, scanline, chapterMark,
} from './engine.js';

/* ============================ 01 · 启动 ============================ */

function sceneBoot(ctx, t, T) {
  const cx = W / 2;
  const cy = H / 2;

  /* 扫描线掠过，像设备自检 */
  const sweep = seg(t, 0.25, 1.35);
  if (sweep > 0 && sweep < 1) {
    scanline(ctx, inOutCubic(sweep) * H, Math.sin(sweep * Math.PI) * 0.9);
  }

  /* 粒子从四周收束成标识：信号从各处汇聚 */
  const conv = seg(t, 0.7, 2.0);
  const logoY = cy - 156;
  if (conv > 0) {
    const r = rng(20260927);
    const e = outQuint(conv);
    for (let i = 0; i < 90; i++) {
      const ang = r() * Math.PI * 2;
      const dist = 420 + r() * 620;
      const delay = r() * 0.35;
      const p = clamp((conv - delay) / (1 - delay));
      const pe = outQuint(p);
      const d = dist * (1 - pe);
      const px = cx + Math.cos(ang) * d;
      const py = logoY + Math.sin(ang) * d * 0.6;
      const a = Math.min(pe * 1.4, 1) * (1 - pe * 0.75);
      if (a <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = r() > 0.5 ? C.accent : C.accent2;
      ctx.shadowColor = C.accent;
      ctx.shadowBlur = 10;
      ctx.fillRect(px - 1, py - 1, 2.2, 2.2);
      ctx.restore();
    }
    /* 汇聚完成时的一次闪光 */
    const flash = pulse(seg(t, 2.35, 0.5));
    if (flash > 0) {
      ctx.save();
      ctx.globalAlpha = flash * 0.5;
      const g = ctx.createRadialGradient(cx, logoY, 0, cx, logoY, 320);
      g.addColorStop(0, rgba(C.accent, 0.6));
      g.addColorStop(1, rgba(C.accent, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - 340, logoY - 340, 680, 680);
      ctx.restore();
    }
  }

  /* 标识：中心枢纽 + 三颗卫星，就是这套工具在做的事 */
  const mark = seg(t, 2.25, 1.1);
  if (mark > 0) {
    const e = outExpo(mark);
    const R = 52;
    const sats = [-Math.PI / 2, Math.PI * 0.28, Math.PI * 0.72];
    ctx.save();
    ctx.globalAlpha = e;
    for (let i = 0; i < 3; i++) {
      const a = sats[i] + Math.sin(t * 0.5 + i) * 0.05;
      const sx = cx + Math.cos(a) * R * e;
      const sy = logoY + Math.sin(a) * R * e;
      drawLine(ctx, [[cx, logoY], [sx, sy]], e, {
        color: i === 0 ? C.accent : C.accent2, width: 1.6, glow: 10, alpha: 0.8,
      });
      nodeDot(ctx, sx, sy, 4.5, { color: i === 0 ? C.accent : C.accent2, glow: 16, ring: false });
    }
    nodeDot(ctx, cx, logoY, 7, { color: C.accent, glow: 26 });
    ctx.restore();
  }

  /* 片名 */
  const title = seg(t, 3.0, 1.5);
  if (title > 0) {
    revealText(ctx, 'MSubGA', cx, cy + 34, title, {
      size: 118, weight: 700, color: C.fg, align: 'center',
      tracking: 6, glow: 26, glowColor: C.accent, stagger: 0.5,
    });
  }

  /* 渐变横规，产品里 PageHeader 下面那根 */
  const rule = seg(t, 3.9, 0.9);
  if (rule > 0) {
    const rw = 420 * outExpo(rule);
    const g = ctx.createLinearGradient(cx - rw / 2, 0, cx + rw / 2, 0);
    g.addColorStop(0, rgba(C.accent, 0));
    g.addColorStop(0.5, rgba(C.accent, 0.95));
    g.addColorStop(1, rgba(C.accent2, 0));
    ctx.save();
    ctx.fillStyle = g;
    ctx.shadowColor = C.accent;
    ctx.shadowBlur = 18;
    ctx.fillRect(cx - rw / 2, cy + 66, rw, 2);
    ctx.restore();
  }

  const sub = seg(t, 4.3, 1.2);
  if (sub > 0) {
    revealText(ctx, 'MAKE SUBSCRIPTION GREAT AGAIN', cx, cy + 118, sub, {
      size: 21, color: C.muted, align: 'center', tracking: 8.5, stagger: 0.55,
    });
  }

  const tag = seg(t, 5.2, 1.1);
  if (tag > 0) {
    text(ctx, '节点管理 · 规则分流 · 订阅生成', cx, cy + 186, {
      size: 25, color: C.fg2, align: 'center', tracking: 5, font: CJK,
      alpha: outExpo(tag),
    });
  }

  /* 整段末尾轻微上浮退场，把动势交给下一段 */
  const out = seg(t, T - 0.8, 0.8);
  if (out > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = inCubic(out);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

/* ============================ 02 · 死循环 ============================ */

/* 手机轮廓 */
function phone(ctx, x, y, s, alpha, glowColor) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const w = 104 * s;
  const h = 200 * s;
  if (glowColor) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 26;
  }
  rrect(ctx, x - w / 2, y - h / 2, w, h, 14 * s);
  ctx.fillStyle = C.surface;
  ctx.fill();
  ctx.strokeStyle = C.borderStrong;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = rgba(C.muted, 0.5);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 13 * s, y - h / 2 + 12 * s);
  ctx.lineTo(x + 13 * s, y - h / 2 + 12 * s);
  ctx.stroke();
  ctx.restore();
}

/* GitHub 那朵云 */
function cloud(ctx, x, y, s, alpha, color) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = color;
  ctx.shadowBlur = 22;
  ctx.fillStyle = C.surface;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(x - 34 * s, y + 6 * s, 30 * s, Math.PI * 0.5, Math.PI * 1.5);
  ctx.arc(x - 4 * s, y - 22 * s, 38 * s, Math.PI * 1.05, Math.PI * 1.85);
  ctx.arc(x + 42 * s, y + 2 * s, 30 * s, Math.PI * 1.5, Math.PI * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function sceneLoop(ctx, t, T) {
  const cy = H / 2 - 40;
  const lx = 430;
  const rx = W - 430;

  chapterMark(ctx, '问题', 1, seg(t, 0.2, 0.6) * (1 - seg(t, T - 0.7, 0.7)));

  const appear = seg(t, 0.2, 0.9);
  phone(ctx, lx, cy, 1, outExpo(appear), C.accent);
  text(ctx, '客户端', lx, cy + 148, {
    size: 20, color: C.fg2, align: 'center', tracking: 4, font: CJK, alpha: outExpo(seg(t, 0.5, 0.6)),
  });

  const cloudIn = seg(t, 0.6, 0.9);
  cloud(ctx, rx, cy - 10, 1, outExpo(cloudIn), C.muted);
  text(ctx, 'raw.githubusercontent.com', rx, cy + 92, {
    size: 17, color: C.muted, align: 'center', tracking: 1, alpha: outExpo(seg(t, 0.9, 0.6)),
  });
  text(ctx, '规则集', rx, cy + 128, {
    size: 20, color: C.fg2, align: 'center', tracking: 4, font: CJK, alpha: outExpo(seg(t, 1.0, 0.6)),
  });

  /* 尝试连接 —— 虚线伸过去 */
  const reach = seg(t, 1.5, 1.2);
  if (reach > 0) {
    drawLine(ctx, [[lx + 70, cy], [rx - 90, cy - 6]], reach, {
      color: C.muted, width: 2, alpha: 0.75, dash: [9, 9],
    });
  }

  /* 撞墙 */
  // 大字「死循环」一出来，这两个就退场，否则挤在同一块地方
  const blockFade = 1 - seg(t, 6.9, 0.5);
  const blocked = seg(t, 2.6, 0.55) * blockFade;
  if (blocked > 0) {
    const mx = (lx + rx) / 2 + 20;
    const e = outBack(blocked);
    const shake = blocked < 1 ? Math.sin(blocked * 44) * (1 - blocked) * 7 : 0;
    ctx.save();
    ctx.globalAlpha = Math.min(blocked * 2, 1) * blockFade;
    ctx.translate(mx + shake, cy - 3);
    ctx.scale(e, e);
    ctx.strokeStyle = C.danger;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.shadowColor = C.danger;
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.moveTo(-19, -19); ctx.lineTo(19, 19);
    ctx.moveTo(19, -19); ctx.lineTo(-19, 19);
    ctx.stroke();
    ctx.restore();
    text(ctx, '连不上', mx, cy + 62, {
      size: 19, color: C.danger, align: 'center', tracking: 3, font: CJK,
      alpha: outExpo(seg(t, 2.9, 0.5)) * blockFade,
    });
  }

  /* 三句话把死循环讲透 */
  const lines = [
    ['规则集挂在 GitHub 上', 3.5],
    ['够得着那里，得先有代理', 4.5],
    ['可规则正是用来决定怎么代理的', 5.5],
  ];
  lines.forEach(([s, at], i) => {
    const p = seg(t, at, 0.85);
    if (p <= 0) return;
    const fade = 1 - seg(t, 8.9, 0.7);
    text(ctx, s, W / 2, H - 244 + i * 46, {
      size: 27, color: i === 2 ? C.fg : C.fg2, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(p) * fade, glow: i === 2 ? 14 : 0, glowColor: C.danger,
    });
  });

  /* 线首尾相接，问题的形状显出来 —— 它是个环 */
  const loop = seg(t, 7.0, 1.9);
  if (loop > 0) {
    const e = outCubic(loop);
    const mx = (lx + rx) / 2;
    const rr = 190;
    ctx.save();
    ctx.globalAlpha = e * 0.95;
    ctx.strokeStyle = C.danger;
    ctx.lineWidth = 2.6;
    ctx.shadowColor = C.danger;
    ctx.shadowBlur = 20;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -t * 42;
    ctx.beginPath();
    ctx.ellipse(mx, cy, rr * 1.9, rr, 0, 0, Math.PI * 2 * e);
    ctx.stroke();
    ctx.restore();

    const label = seg(t, 8.2, 0.8);
    if (label > 0) {
      const k = outExpo(label);
      text(ctx, '死循环', mx, cy + 16, {
        size: 74, weight: 700, color: C.danger, align: 'center', tracking: 10, font: CJK,
        alpha: k, glow: 30, glowColor: C.danger,
      });
    }
  }

  const out = seg(t, T - 0.6, 0.6);
  if (out > 0) {
    ctx.save();
    ctx.globalAlpha = inCubic(out);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

/* ============================ 03 · 节点池 ============================ */

const PROTOCOLS = ['VLESS', 'VMESS', 'TROJAN', 'SS', 'HYSTERIA2', 'TUIC', 'ANYTLS', 'HTTP', 'SOCKS5'];
const NODES = [
  ['香港 01', 'VLESS', 68, C.ok],
  ['日本 东京', 'TROJAN', 92, C.ok],
  ['韩国 首尔', 'SS', 77, C.ok],
  ['新加坡 02', 'VMESS', 124, C.fg],
  ['美国 洛杉矶', 'HYSTERIA2', 186, C.fg],
  ['德国 法兰克福', 'TUIC', 241, C.warn],
];

function sceneNodes(ctx, t, T) {
  chapterMark(ctx, '节点池', 2, seg(t, 0.1, 0.6) * (1 - seg(t, T - 0.7, 0.7)));

  const px = 300;
  const pw = W - 600;
  const py = 216;
  const ph = 560;
  const inP = seg(t, 0.15, 0.9);

  /* 面板从中线展开 */
  if (inP > 0) {
    const e = outExpo(inP);
    ctx.save();
    ctx.translate(px + pw / 2, py + ph / 2);
    ctx.scale(1, e);
    ctx.translate(-(px + pw / 2), -(py + ph / 2));
    panel(ctx, px, py, pw, ph, { alpha: Math.min(inP * 2.2, 1), r: 8 });
    ctx.restore();
  }

  text(ctx, '节点池', px + 34, py + 56, {
    size: 30, weight: 700, color: C.fg, tracking: 3, font: CJK, alpha: outExpo(seg(t, 0.7, 0.6)),
  });
  text(ctx, '导入即解析 · 去重 · 改名 · 打标签', px + 150, py + 56, {
    size: 17, color: C.muted, tracking: 1.5, font: CJK, alpha: outExpo(seg(t, 0.9, 0.6)),
  });

  /* 协议芯片依次点亮 */
  let chipX = px + 34;
  PROTOCOLS.forEach((p, i) => {
    const at = 1.1 + i * 0.075;
    const pr = seg(t, at, 0.5);
    if (pr <= 0) return;
    const e = outExpo(pr);
    const w = measure(ctx, p, { size: 15, tracking: 1.6 }) + 26;
    ctx.save();
    ctx.globalAlpha = e;
    /* 点亮瞬间更亮，随后落到常态 —— 像逐个通电 */
    const hot = 1 - clamp((t - at - 0.35) / 0.7);
    rrect(ctx, chipX, py + 82, w, 30, 3);
    ctx.fillStyle = rgba(C.accent, 0.08 + hot * 0.22);
    ctx.fill();
    ctx.strokeStyle = rgba(C.accent, 0.35 + hot * 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    text(ctx, p, chipX + w / 2, py + 102, {
      size: 15, color: C.accent, align: 'center', tracking: 1.6,
      alpha: e, glow: hot * 12,
    });
    chipX += w + 9;
  });

  /* 节点行 + 延迟条 */
  const rowY = py + 150;
  const rowH = 62;
  NODES.forEach((n, i) => {
    const at = 2.1 + i * 0.22;
    const p = seg(t, at, 0.7);
    if (p <= 0) return;
    const e = outExpo(p);
    const y = rowY + i * rowH;
    const slide = (1 - e) * 46;

    ctx.save();
    ctx.globalAlpha = e;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 34, y + rowH - 10.5);
    ctx.lineTo(px + pw - 34, y + rowH - 10.5);
    ctx.stroke();
    ctx.restore();

    nodeDot(ctx, px + 48 + slide, y + 22, 3.4, { color: n[3], glow: 12, ring: false, alpha: e });
    text(ctx, n[0], px + 70 + slide, y + 29, {
      size: 22, color: C.fg, tracking: 1.5, font: CJK, alpha: e,
    });
    text(ctx, n[1], px + 330 + slide, y + 28, { size: 15, color: C.muted, tracking: 1.4, alpha: e });

    /* 测速：条先冲出去再回落到真值，读起来像真的在测 */
    const mAt = 4.3 + i * 0.16;
    const m = seg(t, mAt, 1.0);
    if (m > 0) {
      const barX = px + 470;
      const barW = pw - 660;
      const norm = Math.min(n[2] / 300, 1);
      const over = Math.sin(clamp(m / 0.45) * Math.PI) * 0.16 * (1 - m);
      const frac = outExpo(clamp(m / 0.8)) * norm + over;

      ctx.save();
      ctx.globalAlpha = e * 0.5;
      rrect(ctx, barX, y + 16, barW, 7, 3.5);
      ctx.fillStyle = C.surface2;
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = e;
      rrect(ctx, barX, y + 16, Math.max(6, barW * clamp(frac)), 7, 3.5);
      ctx.fillStyle = n[3];
      ctx.shadowColor = n[3];
      ctx.shadowBlur = 14;
      ctx.fill();
      ctx.restore();

      const shown = Math.round(n[2] * outExpo(clamp(m / 0.8)));
      text(ctx, `${shown}`, px + pw - 88, y + 30, {
        size: 24, color: n[3], align: 'right', tracking: 1, alpha: e, glow: 10,
      });
      text(ctx, 'ms', px + pw - 42, y + 30, { size: 15, color: C.muted, align: 'right', alpha: e });
    } else {
      text(ctx, '未测速', px + pw - 42, y + 30, {
        size: 15, color: C.muted, align: 'right', font: CJK, alpha: e * 0.7,
      });
    }
  });

  const caps = [
    ['mihomo 内核真实延迟，不只是 TCP 可达', 6.6],
    ['单个畸形节点自动定位，不拖垮整批', 8.4],
    ['SSE 实时推送，逐行刷新不用等整批跑完', 10.0],
  ];
  caps.forEach(([s, at], i) => {
    const p = seg(t, at, 0.7);
    if (p <= 0) return;
    const gone = 1 - seg(t, at + 1.6, 0.5);
    text(ctx, s, W / 2, py + ph + 68, {
      size: 25, color: C.fg2, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(p) * (i === caps.length - 1 ? 1 - seg(t, T - 0.8, 0.8) : gone),
    });
  });
}

/* ============================ 04 · 规则集 ============================ */

const RULESETS = [
  ['广告拦截', '5.4 MB', C.danger], ['国内域名', '2.3 MB', C.ok],
  ['代理域名', '618 KB', C.accent], ['国内 IP', '214 KB', C.ok],
  ['GFW 列表', '94 KB', C.accent], ['非中国域名', '11.8 KB', C.accent2],
  ['Apple', '5.4 KB', C.fg2], ['内网域名', '3.5 KB', C.ok],
  ['Google', '3.3 KB', C.accent2], ['本地应用', '2.8 KB', C.ok],
  ['iCloud', '1.1 KB', C.fg2], ['局域网 IP', '341 B', C.ok],
  ['Telegram IP', '274 B', C.accent2], ['GreatFire', '250 B', C.accent],
];

function sceneRulesets(ctx, t, T) {
  chapterMark(ctx, '规则集', 3, seg(t, 0.1, 0.6) * (1 - seg(t, T - 0.7, 0.7)));

  text(ctx, '14 个内置规则集', W / 2, 262, {
    size: 46, weight: 700, color: C.fg, align: 'center', tracking: 5, font: CJK,
    alpha: outExpo(seg(t, 0.2, 0.8)),
  });
  text(ctx, 'Loyalsoldier / clash-rules', W / 2, 308, {
    size: 19, color: C.muted, align: 'center', tracking: 4,
    alpha: outExpo(seg(t, 0.5, 0.8)),
  });

  /* 磁贴按网格铺开，每块带自己的延迟 */
  const cols = 7;
  const tw = 202;
  const th = 106;
  const gap = 18;
  const gw = cols * tw + (cols - 1) * gap;
  const gx = (W - gw) / 2;
  const gy = 382;

  RULESETS.forEach((r, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const at = 1.0 + i * 0.075;
    const p = seg(t, at, 0.75);
    if (p <= 0) return;
    const e = outExpo(p);
    const x = gx + col * (tw + gap);
    const y = gy + row * (th + gap) + (1 - e) * 34;

    ctx.save();
    ctx.globalAlpha = e;
    panel(ctx, x, y, tw, th, { r: 6, fill: C.surface, stroke: C.border });
    /* 左上角一道色带，标明这份规则的性质 */
    ctx.fillStyle = r[2];
    ctx.shadowColor = r[2];
    ctx.shadowBlur = 10;
    ctx.fillRect(x + 1, y + 1, 3, 26);
    ctx.restore();

    text(ctx, r[0], x + 20, y + 44, { size: 21, color: C.fg, tracking: 1.5, font: CJK, alpha: e });
    text(ctx, r[1], x + 20, y + 78, { size: 17, color: r[2], tracking: 1.2, alpha: e * 0.95 });
  });

  const caps = [
    ['也可以自己写内联规则，生成时直接展开', 3.4],
    ['规则模板拖拽排序，保存前实时校验', 5.2],
  ];
  caps.forEach(([s, at]) => {
    const p = seg(t, at, 0.75);
    if (p <= 0) return;
    const gone = 1 - seg(t, at + 1.7, 0.6);
    text(ctx, s, W / 2, 700, {
      size: 25, color: C.fg2, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(p) * gone,
    });
  });

  /* 合计体积 —— 这个数字是下一段存在的理由 */
  const total = seg(t, 7.0, 1.3);
  if (total > 0) {
    const e = outExpo(total);
    const fade = 1 - seg(t, T - 0.7, 0.7);
    const n = (8.7 * outExpo(clamp(total / 0.85))).toFixed(1);
    text(ctx, `客户端首次要拉 ${n} MB`, W / 2, 790, {
      size: 32, weight: 700, color: C.warn, align: 'center', tracking: 3, font: CJK,
      alpha: e * fade, glow: 16, glowColor: C.warn,
    });
    text(ctx, '而它连不上那个地址', W / 2, 834, {
      size: 24, color: C.muted, align: 'center', tracking: 3, font: CJK,
      alpha: outExpo(seg(t, 7.9, 0.7)) * fade,
    });
  }
}

/* ============================ 05 · 服务端中转（核心） ============================ */

function sceneRelay(ctx, t, T) {
  chapterMark(ctx, '解法', 4, seg(t, 0.1, 0.6) * (1 - seg(t, T - 0.7, 0.7)));

  const cy = H / 2 - 30;
  const lx = 340;
  const mx = W / 2;
  const rx = W - 340;

  /* 把第二段那个环搬回来，压暗 */
  const ghost = 1 - seg(t, 1.6, 1.0);
  if (ghost > 0) {
    ctx.save();
    ctx.globalAlpha = ghost * 0.4;
    ctx.strokeStyle = C.danger;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -t * 42;
    ctx.beginPath();
    ctx.ellipse(mx, cy, 360, 190, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  phone(ctx, lx, cy, 0.92, 1, C.accent);
  text(ctx, '客户端', lx, cy + 140, { size: 19, color: C.fg2, align: 'center', tracking: 4, font: CJK });

  cloud(ctx, rx, cy - 8, 0.92, 1, C.muted);
  text(ctx, 'GitHub', rx, cy + 104, { size: 17, color: C.muted, align: 'center', tracking: 2 });

  /* 服务端落位，把环切断 */
  const drop = seg(t, 0.9, 1.0);
  if (drop > 0) {
    const e = outBack(drop);
    const y = cy - (1 - outExpo(drop)) * 190;
    ctx.save();
    ctx.globalAlpha = Math.min(drop * 2.5, 1);
    ctx.translate(mx, y);
    ctx.scale(e, e);
    ctx.translate(-mx, -y);
    panel(ctx, mx - 132, y - 66, 264, 132, { r: 8, fill: C.surface, stroke: C.accent });
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = Math.min(drop * 2.5, 1);
    ctx.shadowColor = C.accent;
    ctx.shadowBlur = 40 * outExpo(drop);
    rrect(ctx, mx - 132, y - 66, 264, 132, 8);
    ctx.strokeStyle = rgba(C.accent, 0.8);
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    text(ctx, 'MSubGA', mx, y - 8, {
      size: 34, weight: 700, color: C.fg, align: 'center', tracking: 3,
      alpha: outExpo(seg(t, 1.3, 0.6)), glow: 14, glowColor: C.accent,
    });
    text(ctx, '缓存规则', mx, y + 30, {
      size: 20, color: C.accent, align: 'center', tracking: 4, font: CJK,
      alpha: outExpo(seg(t, 1.5, 0.6)),
    });

    /* 切断瞬间的冲击波 */
    const shock = pulse(seg(t, 1.55, 0.7));
    if (shock > 0) {
      ctx.save();
      ctx.globalAlpha = shock * 0.55;
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 3 * (1 - shock) + 1;
      ctx.beginPath();
      ctx.arc(mx, cy, 120 + (1 - shock) * 380, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  /* 右半段：服务端去上游抓 */
  const pull = seg(t, 2.2, 1.0);
  if (pull > 0) {
    drawLine(ctx, [[rx - 80, cy - 8], [mx + 140, cy - 8]], pull, {
      color: C.muted, width: 2, alpha: 0.8,
    });
    text(ctx, '服务端抓取 · 落盘缓存', (mx + rx) / 2 + 30, cy - 38, {
      size: 18, color: C.muted, align: 'center', tracking: 2, font: CJK,
      alpha: outExpo(seg(t, 2.7, 0.6)),
    });
  }

  /* 左半段：发给客户端，标 DIRECT */
  const push = seg(t, 3.2, 1.0);
  if (push > 0) {
    drawLine(ctx, [[mx - 140, cy], [lx + 62, cy]], push, {
      color: C.accent, width: 2.6, alpha: 1, glow: 14,
    });
  }

  /* 数据包沿线流动，说明这条路是通的 */
  const flow = seg(t, 3.6, T - 4.2);
  if (flow > 0) {
    const fade = Math.min(seg(t, 3.6, 0.5), 1 - seg(t, T - 1.0, 1.0));
    for (let i = 0; i < 5; i++) {
      const k = ((t - 3.6) * 0.5 + i / 5) % 1;
      const x = lerp(mx - 140, lx + 62, k);
      ctx.save();
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.95 * fade;
      ctx.fillStyle = C.accent;
      ctx.shadowColor = C.accent;
      ctx.shadowBlur = 16;
      ctx.fillRect(x - 9, cy - 1.8, 18, 3.6);
      ctx.restore();
    }
  }

  /* proxy: DIRECT —— 只改地址不够，这一行才是真正解开死循环的那把钥匙 */
  const badge = seg(t, 4.2, 0.8);
  if (badge > 0) {
    const e = outExpo(badge);
    const bx = (lx + mx) / 2 - 20;
    const by = cy + 58;
    const label = 'proxy: DIRECT';
    const bw = measure(ctx, label, { size: 22, tracking: 1.6 }) + 40;
    ctx.save();
    ctx.globalAlpha = e;
    rrect(ctx, bx - bw / 2, by, bw, 42, 4);
    ctx.fillStyle = rgba(C.ok, 0.12);
    ctx.fill();
    ctx.strokeStyle = rgba(C.ok, 0.55);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
    text(ctx, label, bx, by + 29, {
      size: 22, color: C.ok, align: 'center', tracking: 1.6, alpha: e, glow: 10,
    });
    text(ctx, '内核拉规则时直连，不绕代理', bx, by + 76, {
      size: 20, color: C.fg2, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(seg(t, 4.7, 0.7)),
    });
  }

  /* 实测结果。数字是真的，跑内核验出来的 */
  const res = seg(t, 6.6, 1.6);
  if (res > 0) {
    const e = outExpo(clamp(res / 0.7));
    const fade = 1 - seg(t, T - 0.8, 0.8);
    const n = Math.round(343493 * outExpo(clamp(res / 1.05)));
    text(ctx, n.toLocaleString('en-US'), W / 2, H - 186, {
      size: 82, weight: 700, color: C.ok, align: 'center', tracking: 3,
      alpha: e * fade, glow: 26, glowColor: C.ok,
    });
    text(ctx, '条规则一次加载完 · 14 个 provider · 0 失败', W / 2, H - 132, {
      size: 25, color: C.fg2, align: 'center', tracking: 3, font: CJK,
      alpha: outExpo(seg(t, 7.8, 0.8)) * fade,
    });
  }
}

/* ============================ 06 · 订阅 ============================ */

function qrPattern(ctx, x, y, size, p, alpha) {
  const n = 21;
  const cell = size / n;
  const r = rng(8123);
  /* 三个定位角先出来，其余按距离波次填充 —— 像正在生成 */
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const finder =
        (i < 7 && j < 7) || (i < 7 && j > n - 8) || (i > n - 8 && j < 7);
      const inner =
        (i < 7 && j < 7 && i > 1 && j > 1 && i < 5 && j < 5) ||
        (i < 7 && j > n - 8 && i > 1 && j > n - 6 && i < 5 && j < n - 2) ||
        (i > n - 8 && j < 7 && i > n - 6 && j > 1 && i < n - 2 && j < 5);
      const edge =
        finder && !inner && (i === 0 || j === 0 || i === 6 || j === 6 ||
          i === n - 1 || j === n - 1 || i === n - 7 || j === n - 7);
      const on = finder ? edge || inner : r() > 0.52;
      if (!on) continue;
      const d = Math.hypot(i - n / 2, j - n / 2) / (n * 0.75);
      const cp = clamp((p - d * 0.55) / 0.45);
      if (cp <= 0) continue;
      ctx.save();
      ctx.globalAlpha = alpha * outExpo(cp);
      ctx.fillStyle = finder ? C.accent : C.fg;
      ctx.fillRect(x + i * cell, y + j * cell, cell * 0.92, cell * 0.92);
      ctx.restore();
    }
  }
}

function sceneSubscribe(ctx, t, T) {
  chapterMark(ctx, '订阅', 5, seg(t, 0.1, 0.6) * (1 - seg(t, T - 0.7, 0.7)));

  const cy = 408;

  /* 节点 + 模板 → 订阅 */
  const boxes = [
    ['选中的节点', '手动勾选 / 条件筛选', 300, 0.2],
    ['规则模板', '策略组 + 分流规则', W / 2, 0.5],
  ];
  boxes.forEach(([a, b, x, at]) => {
    const p = seg(t, at, 0.8);
    if (p <= 0) return;
    const e = outExpo(p);
    ctx.save();
    ctx.globalAlpha = e;
    panel(ctx, x - 190, cy - 66 + (1 - e) * 24, 380, 132, { r: 8 });
    ctx.restore();
    text(ctx, a, x, cy - 6 + (1 - e) * 24, {
      size: 27, color: C.fg, align: 'center', tracking: 3, font: CJK, alpha: e,
    });
    text(ctx, b, x, cy + 32 + (1 - e) * 24, {
      size: 17, color: C.muted, align: 'center', tracking: 1.5, font: CJK, alpha: e,
    });
  });

  const plus = seg(t, 1.0, 0.5);
  if (plus > 0) {
    text(ctx, '+', (300 + W / 2) / 2, cy + 14, {
      size: 44, color: C.accent, align: 'center', alpha: outExpo(plus), glow: 14,
    });
  }

  const arrow = seg(t, 1.3, 0.8);
  if (arrow > 0) {
    drawLine(ctx, [[W / 2 + 200, cy], [W - 500, cy]], arrow, {
      color: C.accent, width: 2.4, glow: 12,
    });
  }

  /* 订阅链接 */
  const link = seg(t, 1.9, 0.9);
  if (link > 0) {
    const e = outExpo(link);
    const x = W - 300;
    ctx.save();
    ctx.globalAlpha = e;
    panel(ctx, x - 190, cy - 66, 380, 132, { r: 8, stroke: rgba(C.accent, 0.5) });
    ctx.restore();
    text(ctx, '订阅链接', x, cy - 14, {
      size: 27, color: C.accent, align: 'center', tracking: 3, font: CJK, alpha: e, glow: 12,
    });
    text(ctx, '/sub/:token', x, cy + 26, {
      size: 19, color: C.fg2, align: 'center', tracking: 1.5, alpha: e,
    });
  }

  /* 按 UA 自动分流输出格式 */
  const ua = seg(t, 2.8, 1.0);
  if (ua > 0) {
    const rows = [
      ['clash-verge / mihomo', '→', 'Clash YAML', C.accent],
      ['v2rayN / 通用客户端', '→', 'Base64 链接列表', C.accent2],
    ];
    rows.forEach((r, i) => {
      const p = seg(t, 2.8 + i * 0.35, 0.8);
      if (p <= 0) return;
      const e = outExpo(p);
      const y = cy + 190 + i * 52;
      text(ctx, r[0], W / 2 - 60, y, {
        size: 22, color: C.fg2, align: 'right', tracking: 1.5, font: CJK, alpha: e,
      });
      text(ctx, r[1], W / 2, y, { size: 22, color: C.muted, align: 'center', alpha: e });
      text(ctx, r[2], W / 2 + 60, y, {
        size: 22, color: r[3], align: 'left', tracking: 1.5, alpha: e, glow: 8,
      });
    });
    text(ctx, '按客户端 UA 自动判断，一条链接通吃', W / 2, cy + 306, {
      size: 21, color: C.muted, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(seg(t, 3.9, 0.8)) * (1 - seg(t, 6.4, 0.6)),
    });
  }

  /* 扫码 + 内核校验，收在「一定能用」上 */
  const qr = seg(t, 5.4, 1.4);
  if (qr > 0) {
    const size = 168;
    const x = 300 - size / 2;
    const y = cy + 150;
    ctx.save();
    ctx.globalAlpha = Math.min(qr * 3, 1);
    panel(ctx, x - 18, y - 18, size + 36, size + 36, { r: 6 });
    ctx.restore();
    qrPattern(ctx, x, y, size, qr, 1);
    text(ctx, '扫码导入', 300, y + size + 52, {
      size: 20, color: C.fg2, align: 'center', tracking: 3, font: CJK,
      alpha: outExpo(seg(t, 6.2, 0.6)),
    });
  }

  const verify = seg(t, 7.0, 1.2);
  if (verify > 0) {
    const e = outExpo(verify);
    const x = W - 300;
    const y = cy + 210;
    text(ctx, 'mihomo -t', x, y, {
      size: 26, color: C.fg, align: 'center', tracking: 2, alpha: e,
    });
    const ck = seg(t, 7.7, 0.55);
    if (ck > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(ck * 2, 1);
      ctx.strokeStyle = C.ok;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = C.ok;
      ctx.shadowBlur = 20;
      const pts = [[x - 30, y + 52], [x - 9, y + 72], [x + 32, y + 30]];
      drawLine(ctx, pts, outExpo(ck), { color: C.ok, width: 5, glow: 20 });
      ctx.restore();
    }
    text(ctx, '用真内核校验过才发出去', x, y + 122, {
      size: 20, color: C.ok, align: 'center', tracking: 2.5, font: CJK,
      alpha: outExpo(seg(t, 8.1, 0.7)),
    });
  }
}

/* ============================ 07 · 收尾 ============================ */

/* 两套主题的 token，和产品里的一字不差 */
const THEMES = {
  dark: {
    bg: '#06070a', surface: '#0d0f14', surface2: '#14171e', border: '#1e222b',
    fg: '#e8ecf4', fg2: '#a9b2c4', muted: '#7d879b', accent: '#38bdf8', ok: '#4ade80',
  },
  light: {
    bg: '#f4f7fb', surface: '#ffffff', surface2: '#e9eff7', border: '#d8e0ec',
    fg: '#0b1220', fg2: '#3c4859', muted: '#5b6878', accent: '#0369a1', ok: '#166534',
  },
};

/**
 * 界面缩略图：侧栏 + 几行节点。
 * 画在一个窗口框里，而不是把整块画布刷白——后者会和暗角打架，
 * 出来是一团灰，既不像亮色主题也看不出在演示什么。
 */
function miniApp(ctx, x, y, w, h, T, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;

  rrect(ctx, x, y, w, h, 10);
  ctx.fillStyle = T.bg;
  ctx.fill();
  ctx.strokeStyle = T.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  rrect(ctx, x, y, w, h, 10);
  ctx.clip();

  // 侧栏
  const sw = 132;
  ctx.fillStyle = T.surface;
  ctx.fillRect(x, y, sw, h);
  ctx.strokeStyle = T.border;
  ctx.beginPath();
  ctx.moveTo(x + sw + 0.5, y);
  ctx.lineTo(x + sw + 0.5, y + h);
  ctx.stroke();

  text(ctx, 'MSUBGA', x + 18, y + 34, { size: 14, weight: 700, color: T.accent, tracking: 2.5 });
  const navs = ['节点池', '规则集', '模板', '订阅', '设置'];
  navs.forEach((n, i) => {
    const ny = y + 66 + i * 30;
    if (i === 0) {
      rrect(ctx, x + 10, ny - 13, sw - 20, 24, 3);
      ctx.fillStyle = T.surface2;
      ctx.fill();
      ctx.fillStyle = T.accent;
      ctx.fillRect(x + 10, ny - 11, 2.5, 20);
    }
    text(ctx, n, x + 22, ny + 4, {
      size: 13, color: i === 0 ? T.fg : T.muted, tracking: 1.5, font: CJK,
    });
  });

  // 内容区表头
  text(ctx, '节点池', x + sw + 22, y + 38, { size: 18, weight: 700, color: T.fg, tracking: 2, font: CJK });
  ctx.fillStyle = T.accent;
  ctx.fillRect(x + sw + 22, y + 48, 54, 2);

  // 几行数据
  const rows = [['香港 01', '68', T.ok], ['日本 东京', '92', T.ok], ['新加坡 02', '124', T.fg2], ['德国 法兰克福', '241', T.fg2]];
  rows.forEach((r, i) => {
    const ry = y + 84 + i * 34;
    ctx.fillStyle = T.surface;
    ctx.fillRect(x + sw + 14, ry, w - sw - 28, 28);
    ctx.strokeStyle = T.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + sw + 14, ry + 28.5);
    ctx.lineTo(x + w - 14, ry + 28.5);
    ctx.stroke();
    ctx.fillStyle = r[2];
    ctx.beginPath();
    ctx.arc(x + sw + 28, ry + 14, 3, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, r[0], x + sw + 40, ry + 19, { size: 13, color: T.fg, tracking: 1, font: CJK });
    text(ctx, r[1] + ' ms', x + w - 26, ry + 19, { size: 13, color: r[2], align: 'right', tracking: 1 });
  });

  ctx.restore();
  ctx.restore();
}

function sceneOutro(ctx, t, T) {
  const cx = W / 2;

  /*
   * 主题切换是硬切，不是渐变——产品里就是这么做的：
   * 切换那一帧把所有 transition 掐掉，否则 var() 驱动的颜色会卡在旧值上。
   * 这里照着还原，顺便也更利落。
   */
  const isLight = t >= 1.15 && t < 2.45;
  const theme = isLight ? THEMES.light : THEMES.dark;

  const panelIn = seg(t, 0.15, 0.7);
  const panelOut = 1 - seg(t, 3.1, 0.6);
  if (panelIn > 0 && panelOut > 0) {
    const e = outExpo(panelIn);
    const pw = 720;
    const ph = 290;
    const px = cx - pw / 2;
    const py = 300 + (1 - e) * 26;
    miniApp(ctx, px, py, pw, ph, theme, e * panelOut);

    /* 三档指示器，当前档位亮起 */
    const modes = ['亮色', '暗色', '跟随系统'];
    const activeIdx = isLight ? 0 : 1;
    let mx2 = cx - 150;
    modes.forEach((m, i) => {
      const on = i === activeIdx;
      const mw = 100;
      ctx.save();
      ctx.globalAlpha = e * panelOut;
      rrect(ctx, mx2, py + ph + 28, mw, 34, 4);
      ctx.fillStyle = on ? rgba(C.accent, 0.14) : 'rgba(0,0,0,0)';
      ctx.fill();
      ctx.strokeStyle = on ? rgba(C.accent, 0.6) : C.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      text(ctx, m, mx2 + mw / 2, py + ph + 50, {
        size: 15, color: on ? C.accent : C.muted, align: 'center', tracking: 2, font: CJK,
        alpha: e * panelOut,
      });
      mx2 += mw + 10;
    });
  }

  /* 标识重现 */
  const mark = seg(t, 3.5, 1.0);
  if (mark > 0) {
    const e = outExpo(mark);
    const my = H / 2 - 178;
    const R = 46;
    ctx.save();
    ctx.globalAlpha = e;
    const sats = [-Math.PI / 2, Math.PI * 0.28, Math.PI * 0.72];
    for (let i = 0; i < 3; i++) {
      const a = sats[i] + Math.sin(t * 0.5 + i) * 0.05;
      const sx = cx + Math.cos(a) * R;
      const sy = my + Math.sin(a) * R;
      drawLine(ctx, [[cx, my], [sx, sy]], 1, {
        color: i === 0 ? C.accent : C.accent2, width: 1.6, glow: 10, alpha: 0.85 * e,
      });
      nodeDot(ctx, sx, sy, 4, { color: i === 0 ? C.accent : C.accent2, glow: 14, ring: false, alpha: e });
    }
    nodeDot(ctx, cx, my, 6.5, { color: C.accent, glow: 24, alpha: e });
    ctx.restore();
  }

  const name = seg(t, 3.9, 1.0);
  if (name > 0) {
    revealText(ctx, 'MSubGA', cx, H / 2 + 10, name, {
      size: 92, weight: 700, color: C.fg, align: 'center', tracking: 5,
      glow: 22, glowColor: C.accent, stagger: 0.45,
    });
  }

  const rule = seg(t, 4.5, 0.8);
  if (rule > 0) {
    const rw = 340 * outExpo(rule);
    const g = ctx.createLinearGradient(cx - rw / 2, 0, cx + rw / 2, 0);
    g.addColorStop(0, rgba(C.accent, 0));
    g.addColorStop(0.5, rgba(C.accent, 0.9));
    g.addColorStop(1, rgba(C.accent2, 0));
    ctx.save();
    ctx.fillStyle = g;
    ctx.shadowColor = C.accent;
    ctx.shadowBlur = 16;
    ctx.fillRect(cx - rw / 2, H / 2 + 42, rw, 2);
    ctx.restore();
  }

  /* 部署就两行 */
  const cmds = [
    ['git clone https://github.com/Wray2333/MSubGA.git', 5.1],
    ['./deploy.sh', 5.45],
  ];
  cmds.forEach(([s, at]) => {
    const p = seg(t, at, 0.8);
    if (p <= 0) return;
    const i = cmds.findIndex((c) => c[0] === s);
    const y = H / 2 + 126 + i * 46;
    const e = outExpo(p);
    // 量宽度要带上同样的字距，否则 $ 会压到第一个字母上
    text(ctx, '$', cx - measure(ctx, s, { size: 24, tracking: 1 }) / 2 - 34, y, {
      size: 24, color: C.accent, alpha: e * 0.8,
    });
    text(ctx, s, cx, y, { size: 24, color: C.muted, align: 'center', tracking: 1, alpha: e });
  });

  const foot = seg(t, 6.4, 1.0);
  if (foot > 0) {
    text(ctx, '自托管 · 单进程 · 无原生依赖', cx, H - 196, {
      size: 22, color: C.muted, align: 'center', tracking: 4, font: CJK, alpha: outExpo(foot),
    });
  }

  /* 收黑 */
  const fade = seg(t, T - 1.6, 1.6);
  if (fade > 0) {
    ctx.save();
    ctx.globalAlpha = inCubic(fade);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

/* ============================ 时间轴 ============================ */

export const SCENES = [
  { name: 'boot', start: 0.0, dur: 7.5, draw: sceneBoot, gridAlpha: 0.0, amb: 0.7 },
  { name: 'loop', start: 7.5, dur: 11.5, draw: sceneLoop, gridAlpha: 0.25, amb: 0.8 },
  { name: 'nodes', start: 19.0, dur: 14.0, draw: sceneNodes, gridAlpha: 0.18, amb: 1.0 },
  { name: 'rulesets', start: 33.0, dur: 11.0, draw: sceneRulesets, gridAlpha: 0.18, amb: 1.0 },
  { name: 'relay', start: 44.0, dur: 15.5, draw: sceneRelay, gridAlpha: 0.22, amb: 1.1 },
  { name: 'subscribe', start: 59.5, dur: 12.0, draw: sceneSubscribe, gridAlpha: 0.18, amb: 1.0 },
  { name: 'outro', start: 71.5, dur: 10.5, draw: sceneOutro, gridAlpha: 0.1, amb: 0.8 },
];

export const DURATION = SCENES[SCENES.length - 1].start + SCENES[SCENES.length - 1].dur;
