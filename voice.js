// 말하기: 엄마·아빠 녹음이 있으면 그 목소리, 없으면 기기 음성(TTS).
// 녹음은 IndexedDB 에 Blob 으로 저장 (localStorage 는 문자열·용량 제한).

import { cleanBlob } from './audio-clean.js';
export { cleanBlob };

const DB = 'routine-voice';
const STORE = 'clips';
let dbp = null;

function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}

export const getClip = (key) => tx('readonly', (s) => s.get(key)).catch(() => undefined);
export const putClip = (key, blob) => tx('readwrite', (s) => s.put(blob, key));
export const delClip = (key) => tx('readwrite', (s) => s.delete(key));
export const listClipKeys = () => tx('readonly', (s) => s.getAllKeys()).catch(() => []);
export const clearClips = () => tx('readwrite', (s) => s.clear());

// 녹음 키 이름
// 몇 마디만 녹음해 돌려 쓰는 구조: 이름 부르기(아이별) + 칭찬 3 + 축하 + 알림(루틴별).
// 할 일 이름은 기기 음성. 할 일 녹음(task:)은 선택 — 나중에 목소리 복제로 만든 파일도 이 키로 넣는다.
export const KEY = {
  call: (kidId) => `call:${kidId}`,
  praise: (n) => `praise:${n}`,
  finish: 'finish',
  announce: (routineId) => `announce:${routineId}`,
  task: (taskId) => `task:${taskId}`,
};
export const PRAISE_SLOTS = [1, 2, 3];

/** 차례로 말하기: 항목은 { key, text } — key 녹음이 있으면 녹음, 없으면 text TTS(텍스트 없으면 건너뜀) */
export async function sayParts(parts) {
  if (!settings.voice) return;
  stop();
  const token = ++seq;
  for (const p of parts) {
    if (token !== seq) return; // 중간에 다른 말이 시작됨
    const blob = p.key ? await getClip(p.key) : null;
    if (token !== seq) return;
    if (blob) await playBlob(blob);
    else if (p.text) await speakTTS(p.text);
  }
}
let seq = 0;

let settings = { voice: true, speechRate: 0.95 };
export function configure(s) { settings = { ...settings, ...s }; }

let koVoice = null;
function pickVoice() {
  // 기기 안 음성만 씀 (localService). 인터넷 음성은 아이 이름이 든 문장을 서버로 보낼 수 있어 쓰지 않음
  const vs = (window.speechSynthesis?.getVoices?.() || []).filter((v) => v.lang?.startsWith('ko') && v.localService);
  koVoice = vs.find((v) => v.lang === 'ko-KR') || vs[0] || null;
}
if (window.speechSynthesis) {
  pickVoice();
  window.speechSynthesis.onvoiceschanged = pickVoice;
}
export const hasKoreanVoice = () => !!koVoice;

let current = null; // 지금 나오는 녹음

export function stop() {
  seq += 1;
  window.speechSynthesis?.cancel();
  if (current) { const a = current; current = null; a.pause(); a.dispatchEvent(new Event('ended')); } // 멈춘 녹음의 기다림도 끝냄
}

export function speakTTS(text) {
  // 기기 안 한국어 음성이 없으면 말하지 않음 (녹음이 있는 칸은 녹음으로 나옴)
  if (!settings.voice || !window.speechSynthesis || !text || !koVoice) return Promise.resolve();
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    if (koVoice) u.voice = koVoice;
    u.rate = settings.speechRate;
    u.pitch = 1.15;
    u.onend = u.onerror = () => res();
    window.speechSynthesis.speak(u);
  });
}

export function playBlob(blob) {
  return new Promise((res) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    current = a;
    const done = () => { URL.revokeObjectURL(url); if (current === a) current = null; res(); };
    a.onended = a.onerror = done;
    a.play().catch(done);
  });
}

/** 녹음 키가 있으면 녹음을, 없으면 text 를 TTS 로 */
export function say(key, text) {
  return sayParts([{ key, text }]);
}

// ---- 녹음 ----
export function recorderSupported() {
  return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

function pickMime() {
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

/** 녹음 시작. 반환된 stop() 을 부르면 Blob 이 온다. 최대 maxMs. */
export async function startRecording(maxMs = 8000) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const finished = new Promise((res) => {
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      res(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }));
    };
  });
  rec.start();
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), maxMs);
  return {
    stop() { clearTimeout(timer); if (rec.state === 'recording') rec.stop(); return finished; },
    finished,
  };
}

/** 가족 목소리 묶음(voice-pack/pack.json) 불러오기.
 * - 다듬어서(잡음·공백·크기) 넣는다.
 * - 비어 있는 칸, 또는 예전 묶음에서 넣은 칸(묶음 version 이 바뀌면 새로)에만. 부모가 앱에서 직접 녹음한 칸은 건드리지 않음 */
const PACK_LS = 'routine-voice-pack';
export function markUserClip(key) {
  const m = JSON.parse(localStorage.getItem(PACK_LS) || '{"version":0,"keys":[]}');
  m.keys = m.keys.filter((k) => k !== key);
  localStorage.setItem(PACK_LS, JSON.stringify(m));
}
export async function importVoicePack(state) {
  let pack;
  try {
    const res = await fetch('voice-pack/pack.json', { cache: 'no-store' });
    if (!res.ok) return null;
    pack = await res.json();
  } catch { return null; }
  const meta = JSON.parse(localStorage.getItem(PACK_LS) || '{"version":0,"keys":[]}');
  const fromPack = new Set(meta.keys);
  const renew = (pack.version || 1) !== meta.version;
  const have = new Set(await listClipKeys());
  const added = [];
  for (const c of pack.clips || []) {
    let keys = [];
    if (c.key) keys = [c.key];
    else if (c.taskLabel) keys = state.routines.flatMap((r) => r.tasks).filter((t) => t.label === c.taskLabel).map((t) => KEY.task(t.id));
    else if (c.task) keys = state.routines.flatMap((r) => r.tasks).filter((t) => t.label.includes(c.task)).map((t) => KEY.task(t.id));
    else if (c.call) keys = state.kids.filter((k) => k.name.includes(c.call)).map((k) => KEY.call(k.id));
    // 기록이 없던 예전 판(version 0)에서 넣은 칸도 새 묶음으로 바꿈
    keys = keys.filter((k) => !have.has(k) || (renew && (fromPack.has(k) || meta.version === 0)));
    if (!keys.length) continue;
    try {
      const raw = await (await fetch(`voice-pack/${encodeURIComponent(c.file)}`)).blob();
      const blob = await cleanBlob(raw, { firstOnly: c.cut === 'first' });
      if (!blob) continue;
      for (const k of keys) { await putClip(k, blob); have.add(k); fromPack.add(k); added.push(k); }
    } catch { /* 한 파일 실패는 건너뜀 */ }
  }
  localStorage.setItem(PACK_LS, JSON.stringify({ version: pack.version || 1, keys: [...fromPack] }));
  return { kidName: pack.kidName, added };
}

/** 저장소가 지워지지 않게 요청 (설치한 PWA 면 보통 허용) */
export function persist() {
  navigator.storage?.persist?.().catch(() => {});
}
