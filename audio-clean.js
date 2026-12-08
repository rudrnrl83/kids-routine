// 녹음 다듬기 — 설치 없이 브라우저(Web Audio)에서 처리. 모든 녹음(묶음·앱 녹음·파일 넣기)에 적용.
// 1) 24kHz 모노로 바꾸며 낮은 웅웅 소리(80Hz 아래)·높은 쉬익 소리(9kHz 위) 걸러내기
// 2) 앞뒤 빈 부분 자르기 (말 앞 0.08초, 뒤 0.15초만 남김)
// 3) 잡음 줄이기: 말이 없는 부분의 바닥 잡음을 재고, 그보다 조금 큰 정도까지는 부드럽게 줄임(노이즈 게이트)
// 4) 소리 크기 맞추기: 녹음마다 크기가 달라도 비슷하게 (말소리 크기 기준, 최대치 -1dB 안)
// 5) 앞뒤를 살짝 줄여 '틱' 소리 막기

export const SR = 24000;
const WIN = 0.02; // 20ms 창

// ---------- 순수 계산 (test.html 에서 검사) ----------

/** 20ms 창마다 소리 크기(RMS) */
export function envelope(x, sr = SR, win = WIN) {
  const n = Math.max(1, Math.floor(sr * win));
  const out = [];
  for (let i = 0; i + n <= x.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += x[j] * x[j];
    out.push(Math.sqrt(s / n));
  }
  return out;
}

/** 바닥 잡음 크기: 조용한 창 아래쪽 10% 의 평균 */
export function noiseFloor(env) {
  const s = [...env].sort((a, b) => a - b);
  const k = Math.max(1, Math.floor(s.length * 0.1));
  return s.slice(0, k).reduce((a, b) => a + b, 0) / k;
}

/** 말이 있는 구간 [시작 창, 끝 창] — 없으면 null */
export function speechBounds(env) {
  const peak = Math.max(...env);
  if (!(peak > 0)) return null;
  const th = Math.max(noiseFloor(env) * 3, peak * 0.06);
  const a = env.findIndex((v) => v > th);
  if (a < 0) return null;
  let b = env.length - 1;
  while (b > a && env[b] <= th) b--;
  return [a, b];
}

/** 창마다 곱할 크기(0~1): 잡음 근처는 줄이고 말소리는 그대로. 부드럽게 오르내림 */
export function gateGains(env, { reduce = 0.12, attack = 0.6, release = 0.15 } = {}) {
  const floor = noiseFloor(env);
  const lo = floor * 1.8, hi = floor * 4;
  const g = new Float32Array(env.length);
  let cur = reduce;
  for (let i = 0; i < env.length; i++) {
    const t = hi > lo ? Math.min(1, Math.max(0, (env[i] - lo) / (hi - lo))) : 1;
    const target = reduce + (1 - reduce) * t;
    cur += (target - cur) * (target > cur ? attack : release);
    g[i] = cur;
  }
  // 말 시작 직전이 잘리지 않게 한 창 앞당겨 열기
  for (let i = 0; i < g.length - 1; i++) g[i] = Math.max(g[i], g[i + 1] * 0.9);
  return g;
}

/** 전체 다듬기 (모노 Float32Array → 새 Float32Array). 말이 없으면 null */
export function cleanSamples(x, sr = SR, { targetRms = 0.2, peakMax = 0.89 } = {}) {
  const n = Math.floor(sr * WIN);
  const env = envelope(x, sr);
  const b = speechBounds(env);
  if (!b) return null;
  // 게이트 (창 사이 크기는 선형으로 이어 붙임)
  const g = gateGains(env);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const p = i / n - 0.5;
    const k = Math.max(0, Math.min(g.length - 1, Math.floor(p)));
    const k2 = Math.min(g.length - 1, k + 1);
    const f = Math.max(0, Math.min(1, p - k));
    y[i] = x[i] * (g[k] * (1 - f) + g[k2] * f);
  }
  // 앞뒤 자르기
  const from = Math.max(0, Math.floor((b[0] * WIN - 0.08) * sr));
  const to = Math.min(y.length, Math.ceil(((b[1] + 1) * WIN + 0.15) * sr));
  const z = y.slice(from, to);
  // 크기 맞추기: 말소리 창들의 RMS 기준
  const e2 = envelope(z, sr);
  const loud = e2.filter((v) => v > Math.max(...e2) * 0.25);
  const rms = Math.sqrt(loud.reduce((a, v) => a + v * v, 0) / Math.max(1, loud.length));
  let peak = 0;
  for (const v of z) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(rms > 0 ? targetRms / rms : 1, peak > 0 ? peakMax / peak : 1, 12);
  // 페이드 인·아웃
  const fi = Math.floor(sr * 0.01), fo = Math.floor(sr * 0.04);
  for (let i = 0; i < z.length; i++) {
    let v = z[i] * gain;
    if (i < fi) v *= i / fi;
    if (i > z.length - fo) v *= (z.length - i) / fo;
    z[i] = v;
  }
  return z;
}

/** 첫 마디 끝 창 찾기 ("하늘아 양치해야지" → "하늘아") */
export function firstPhraseEnd(env, win = WIN) {
  const peak = Math.max(...env);
  const th = Math.max(noiseFloor(env) * 3, peak * 0.12);
  const start = env.findIndex((v) => v > th);
  if (start < 0) return null;
  const minSpeech = Math.round(0.3 / win), minGap = Math.round(0.12 / win);
  for (let i = start + minSpeech; i < env.length - minGap; i++) {
    if (env.slice(i, i + minGap).every((v) => v < th)) return { start, end: i };
  }
  let best = -1;
  for (let i = start + Math.round(0.45 / win); i < Math.min(env.length, start + Math.round(1.2 / win)); i++) {
    if (best < 0 || env[i] < env[best]) best = i;
  }
  return best < 0 ? null : { start, end: best };
}

// ---------- 브라우저 처리 ----------

/** 아무 녹음(m4a·webm·wav…) → 24kHz 모노, 80Hz~9kHz 만 남긴 Float32Array */
export async function decodeFiltered(blob) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const raw = await new AC(1, 1, SR).decodeAudioData(await blob.arrayBuffer());
  const len = Math.ceil(raw.duration * SR);
  const ctx = new AC(1, len, SR);
  const src = ctx.createBufferSource();
  src.buffer = raw;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 80; hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; lp.Q.value = 0.7;
  src.connect(hp).connect(lp).connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}

export function encodeWav(x, sr = SR) {
  const out = new DataView(new ArrayBuffer(44 + x.length * 2));
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}

/** 녹음 다듬기 → WAV Blob. firstOnly: 첫 마디만. 실패하면 원본 그대로 */
export async function cleanBlob(blob, { firstOnly = false } = {}) {
  try {
    let x = await decodeFiltered(blob);
    if (firstOnly) {
      const r = firstPhraseEnd(envelope(x));
      if (!r) return null;
      const n = Math.floor(SR * WIN);
      x = x.slice(Math.max(0, (r.start - 3) * n), Math.min(x.length, (r.end + 4) * n));
    }
    const z = cleanSamples(x);
    return z ? encodeWav(z) : (firstOnly ? null : blob);
  } catch {
    return firstOnly ? null : blob;
  }
}
