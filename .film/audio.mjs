/*
 * 配乐：真正的曲子 + 音效，全部现场合成，不用任何素材或音频库。
 *
 * 上一版只有底噪和音效，没旋律没和声，算不上音乐。这一版是完整编曲：
 * 尼龙弦分解和弦、颤音琴主旋律、马林巴点缀、贝斯走根音、轻鼓组，
 * 风格往轻松走（C 大调 + 七和弦，lo-fi 那一挂），音效退到后面当点缀。
 *
 * 节拍和画面对齐：90 BPM，网格偏移 0.217s，
 * 让第 17 小节的重拍正好落在 45.55s——服务端切断死循环那一帧。
 * 主音 C 大三和弦在那一刻到达，画面「解开」和听感「解决」是同一瞬间。
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SR = 48000;
const DUR = 82.0;
const N = Math.ceil(SR * DUR);

const L = new Float64Array(N);
const R = new Float64Array(N);

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ------------------------------ 节拍网格 ------------------------------ */

const BPM = 90;
const BEAT = 60 / BPM;        // 0.6667s
const BAR = BEAT * 4;         // 2.6667s
const GRID = 0.217;           // 让 bar 17 落在 45.55s
const at = (bar, beat = 0) => GRID + bar * BAR + beat * BEAT;

/* ------------------------------ 音高 ------------------------------ */

const SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function hz(name) {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  const midi = (Number(m[2]) + 1) * 12 + SEMI[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/* ------------------------------ 基础件 ------------------------------ */

function makeNoise(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return (s / 4294967296) * 2 - 1;
  };
}

const decay = (t, tau) => Math.exp(-t / tau);

function ad(t, dur, atk, rel) {
  if (t < 0 || t > dur) return 0;
  if (t < atk) return t / atk;
  if (t > dur - rel) return clamp((dur - t) / rel, 0, 1);
  return 1;
}

function biquad(type, freq, q, sr = SR) {
  const w = (TAU * freq) / sr;
  const cw = Math.cos(w), sw = Math.sin(w);
  const alpha = sw / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') {
    b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  } else if (type === 'hp') {
    b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  } else {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
  }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 / a0) * x + (b1 / a0) * x1 + (b2 / a0) * x2 - (a1 / a0) * y1 - (a2 / a0) * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function add(i, v, pan = 0) {
  if (i < 0 || i >= N) return;
  const a = ((pan + 1) / 2) * (Math.PI / 2);
  L[i] += v * Math.cos(a);
  R[i] += v * Math.sin(a);
}

/* ------------------------------ 乐器 ------------------------------ */

/**
 * 尼龙弦拨奏（Karplus-Strong 物理建模）。
 *
 * 原理：拿一段噪声填进长度等于波长的环形缓冲，一边循环一边对相邻两个采样求平均。
 * 「求平均」本身就是个低通——高次谐波每绕一圈衰减得更快，正好是真实琴弦的行为。
 * 所以它听起来像弦，而不像合成器。激励噪声先过一道低通，
 * 得到的是尼龙弦的软，而不是钢弦的亮。
 */
function nylon(start, freq, gain, pan = 0, damp = 0.9965) {
  const s = Math.floor(start * SR);
  const len = Math.max(2, Math.round(SR / freq));
  const buf = new Float64Array(len);
  const noise = makeNoise((s * 2654435761) ^ Math.round(freq * 7));
  const lp = biquad('lp', clamp(freq * 5 + 300, 300, 5200), 0.7);
  for (let i = 0; i < len; i++) buf[i] = lp(noise());
  // 去直流，否则起音会带一声闷响
  let mean = 0;
  for (let i = 0; i < len; i++) mean += buf[i];
  mean /= len;
  for (let i = 0; i < len; i++) buf[i] -= mean;
  /*
   * 把激励归一化到固定能量。
   * 低音的低通截止低得多，过完滤波幅度只剩一点点——不归一的话
   * 和弦里低音几乎听不见、高音又冒出来，八度之间完全不平衡。
   */
  let rms = 0;
  for (let i = 0; i < len; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / len) || 1;
  for (let i = 0; i < len; i++) buf[i] /= rms;

  const n = Math.floor(Math.min(3.2, 1.8 + freq / 300) * SR);
  const tail = Math.floor(0.05 * SR);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const cur = buf[idx];
    buf[idx] = (cur + buf[(idx + 1) % len]) * 0.5 * damp;
    idx = (idx + 1) % len;
    const env = i > n - tail ? (n - i) / tail : 1;
    add(s + i, cur * gain * env, pan);
  }
}

