// 효과음 — 외부 파일 없이 Web Audio 로 직접 합성한다.
let ctx = null;
export let enabled = true;
export function setEnabled(v) { enabled = !!v; }

/** 첫 터치 때 불러서 오디오를 깨운다 (브라우저 자동재생 규칙) */
export function unlock() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* 소리 없이 진행 */ }
}

function tone(freq, start, dur, { type = 'sine', vol = 0.25, slide = 0 } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI → Hz

export function play(name) {
  if (!enabled) return;
  unlock();
  if (!ctx) return;
  switch (name) {
    case 'tap':
      tone(NOTE(84), 0, 0.08, { type: 'triangle', vol: 0.15 });
      break;
    case 'check': // 뿅 + 반짝
      tone(NOTE(72), 0, 0.12, { type: 'triangle', vol: 0.3, slide: 2 });
      [79, 84, 88].forEach((n, i) => tone(NOTE(n), 0.1 + i * 0.07, 0.25, { vol: 0.18 }));
      break;
    case 'undo':
      tone(NOTE(76), 0, 0.15, { type: 'triangle', vol: 0.2, slide: 0.6 });
      break;
    case 'chime': // 알림 딩동댕
      [[76, 0], [72, 0.35], [79, 0.7]].forEach(([n, s]) => {
        tone(NOTE(n), s, 0.9, { vol: 0.3 });
        tone(NOTE(n + 12), s, 0.6, { vol: 0.08 });
      });
      break;
    case 'timerEnd':
      [0, 0.25, 0.5].forEach((s) => tone(NOTE(88), s, 0.18, { type: 'square', vol: 0.08 }));
      break;
    case 'fanfare': { // 다 끝냈을 때
      const seq = [[60, 0], [64, 0.12], [67, 0.24], [72, 0.36], [67, 0.6], [72, 0.72]];
      seq.forEach(([n, s]) => tone(NOTE(n), s, 0.3, { type: 'triangle', vol: 0.25 }));
      [72, 76, 79, 84].forEach((n) => tone(NOTE(n), 0.84, 1.2, { vol: 0.12 }));
      break;
    }
  }
}