/**
 * 颤音琴。
 * 铝板的模态比是 1 : 4 : 9.2——不是整数倍，所以有金属的空灵感；
 * 高次模态衰减得更快。真实颤音琴的「颤」来自共鸣管里的旋转风扇，
 * 是振幅调制不是音高调制，照着做才不会有电子味的抖音。
 */
function vibes(start, freq, dur, gain, pan = 0) {
  const s = Math.floor(start * SR);
  const n = Math.floor(Math.min(dur + 2.4, 4.6) * SR);
  const partials = [[1, 1.0, 2.4], [4, 0.20, 0.85], [9.2, 0.06, 0.4]];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = t < 0.005 ? t / 0.005 : 1;
    const trem = 1 - 0.28 * (0.5 - 0.5 * Math.cos(TAU * 4.6 * t));
    let v = 0;
    for (let k = 0; k < partials.length; k++) {
      const p = partials[k];
      v += Math.sin(TAU * freq * p[0] * t) * p[1] * decay(t, p[2]);
    }
    add(s + i, v * atk * trem * gain, pan);
  }
}

/** 马林巴：同族但木质、衰减快，点在和弦落点上 */
function marimba(start, freq, gain, pan = 0) {
  const s = Math.floor(start * SR);
  const n = Math.floor(1.1 * SR);
  const partials = [[1, 1.0, 0.42], [4, 0.26, 0.15], [10, 0.09, 0.06]];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const atk = t < 0.003 ? t / 0.003 : 1;
    let v = 0;
    for (let k = 0; k < partials.length; k++) {
      const p = partials[k];
      v += Math.sin(TAU * freq * p[0] * t) * p[1] * decay(t, p[2]);
    }
    add(s + i, v * atk * gain, pan);
  }
}

/** 贝斯：纯正弦 + 一点点三次谐波，起音放软，低频有轮廓但不硬 */
function bass(start, freq, dur, gain) {
  const s = Math.floor(start * SR);
  const n = Math.floor((dur + 0.3) * SR);
  const lp = biquad('lp', 420, 0.9);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = ad(t, dur + 0.25, 0.028, 0.2);
    const v = Math.sin(TAU * freq * t) + Math.sin(TAU * freq * 3 * t) * 0.08;
    add(s + i, lp(v) * env * gain, 0);
  }
}

/** 琶音拨弦，撒在和弦之间 */
function pluck(start, freq, gain, pan = 0, tau = 0.4) {
  const s = Math.floor(start * SR);
  const n = Math.floor(tau * 4 * SR);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = decay(t, tau);
    const mod = Math.sin(TAU * freq * 2.01 * t) * 1.6 * decay(t, tau * 0.3);
    add(s + i, Math.sin(TAU * freq * t + mod) * e * gain, pan);
  }
}

/* --- 鼓组：轻，是托着走，不是打拍子 --- */

function kick(start, gain) {
  const s = Math.floor(start * SR);
  const n = Math.floor(0.5 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 48 + 90 * decay(t, 0.035);
    ph += (TAU * f) / SR;
    add(s + i, Math.sin(ph) * decay(t, 0.14) * gain, 0);
  }
}

function hat(start, gain, open = false) {
  const s = Math.floor(start * SR);
  const tau = open ? 0.12 : 0.028;
  const n = Math.floor(tau * 6 * SR);
  const noise = makeNoise(0x77 ^ s);
  const hp = biquad('hp', 8200, 0.8);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    add(s + i, hp(noise()) * decay(t, tau) * gain, 0.12);
  }
}

/** 边击：比军鼓软，适合轻松的曲子 */
function rim(start, gain) {
  const s = Math.floor(start * SR);
  const n = Math.floor(0.18 * SR);
  const noise = makeNoise(0x3b ^ s);
  const bp = biquad('bp', 1700, 1.6);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const body = Math.sin(TAU * 320 * t) * 0.35 * decay(t, 0.03);
    add(s + i, (bp(noise()) * 0.65 + body) * decay(t, 0.055) * gain, -0.1);
  }
}

/** 和声垫，垫在最底下补空气感 */
function pad(start, dur, freqs, gain, pan = 0) {
  const s = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  const lp = biquad('lp', 1500, 0.7);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = ad(t, dur, 1.6, 2.0);
    let v = 0;
    for (let k = 0; k < freqs.length; k++) {
      const det = 1 + (k - freqs.length / 2) * 0.0011;
      v += Math.sin(TAU * freqs[k] * det * t) / freqs.length;
    }
    add(s + i, lp(v) * env * gain, pan);
  }
}

/* ------------------------------ 音效 ------------------------------ */

function whoosh(start, dur, gain, dir = 1, pan = 0) {
  const s = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  const noise = makeNoise(0x9e37 ^ s);
  let bp = biquad('bp', 400, 1.1);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / dur;
    const f = dir > 0 ? 260 + Math.pow(p, 1.6) * 5200 : 5400 - Math.pow(p, 0.7) * 5000;
    if (i % 256 === 0) bp = biquad('bp', clamp(f, 80, 14000), 1.1);
    add(s + i, bp(noise()) * Math.sin(clamp(p, 0, 1) * Math.PI) * gain, pan + Math.sin(p * Math.PI) * 0.25 * dir);
  }
}

function impact(start, gain) {
  const s = Math.floor(start * SR);
  const n = Math.floor(1.4 * SR);
  const noise = makeNoise(0x1234 ^ s);
  const lp = biquad('lp', 200, 0.9);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 40 + 150 * Math.pow(decay(t, 0.12), 1.4);
    ph += (TAU * f) / SR;
    add(s + i, (Math.sin(ph) * decay(t, 0.38) + lp(noise()) * decay(t, 0.045) * 0.55) * gain, 0);
  }
}

function tick(start, gain, freq = 2400, pan = 0) {
  const s = Math.floor(start * SR);
  const n = Math.floor(0.08 * SR);
  const noise = makeNoise(0xabcd ^ s);
  const bp = biquad('bp', freq, 2.4);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    add(s + i, (bp(noise()) * 0.55 + Math.sin(TAU * freq * t) * 0.45) * decay(t, 0.011) * gain, pan);
  }
}

/** 轻一点的「不对」提示音，不刺耳 */
function blip(start, gain) {
  const s = Math.floor(start * SR);
  const n = Math.floor(0.4 * SR);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 300 - 120 * clamp(t / 0.25, 0, 1);
    add(s + i, Math.sin(TAU * f * t) * decay(t, 0.1) * gain, 0);
  }
}

/* ------------------------------ 和声 ------------------------------ */

const CHORDS = {
  Cmaj7: { bass: 'C2', notes: ['E4', 'G4', 'B4', 'C5'] },
  Am7:   { bass: 'A1', notes: ['C4', 'E4', 'G4', 'A4'] },
  Fmaj7: { bass: 'F1', notes: ['A3', 'C4', 'E4', 'F4'] },
  G7:    { bass: 'G1', notes: ['B3', 'D4', 'F4', 'G4'] },
  Em7:   { bass: 'E1', notes: ['G3', 'B3', 'D4', 'E4'] },
  G6:    { bass: 'G1', notes: ['B3', 'D4', 'E4', 'G4'] },
  Dm7:   { bass: 'D2', notes: ['F3', 'A3', 'C4', 'D4'] },
};

/*
 * 每小节一个和弦。
 * bar 17 是 Cmaj7——主和弦到达的那一拍，正好是服务端把死循环切断的那一帧。
 */
const PROG = [
  'Cmaj7', 'Cmaj7', 'Am7',                       // 0-2   片头
  'Fmaj7', 'G6', 'Em7', 'Am7',                   // 3-6   问题
  'Cmaj7', 'Am7', 'Fmaj7', 'G7',                 // 7-10  节点池
  'Cmaj7', 'Am7', 'Dm7', 'G7',                   // 11-14
  'Cmaj7', 'Fmaj7',                              // 15-16 推向高点
  'Cmaj7', 'Cmaj7', 'Fmaj7', 'G7',               // 17-20 解法（主和弦落地）
  'Cmaj7', 'Am7', 'Fmaj7', 'G7',                 // 21-24 订阅
  'Cmaj7', 'Am7', 'Fmaj7', 'G7',                 // 25-28
  'Cmaj7', 'Cmaj7',                              // 29-30 收尾
];

/* ------------------------------ 编曲 ------------------------------ */

const BARS = PROG.length;

for (let b = 0; b < BARS; b++) {
  const ch = CHORDS[PROG[b]];
  const t0 = at(b);
  if (t0 > DUR - 0.5) break;

  // 段落决定厚度：片头和收尾薄，中段满
  const full = b >= 7 && b <= 28;
  const intro = b < 3;
  const outro = b >= 29;

  /*
   * 尼龙弦分解和弦。
   * 8 分音符轮指，反拍往后挪 0.11 拍做 swing——
   * 比整块砸和弦松弛得多，也让每个音有自己的衰减尾巴。
   */
  const arpGain = intro ? 0.048 : outro ? 0.05 : 0.060;
  const ARP = [0, 2, 1, 3, 0, 2, 3, 1];
  for (let i = 0; i < 8; i++) {
    if (intro && i % 2 === 1) continue;      // 片头只弹正拍，留白
    const swing = i % 2 === 1 ? 0.11 : 0;
    const k = ARP[i];
    nylon(at(b, i * 0.5 + swing), hz(ch.notes[k]), arpGain * (i % 2 === 1 ? 0.7 : 1), (k - 1.5) * 0.22);
  }
  /* 马林巴点在 1 和 3 上，给和弦一个木头的芯 */
  if (full) {
    marimba(t0, hz(ch.notes[0]) / 2, 0.10, -0.26);
    marimba(at(b, 2), hz(ch.notes[1]) / 2, 0.08, 0.26);
  }

  /* 贝斯：1 拍根音，3.5 拍一个推进音 */
  if (!intro) {
    bass(t0, hz(ch.bass), BEAT * 1.6, 0.15);
    if (full) bass(at(b, 3.5), hz(ch.bass) * 1.5, BEAT * 0.4, 0.10); // 五度
  } else {
    bass(t0, hz(ch.bass), BEAT * 2.6, 0.13);
  }

  /* 垫：每两小节铺一次，补空气 */
  if (b % 2 === 0) {
    pad(t0, BAR * 2, ch.notes.map(hz), intro ? 0.020 : 0.026);
  }

  /* 鼓组：只在中段，且很轻 */
  if (full) {
    kick(t0, 0.19);
    kick(at(b, 2), 0.155);
    if (b % 4 === 3) kick(at(b, 3.5), 0.14);
    rim(at(b, 1), 0.20);
    rim(at(b, 3), 0.20);
    // 八分音符 hi-hat，反拍往后挪一点做 swing，听着松
    for (let i = 0; i < 8; i++) {
      const swing = i % 2 === 1 ? 0.11 : 0;
      hat(at(b, i * 0.5 + swing), i % 2 === 1 ? 0.060 : 0.098, i === 7 && b % 4 === 3);
    }
  }
}

/*
 * 主旋律。五声音阶为主，留白多，能哼出来。
 * [小节, 起拍, 音名, 时值(拍)]
 */
const MELODY = [
  // 节点池：旋律第一次出现
  [7, 0, 'E5', 1], [7, 1, 'G5', 0.5], [7, 1.5, 'E5', 0.5], [7, 2, 'D5', 2],
  [8, 0, 'C5', 1], [8, 1, 'E5', 1], [8, 2, 'A4', 2],
  [9, 0, 'F5', 1], [9, 1, 'E5', 1], [9, 2, 'C5', 1], [9, 3, 'A4', 1],
  [10, 0, 'G4', 1.5], [10, 1.5, 'B4', 0.5], [10, 2, 'D5', 2],
  [11, 0, 'C5', 2], [11, 2, 'E5', 1], [11, 3, 'G5', 1],
  [12, 0, 'A5', 1.5], [12, 1.5, 'G5', 0.5], [12, 2, 'E5', 2],
  [13, 0, 'F5', 1], [13, 1, 'A5', 1], [13, 2, 'G5', 2],
  [14, 0, 'D5', 1], [14, 1, 'F5', 1], [14, 2, 'G5', 1.5],
  [15, 0, 'E5', 2], [15, 2, 'C5', 2],
  [16, 0, 'D5', 1], [16, 1, 'E5', 1], [16, 2, 'G5', 2],

  // 解法：主和弦落地，旋律升到最亮
  [17, 0, 'C6', 2], [17, 2, 'G5', 2],
  [18, 0, 'A5', 1.5], [18, 1.5, 'G5', 0.5], [18, 2, 'E5', 2],
  [19, 0, 'F5', 1], [19, 1, 'A5', 1], [19, 2, 'C6', 2],
  [20, 0, 'B5', 1], [20, 1, 'G5', 1], [20, 2, 'D5', 2],
  [21, 0, 'E5', 1], [21, 1, 'G5', 1], [21, 2, 'C6', 2],
  [22, 0, 'A5', 2], [22, 2, 'E5', 2],
  [23, 0, 'F5', 1.5], [23, 1.5, 'E5', 0.5], [23, 2, 'C5', 2],
  [24, 0, 'D5', 2], [24, 2, 'G4', 2],

  // 订阅：稍收，留出画面
  [25, 0, 'E5', 1], [25, 1, 'G5', 1], [25, 2, 'A5', 2],
  [26, 0, 'G5', 2], [26, 2, 'E5', 2],
  [27, 0, 'F5', 2], [27, 2, 'A5', 2],
  [28, 0, 'G5', 1], [28, 1, 'E5', 1], [28, 2, 'D5', 2],

  // 收尾：落回主音
  [29, 0, 'C5', 3],
];

for (const [b, beat, note, len] of MELODY) {
  const t = at(b, beat);
  if (t > DUR - 0.4) continue;
  // 高音区稍微收一点，免得刺
  const f = hz(note);
  const g = f > 800 ? 0.26 : 0.30;
  vibes(t, f, len * BEAT, g, 0.08);
}

/* 琶音点缀：在几处空档撒一串上行音 */
function sparkle(bar, notes, gain = 0.035) {
  notes.forEach((nn, i) => nylon(at(bar, 2 + i * 0.25), hz(nn), gain, 0.3 - i * 0.12));
}
sparkle(6, ['C5', 'E5', 'G5', 'B5']);
sparkle(16, ['G4', 'C5', 'E5', 'G5'], 0.07);
sparkle(24, ['E5', 'G5', 'C6'], 0.05);
sparkle(30, ['C5', 'E5', 'G5', 'C6'], 0.06);

/* ------------------------------ 音效（退后当点缀）------------------------------ */

/* --- 01 启动 --- */
whoosh(0.15, 1.5, 0.15, 1);
impact(2.32, 0.20);
whoosh(2.95, 0.9, 0.08, 1);
whoosh(6.9, 0.8, 0.11, -1);

/* --- 02 问题 --- */
tick(7.7, 0.07, 1800, -0.5);
tick(8.1, 0.07, 1400, 0.5);
whoosh(9.0, 1.1, 0.07, 1);
blip(10.1, 0.14);                     // 撞墙，温和版
whoosh(14.5, 1.6, 0.10, 1);
impact(15.9, 0.17);                   // 「死循环」落字
whoosh(18.4, 0.8, 0.11, -1);

/* --- 03 节点池 --- */
whoosh(18.9, 1.0, 0.12, 1);
tick(19.4, 0.07, 2600);
for (let i = 0; i < 9; i++) tick(20.1 + i * 0.075, 0.042, 2800 + i * 130, (i - 4) / 9);
for (let i = 0; i < 6; i++) tick(21.1 + i * 0.22, 0.05, 1900 - i * 90, -0.35 + i * 0.14);
for (let i = 0; i < 6; i++) whoosh(23.3 + i * 0.16, 0.55, 0.04, 1, -0.3 + i * 0.12);
whoosh(32.4, 0.8, 0.11, -1);

/* --- 04 规则集 --- */
whoosh(32.9, 1.0, 0.12, 1);
for (let i = 0; i < 14; i++) tick(34.0 + i * 0.075, 0.04, 2200 + (i % 5) * 220, ((i % 7) - 3) / 7);
impact(41.3, 0.14);
whoosh(43.4, 0.8, 0.12, -1);

/* --- 05 解法 --- */
whoosh(43.9, 1.1, 0.14, 1);
impact(45.55, 0.30);                  // 和 bar 17 的重拍同一瞬间
whoosh(45.5, 1.3, 0.11, 1);
whoosh(46.3, 0.9, 0.06, -1);
whoosh(47.3, 0.9, 0.07, 1);
for (let i = 0; i < 18; i++) tick(48.0 + i * 0.36, 0.02, 3400, Math.sin(i) * 0.4);
tick(48.3, 0.06, 2000, -0.3);
impact(51.9, 0.16);
whoosh(58.9, 0.8, 0.11, -1);

/* --- 06 订阅 --- */
whoosh(59.4, 1.0, 0.11, 1);
tick(59.9, 0.055, 2400, -0.5);
tick(60.2, 0.055, 2400, 0);
tick(61.5, 0.06, 2800, 0.5);
tick(62.4, 0.045, 2000, -0.2);
tick(62.8, 0.045, 2300, 0.2);
for (let i = 0; i < 14; i++) tick(65.0 + i * 0.055, 0.018, 4200 + i * 90, ((i % 5) - 2) / 5);
whoosh(70.9, 0.8, 0.11, -1);

/* --- 07 收尾 --- */
whoosh(71.4, 1.2, 0.10, 1);
whoosh(72.0, 1.6, 0.07, 1);
whoosh(73.6, 1.6, 0.07, -1);
impact(74.9, 0.16);
tick(76.6, 0.05, 2600, -0.3);
tick(76.95, 0.05, 2600, 0.3);

/* ------------------------------ 空间 ------------------------------ */

function reverb(ch, mix) {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((d) => ({
    buf: new Float64Array(d), idx: 0, fb: 0.78,
  }));
  const allpass = [225, 556, 441, 341].map((d) => ({ buf: new Float64Array(d), idx: 0, fb: 0.7 }));
  const out = new Float64Array(ch.length);
  const damp = biquad('lp', 4600, 0.7);
  for (let i = 0; i < ch.length; i++) {
    const x = ch[i];
    let y = 0;
    for (const c of combs) {
      const v = c.buf[c.idx];
      y += v;
      c.buf[c.idx] = x + v * c.fb;
      c.idx = (c.idx + 1) % c.buf.length;
    }
    y = damp(y / combs.length);
    for (const a of allpass) {
      const v = a.buf[a.idx];
      const o = -x * a.fb + v;
      a.buf[a.idx] = x + v * a.fb;
      a.idx = (a.idx + 1) % a.buf.length;
      y = o * 0.5 + y * 0.5;
    }
    out[i] = ch[i] * (1 - mix) + y * mix;
  }
  return out;
}

console.log('加混响…');
// 混响量比上一版低：曲子有节奏，湿太多会糊
const wetL = reverb(L, 0.19);
const wetR = reverb(R, 0.17);

/* ------------------------------ 母带 ------------------------------ */

const hpL = biquad('hp', 28, 0.7);
const hpR = biquad('hp', 28, 0.7);
for (let i = 0; i < N; i++) {
  wetL[i] = hpL(wetL[i]);
  wetR[i] = hpR(wetR[i]);
}

let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(wetL[i]), Math.abs(wetR[i]));
console.log('峰值', peak.toFixed(3));
const norm = peak > 0 ? 0.90 / peak : 1;

const fadeIn = 0.4, fadeOut = 2.0;
const shape = (i) => {
  const t = i / SR;
  let g = 1;
  if (t < fadeIn) g *= t / fadeIn;
  if (t > DUR - fadeOut) g *= clamp((DUR - t) / fadeOut, 0, 1);
  return g;
};
const softClip = (x) => Math.tanh(x * 1.15) / Math.tanh(1.15);

const bytes = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const g = shape(i) * norm;
  bytes.writeInt16LE(Math.round(clamp(softClip(wetL[i] * g), -1, 1) * 32767), i * 4);
  bytes.writeInt16LE(Math.round(clamp(softClip(wetR[i] * g), -1, 1) * 32767), i * 4 + 2);
}

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + bytes.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(bytes.length, 40);

const out = join(HERE, 'score.wav');
writeFileSync(out, Buffer.concat([header, bytes]));
console.log(`音频 ${DUR}s @ ${BPM}BPM，${BARS} 小节 -> ${out}  (${(bytes.length / 1048576).toFixed(1)} MB)`);
