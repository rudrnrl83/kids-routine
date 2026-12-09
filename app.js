// 화면 — 상태(state)는 localStorage, 녹음은 IndexedDB(voice.js).
import * as L from './logic.js';
import * as S from './sound.js';
import * as V from './voice.js';
import * as T from './tour.js';

const LS_KEY = 'routine-app-state';
const $app = document.getElementById('app');

// ---------- 저장 ----------
function load() {
  try { return L.migrate(JSON.parse(localStorage.getItem(LS_KEY))); } catch { return L.defaultState(); }
}
let state = load();
function save() {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
  applySettings();
}
function applySettings() {
  S.setEnabled(state.settings.sound);
  V.configure({ voice: state.settings.voice, speechRate: Number(state.settings.speechRate) || 0.95 });
}
applySettings();

// ---------- 화면 상태 ----------
const ui = {
  screen: 'start', // start | home | run | done | lock | parent
  routineId: null,
  kidId: null,
  taskId: null, // 지금 보고 있는 할 일
  parentTab: 'kids',
  editRoutineId: null,
  lock: null, // { a, b, input }
  timer: null, // { taskId, end, total, handle }
  lastSticker: null,
  busy: false, // 체크 연출 중 중복 누름 막기
  clips: new Set(),
  recording: null, // { key, rec }
};

const now = () => new Date();
const today = () => L.dayKey(now(), state.settings.resetHour);
const routineById = (id) => state.routines.find((r) => r.id === id);
const kidById = (id) => state.kids.find((k) => k.id === id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function selectedRoutine() {
  let r = routineById(ui.routineId);
  if (!r || !r.enabled) r = L.currentRoutine(state.routines, now());
  ui.routineId = r?.id;
  return r;
}

// ---------- 말 ----------
function sayTask(kid, task) {
  if (!task || !kid) return Promise.resolve();
  // 할 일 녹음이 있으면 그것만, 없으면 "이름 부르기 녹음 + 기기 음성"
  return V.listClipKeys().then((keys) => {
    const has = new Set(keys);
    if (has.has(V.KEY.task(task.id))) return V.say(V.KEY.task(task.id));
    if (has.has(V.KEY.call(kid.id))) return V.sayParts([{ key: V.KEY.call(kid.id) }, { text: `이번엔 ${task.label}!` }]);
    return V.speakTTS(`${L.vocative(kid.name)}, 이번엔 ${task.label}!`);
  });
}

async function sayPraise() {
  const text = pick(L.PRAISES);
  guideSays(text, true);
  const keys = new Set(await V.listClipKeys());
  const recorded = V.PRAISE_SLOTS.map(V.KEY.praise).filter((k) => keys.has(k));
  if (recorded.length) return V.say(pick(recorded));
  return V.say(null, text);
}

/** 안내 친구 말풍선 바꾸기 (jump: 신나서 뛰기) */
function guideSays(text, jump = false) {
  const b = document.getElementById('bubble');
  const f = document.getElementById('guideFace');
  if (b) { b.textContent = text; b.classList.remove('new'); void b.offsetWidth; b.classList.add('new'); }
  if (f && jump) { f.classList.remove('jump'); void f.offsetWidth; f.classList.add('jump'); }
}

function sayFinish(kid, routine) {
  V.sayParts([
    { key: V.KEY.call(kid.id), text: L.vocative(kid.name) },
    { key: V.KEY.finish, text: `${routine.name} 다 끝! 정말 최고야!` },
  ]);
}

// ---------- 전체 화면 ----------
// 홈 화면 앱으로 열면 처음부터 전체 화면. 브라우저 탭이면 '시작하기'를 누를 때 전체 화면으로 (주소창 숨김)
const isStandalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
function goFullscreen() {
  if (isStandalone() || document.fullscreenElement) return;
  const el = document.documentElement;
  (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
}
// 전체 화면이 풀렸으면(뒤로 가기 등) 다음에 아이가 화면을 누를 때 다시 전체 화면
// 부모가 '전체 화면 끄기'를 눌렀으면 다시 켜지 않음 (다음 '시작하기' 때 다시 켜짐)
document.addEventListener('click', () => { if (!ui.noFullscreen && !['start', 'parent', 'lock'].includes(ui.screen) && !document.fullscreenElement) goFullscreen(); }, true);

// ---------- 화면 켜 두기 ----------
let wakeLock = null;
// 앱이 열려 있는 동안 화면이 꺼지지 않게 (Screen Wake Lock). 브라우저가 풀면(다른 앱 갔다 오기 등) 다시 켠다
async function keepAwake() {
  if (!state.settings.keepAwake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { setTimeout(keepAwake, 1000); });
  } catch { /* 지원 안 함 또는 거절 */ }
}
const awakeStatus = () => (!('wakeLock' in navigator) ? '이 브라우저는 지원하지 않아요 — 기기 설정에서 화면 꺼짐 시간을 길게 해 주세요'
  : wakeLock && !wakeLock.released ? '✅ 지금 화면이 꺼지지 않게 하고 있어요' : '아직 꺼져 있어요 (시작하기를 누르면 켜져요)');
// 화면을 누를 때마다 풀려 있으면 다시 켜기
document.addEventListener('click', () => keepAwake(), true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

// 할 일 그림마다 어울리는 움직임 (양치는 쓱싹, 비누는 문지르기 …). 없으면 둥실.
const MOTION = {
  '🪥': 'm-brush', '🧼': 'm-rub', '🧴': 'm-rub', '🖐️': 'm-wave', '💧': 'm-drip', '🚿': 'm-drip', '🛁': 'm-shake',
  '🛏️': 'm-squish', '😴': 'm-breathe', '🌙': 'm-rock', '🚽': 'm-hop', '🍚': 'm-nod', '🥛': 'm-tilt', '🍎': 'm-spin',
  '👕': 'm-swing', '👚': 'm-swing', '👖': 'm-swing', '🧦': 'm-swing', '🧥': 'm-swing', '🧢': 'm-tilt', '👟': 'm-hop',
  '🎒': 'm-hop', '🧸': 'm-dance', '📖': 'm-flip', '✏️': 'm-wiggle', '🎵': 'm-dance', '💊': 'm-hop', '💇': 'm-wiggle',
  '🙆': 'm-stretch', '🗑️': 'm-hop', '🪴': 'm-rock', '🐟': 'm-swim',
};
const motionOf = (icon) => MOTION[icon] || 'm-bob';

// 움직이는 이모지 (Google Noto Emoji Animation, CC BY 4.0) — 있는 것만 그림으로, 없으면 글자 이모지
const ANIMATED = new Set(('1f34e 1f9e6 1f45f 1f634 1f4a7 1f41f 1f43b 1f98a 1f43c 1f981 1f438 1f427 1f984 2b50 1f308 1f996 '
  + '1f680 1f433 1f353 1f388 1f369 1f41e 1f98b 1f419 1f31f 1f425 1f305 1f3e0 1f381 2728 1f682 1f3c1 1f389 1f44d 1f600').split(' '));
const cpOf = (e) => [...e].map((c) => c.codePointAt(0)).filter((c) => c !== 0xfe0f).map((c) => c.toString(16)).join('_');
/** 이모지 그리기: 움직이는 그림이 있으면 <img>, 없으면 글자 + CSS 움직임(cls) */
function emo(e, cls = '') {
  const cp = cpOf(e);
  if (ANIMATED.has(cp)) return `<img class="emo" src="emoji/${cp}.avif" alt="${e}" draggable="false" onerror="this.replaceWith(document.createTextNode('${e}'))">`;
  return cls ? `<span class="anim ${cls}">${e}</span>` : e;
}

/** 아이 얼굴: 사진이 있으면 동그란 사진 + 모서리에 동물 아이콘, 없으면 동물 아이콘만 */
function kidFace(k, cls = '') {
  if (!k.photo) return emo(k.avatar, cls);
  return `<span class="face ${cls}"><img class="photo" src="${k.photo}" alt="${esc(k.name)}" draggable="false"><span class="badge">${emo(k.avatar)}</span></span>`;
}
function photoButtons(k) {
  return `<label class="add photo-btn">📷 ${k.photo ? '사진 바꾸기' : '사진 넣기'}<input type="file" accept="image/*" data-chg="kidPhoto" data-id="${k.id}" hidden></label>
    ${k.photo ? `<button class="mini danger" data-act="kidPhotoDel" data-id="${k.id}" aria-label="사진 빼기">🗑</button>` : ''}`;
}

/** 사진을 가운데 정사각형으로 잘라 작게 (기기 안에만 저장) */
function shrinkPhoto(file, size = 320) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = size;
      c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 읽을 수 없어요')); };
    img.src = url;
  });
}

// ---------- 그리기 ----------
function render() {
  const r = selectedRoutine();
  document.body.style.setProperty('--rc', r?.color || '#ffb347');
  const fn = { setup: viewSetup, start: viewStart, home: viewHome, run: viewRun, done: viewDone, lock: viewLock, parent: viewParent }[ui.screen];
  $app.innerHTML = fn();
  if (ui.screen === 'parent' && ui.parentTab === 'voice') refreshClips();
  if (ui.screen === 'done') confetti();
}

function viewStart() {
  return `
  <div class="start">
    <div class="start-icons">${['🌅', '🪥', '🎒', '🌙'].map((e, i) => `<span class="anim m-hop" style="animation-delay:${i * 0.25}s">${e}</span>`).join('')}</div>
    <h1>우리 아이 루틴</h1>
    <button class="big-btn" data-act="start">▶ 시작하기</button>
    <p class="hint">처음 한 번 눌러야 소리가 나와요</p>
  </div>`;
}

// 처음: 아이 이름·얼굴 등록 (어른이 함께)
function viewSetup() {
  const k = state.kids.find((x) => !x.name) || state.kids[0];
  const picks = L.AVATARS.map((a) => `<button class="pick big ${a === k.avatar ? 'on' : ''}" data-act="setupAvatar" data-v="${a}">${emo(a)}</button>`).join('');
  return `
  <div class="setup">
    <h1>아이 이름을 알려 주세요</h1>
    <input class="setup-name" id="setupName" value="${esc(k.name)}" placeholder="예: 하늘" maxlength="10" autocomplete="off">
    <p class="hint">화면과 목소리에서 "${esc(L.vocative(k.name || '하늘'))}!" 하고 불러 줘요</p>
    <div class="setup-face">${kidFace(k)}</div>
    <div class="prow center">${photoButtons(k)}</div>
    <p class="hint">사진은 이 태블릿 안에만 저장돼요. 동물 친구도 골라 주세요.</p>
    <div class="picks">${picks}</div>
    <button class="big-btn" data-act="setupDone">좋아요 ▶</button>
  </div>`;
}

function clockText() {
  const d = now();
  const h = d.getHours();
  return `${h < 12 ? '오전' : '오후'} ${((h + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function viewHome() {
  const r = selectedRoutine();
  const day = today();
  const tabs = state.routines.filter((x) => x.enabled).map((x) => `
    <button class="rtab ${x.id === r.id ? 'on' : ''}" style="--c:${x.color}" data-act="routine" data-id="${x.id}">
      <span class="rtab-icon">${x.id === r.id ? emo(x.icon, 'm-wiggle') : x.icon}</span><span class="rtab-name">${esc(x.name)}</span><span class="rtab-time">${esc(x.time)}</span>
    </button>`).join('');
  const kids = state.kids.map((k) => {
    const p = L.progressOf(state, day, k.id, r);
    const fin = p.total > 0 && p.done === p.total;
    const dots = r.tasks.map((t) => `<span class="dot ${L.doneList(state, day, k.id, r.id).includes(t.id) ? 'on' : ''}">${t.icon}</span>`).join('');
    return `
    <button class="kid ${fin ? 'fin' : ''}" data-act="kid" data-id="${k.id}">
      <span class="kid-avatar">${kidFace(k, fin ? 'm-hop' : 'm-wiggle-slow')}</span>
      <span class="kid-name">${esc(k.name)}</span>
      <span class="kid-dots">${dots}</span>
      <span class="kid-count">${fin ? '✅ 다 했어요!' : `${p.done} / ${p.total}`}</span>
    </button>`;
  }).join('');
  return `
  <div class="home">
    <header class="top">
      <div class="clock" id="clock">${clockText()}</div>
      <div class="home-title">${emo(r.icon)} ${esc(r.name)}</div>
      <button class="gear" data-act="lock" aria-label="부모 설정">⚙️</button>
    </header>
    <nav class="rtabs">${tabs}</nav>
    <section class="kids">${kids}</section>
  </div>`;
}

function viewRun() {
  const r = selectedRoutine();
  const kid = kidById(ui.kidId);
  const day = today();
  const done = L.doneList(state, day, kid.id, r.id);
  const task = r.tasks.find((t) => t.id === ui.taskId) || L.nextTask(state, day, kid.id, r) || r.tasks[0];
  ui.taskId = task?.id;
  const train = r.tasks.map((t) => `
    <button class="car ${done.includes(t.id) ? 'done' : ''} ${t.id === task?.id ? 'cur' : ''}" data-act="focus" data-id="${t.id}" aria-label="${esc(t.label)}">
      <span>${t.icon}</span>${done.includes(t.id) ? '<i class="ok">✔</i>' : ''}
    </button>`).join('<span class="link"></span>');
  if (!task) return `<div class="run"><p>할 일이 없어요. 부모 설정에서 넣어 주세요.</p><button class="big-btn" data-act="home">🏠</button></div>`;
  const isDone = done.includes(task.id);
  const timerOn = ui.timer && ui.timer.taskId === task.id;
  return `
  <div class="run">
    <header class="top">
      <button class="home-btn" data-act="home" aria-label="처음으로">🏠</button>
      <div class="who"><span class="who-face">${kidFace(kid)}</span> ${esc(kid.name)} · ${r.icon} ${esc(r.name)}</div>
      <div class="count">${done.length} / ${r.tasks.length}</div>
    </header>
    <nav class="train">🚂<span class="link"></span>${train}<span class="link"></span>🏁</nav>
    <main class="card ${isDone ? 'is-done' : ''}" id="card">
      <div class="guide"><span class="guide-face" id="guideFace">${emo('🐥')}</span><span class="bubble" id="bubble">${esc(isDone ? '이건 벌써 했어!' : `${L.vocative(kid.name)}, 이번엔 ${task.label}!`)}</span></div>
      <div class="card-icon" data-act="say">${emo(task.icon, isDone ? 'm-bob' : motionOf(task.icon))}</div>
      <div class="card-label">${esc(task.label)}</div>
      <div class="card-tools">
        <button class="tool" data-act="say" aria-label="다시 듣기">🔊</button>
        ${task.minutes > 0 ? `<button class="tool timer-btn" data-act="timer" aria-label="타이머">
          <svg viewBox="0 0 100 100" class="ring"><circle cx="50" cy="50" r="42" class="ring-bg"/><circle cx="50" cy="50" r="42" class="ring-fg" id="ringfg" style="stroke-dashoffset:${timerOn ? '' : 0}"/></svg>
          <span class="ring-txt" id="ringtxt">${timerOn ? '' : `${task.minutes}분`}</span></button>` : ''}
      </div>
      ${isDone
        ? `<button class="undo-btn" data-act="toggle" aria-label="아직 안 했어요">↩️</button>`
        : `<button class="done-btn" data-act="toggle" aria-label="다 했어요"><span class="check-mark">✔</span><span class="done-txt">다 했어요!</span></button>`}
    </main>
  </div>`;
}

function viewDone() {
  const r = selectedRoutine();
  const kid = kidById(ui.kidId);
  const rw = L.rewardOf(state, kid.id);
  const cnt = L.rewardCount(state, kid.id);
  const sticker = ui.lastSticker?.emoji || '⭐';
  return `
  <div class="done">
    <canvas id="confetti"></canvas>
    <div class="sticker-pop">${emo(sticker, 'm-dance')}</div>
    <h1>${esc(kid.name)} ${esc(r.name)} 끝!</h1>
    <p class="done-sub">${ui.lastSticker ? '스티커를 받았어요!' : '오늘은 벌써 스티커를 받았어요'}</p>
    ${rewardSlots(kid.id)}
    <button class="big-btn" data-act="home" aria-label="처음으로">🏠</button>
  </div>`;
}

/** 글씨 몰라도 보이게: 보상까지 칸을 스티커로 채워 보여 준다 (칸이 많으면 최대 20칸) */
function rewardSlots(kidId) {
  const rw = L.rewardOf(state, kidId);
  const st = (state.stickers[kidId] || []).slice(rw.claimed);
  const n = Math.min(rw.goal, 20);
  const slots = Array.from({ length: n }, (_, i) => `<span class="slot ${st[i] ? 'on' : ''} ${i === st.length - 1 && ui.lastSticker ? 'newest' : ''}">${st[i] ? emo(st[i].emoji) : ''}</span>`).join('');
  return `<div class="slots">${slots}<span class="slot gift ${st.length >= rw.goal ? 'open' : ''}">${emo('🎁')}</span></div>`;
}

function viewLock() {
  const { a, b, input } = ui.lock;
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, '←', 0, '확인'].map((k) => `<button class="key" data-act="key" data-k="${k}">${k}</button>`).join('');
  return `
  <div class="lock">
    <h2>어른만 들어가요</h2>
    <div class="q">${a} × ${b} = <span class="ans">${esc(input) || '?'}</span></div>
    <div class="keypad">${keys}</div>
    <button class="text-btn" data-act="home">닫기</button>
  </div>`;
}

// ---------- 부모 화면 ----------
const PTABS = [['kids', '👧 아이'], ['routines', '📋 루틴'], ['voice', '🎙️ 목소리'], ['board', '🗓️ 스티커 판'], ['settings', '⚙️ 설정']];

function viewParent() {
  const tabs = PTABS.map(([id, label]) => `<button class="ptab ${ui.parentTab === id ? 'on' : ''}" data-act="ptab" data-id="${id}">${label}</button>`).join('');
  const body = { kids: pKids, routines: pRoutines, voice: pVoice, board: pBoard, settings: pSettings }[ui.parentTab]();
  return `
  <div class="parent">
    <header class="ptop"><nav class="ptabs">${tabs}</nav><button class="close" data-act="home">✕ 닫기</button></header>
    <div class="pbody">${body}</div>
  </div>`;
}

function avatarPicker(kid) {
  return L.AVATARS.map((a) => `<button class="pick ${a === kid.avatar ? 'on' : ''}" data-act="kidAvatar" data-id="${kid.id}" data-v="${a}">${a}</button>`).join('');
}

function pKids() {
  const rows = state.kids.map((k) => `
    <div class="prow col">
      <div class="prow">
        <span class="big-emoji">${kidFace(k)}</span>
        <input class="inp" value="${esc(k.name)}" data-chg="kidName" data-id="${k.id}" maxlength="10" aria-label="이름">
        ${state.kids.length > 1 ? `<button class="danger" data-act="kidDel" data-id="${k.id}">삭제</button>` : ''}
      </div>
      <div class="prow">${photoButtons(k)}</div>
      <div class="picks">${avatarPicker(k)}</div>
    </div>`).join('');
  return `<h3>아이</h3><p class="hint">형제가 있으면 추가해서 한 화면에서 같이 써요.</p>${rows}
    <button class="add" data-act="kidAdd">＋ 아이 추가</button>`;
}

function pRoutines() {
  const r = routineById(ui.editRoutineId) || state.routines[0];
  ui.editRoutineId = r.id;
  const chips = state.routines.map((x) => `<button class="chip ${x.id === r.id ? 'on' : ''}" data-act="editRoutine" data-id="${x.id}">${x.icon} ${esc(x.name)}</button>`).join('');
  const iconOpts = (cur) => [...new Set([cur, ...L.TASK_ICONS])].map((i) => `<option ${i === cur ? 'selected' : ''}>${i}</option>`).join('');
  const tasks = r.tasks.map((t, i) => `
    <div class="trow">
      <select class="icon-sel" data-chg="taskIcon" data-id="${t.id}" aria-label="그림">${iconOpts(t.icon)}</select>
      <input class="inp" value="${esc(t.label)}" data-chg="taskLabel" data-id="${t.id}" maxlength="14" aria-label="할 일">
      <label class="mins">⏱️<input type="number" min="0" max="30" value="${t.minutes || 0}" data-chg="taskMin" data-id="${t.id}">분</label>
      <button class="mini" data-act="taskUp" data-i="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
      <button class="mini" data-act="taskDown" data-i="${i}" ${i === r.tasks.length - 1 ? 'disabled' : ''}>▼</button>
      <button class="mini danger" data-act="taskDel" data-id="${t.id}">🗑</button>
    </div>`).join('');
  return `
    <div class="chips">${chips}<button class="chip add-chip" data-act="routineAdd">＋ 새 루틴</button></div>
    <div class="form">
      <label>켜기 <input type="checkbox" ${r.enabled ? 'checked' : ''} data-chg="rEnabled"></label>
      <label>이름 <input class="inp" value="${esc(r.name)}" data-chg="rName" maxlength="10"></label>
      <label>그림 <input class="inp short" value="${esc(r.icon)}" data-chg="rIcon" maxlength="4"></label>
      <label>시작 시각 <input type="time" value="${esc(r.time)}" data-chg="rTime"></label>
      <label class="wide">알림 말 <input class="inp" value="${esc(r.announce)}" data-chg="rAnnounce" maxlength="30"></label>
    </div>
    <p class="hint">시작 시각이 되면 화면이 소리로 알려 줘요 (앱이 켜져 있을 때).</p>
    <h3>할 일 (${r.tasks.length})</h3>
    ${tasks}
    <button class="add" data-act="taskAdd">＋ 할 일 추가</button>
    ${state.routines.length > 1 ? `<p><button class="danger" data-act="routineDel">이 루틴 지우기</button></p>` : ''}`;
}

function voiceRow(key, title, example) {
  const has = ui.clips.has(key);
  const rec = ui.recording?.key === key;
  return `
    <div class="vrow ${has ? 'has' : ''}">
      <div class="vtitle">${title}<span class="hint">${example}</span></div>
      ${rec
        ? `<button class="rec on" data-act="recStop">■ 멈추기</button>`
        : `<button class="rec" data-act="recStart" data-key="${key}">● 녹음</button>`}
      <label class="mini file" title="휴대폰 등에서 녹음한 파일 넣기">📁<input type="file" accept="audio/*" data-chg="clipFile" data-key="${key}" hidden></label>
      <button class="mini" data-act="clipPlay" data-key="${key}" ${has ? '' : 'disabled'}>▶</button>
      <button class="mini danger" data-act="clipDel" data-key="${key}" ${has ? '' : 'disabled'}>🗑</button>
    </div>`;
}

function pVoice() {
  if (!V.recorderSupported()) return `<p>이 브라우저는 녹음을 지원하지 않아요. 크롬에서 열어 주세요.</p>`;
  const call = state.kids.map((k) => voiceRow(V.KEY.call(k.id), `${k.avatar} ${esc(k.name)} 부르기`, `예: "${esc(L.vocative(k.name))}!"`)).join('');
  const praise = V.PRAISE_SLOTS.map((n) => voiceRow(V.KEY.praise(n), `칭찬 ${n}`, ['예: "잘했어!"', '예: "우와 최고야!"', '예: "멋지다 우리 아기!"'][n - 1])).join('');
  const ann = state.routines.filter((r) => r.enabled).map((r) => voiceRow(V.KEY.announce(r.id), `${r.icon} ${esc(r.name)} 알림`, `예: "${esc(r.announce)}"`)).join('');
  const tasks = state.routines.filter((r) => r.enabled).map((r) => `<h4>${r.icon} ${esc(r.name)}</h4>` +
    r.tasks.map((t) => voiceRow(V.KEY.task(t.id), `${t.icon} ${esc(t.label)}`, `예: "이제 ${esc(t.label)}!"`)).join('')).join('');
  return `
    <p class="hint">몇 마디만 녹음하면 돼요. 녹음이 있으면 엄마·아빠 목소리, 없으면 기기 목소리가 나와요.<br>
    할 일 이름은 기기 목소리가 말해요: <b>"(엄마 목소리) 민준아!" → "(기기) 이번엔 세수하기!"</b> · 한 번에 최대 8초</p>
    <h3>꼭 해 볼 녹음</h3>${call}${praise}
    ${voiceRow(V.KEY.finish, '다 끝냈을 때', '예: "다 했네! 정말 최고야!"')}
    ${ann}
    <h3>그 밖의 말</h3>
    ${voiceRow('timerStart', '⏱️ 타이머 시작', '예: "이만큼 해 보자!"')}${voiceRow('timerEnd', '⏰ 타이머 끝', '예: "시간 다 됐어!"')}${voiceRow('allDone', '✅ 이미 다 했을 때', '예: "벌써 다 했네!"')}${voiceRow('hello', '👋 처음 인사', '예: "반가워! 같이 해 보자!"')}
    <h3>처음 안내 (아이가 처음 루틴을 열 때 한 번)</h3>
    ${voiceRow('tutLook', '👀 할 일 그림', '예: "이번에 할 일은 이 그림이야!"')}${voiceRow('tutAgain', '🔊 다시 듣기', '예: "다시 듣고 싶으면 여기를 눌러!"')}${voiceRow('tutTimer', '⏱️ 시계', '예: "시계가 다 돌 때까지 해 보자!"')}${voiceRow('tutDone', '✔ 다 했어요', '예: "다 하면 여기를 눌러! 한번 눌러 볼까?"')}
    <details><summary>할 일마다 녹음 (선택)</summary><p class="hint">녹음한 할 일은 기기 목소리 대신 이 녹음만 나와요.</p>${tasks}</details>`;
}

function pBoard() {
  const days = L.recentDays(now(), 7, state.settings.resetHour);
  const wd = ['일', '월', '화', '수', '목', '금', '토'];
  const head = days.map((d) => { const dt = new Date(`${d}T12:00:00`); return `<th>${dt.getMonth() + 1}/${dt.getDate()}<br>${wd[dt.getDay()]}</th>`; }).join('');
  const rs = state.routines.filter((r) => r.enabled);
  return state.kids.map((k) => {
    const st = state.stickers[k.id] || [];
    const rows = rs.map((r) => `<tr><td class="rname">${r.icon}</td>${days.map((d) => {
      const s = st.find((x) => x.day === d && x.routineId === r.id);
      return `<td class="cell">${s ? s.emoji : '<span class="empty"></span>'}</td>`;
    }).join('')}</tr>`).join('');
    const rw = L.rewardOf(state, k.id);
    const cnt = L.rewardCount(state, k.id);
    return `
    <div class="board">
      <h3>${k.avatar} ${esc(k.name)} · 지금까지 스티커 ${st.length}개</h3>
      <table><tr><th></th>${head}</tr>${rows}</table>
      <div class="form">
        <label>보상까지 <input type="number" min="1" max="100" value="${rw.goal}" data-chg="rwGoal" data-id="${k.id}"> 개</label>
        <label class="wide">보상 <input class="inp" value="${esc(rw.text)}" placeholder="예: 주말에 공원 가기" data-chg="rwText" data-id="${k.id}" maxlength="20"></label>
      </div>
      <div class="reward-bar"><div style="width:${Math.min(100, (cnt / Math.max(1, rw.goal)) * 100)}%"></div><span>🎁 ${cnt} / ${rw.goal}</span></div>
      ${cnt >= rw.goal ? `<button class="add" data-act="rwClaim" data-id="${k.id}">🎁 보상 줬어요 (스티커 ${rw.goal}개 쓰기)</button>` : ''}
      <p class="hint">오늘 진행 되돌리기 — 체크와 오늘 받은 스티커를 지우고 처음부터 다시 해요 (시험해 본 뒤에 쓰세요)</p>
      <div class="prow">${rs.map((r) => { const pr = L.progressOf(state, today(), k.id, r); return `<button class="danger" data-act="resetDay" data-id="${k.id}" data-rid="${r.id}" ${pr.done ? '' : 'disabled'}>${r.icon} ${esc(r.name)} ${pr.done}/${pr.total} ↺</button>`; }).join('')}</div>
    </div>`;
  }).join('');
}

function pSettings() {
  const s = state.settings;
  return `
    <div class="form col">
      <label>효과음 <input type="checkbox" ${s.sound ? 'checked' : ''} data-chg="sSound"></label>
      <label>목소리 <input type="checkbox" ${s.voice ? 'checked' : ''} data-chg="sVoice"></label>
      <label>기기 목소리 빠르기 <input type="range" min="0.6" max="1.3" step="0.05" value="${s.speechRate}" data-chg="sRate"></label>
      <button class="add" data-act="testVoice">🔊 목소리 들어 보기</button>
      ${V.hasKoreanVoice() ? '' : '<p class="warn">이 기기 안에 한국어 음성이 없어요. 녹음이 없는 말은 소리가 나지 않아요. 안드로이드: 설정 → 텍스트 음성 변환에서 한국어 설치 / 아이패드: 설정 → 손쉬운 사용 → 읽기 및 말하기 → 음성 → 한국어</p>'}
      <label>알림 말 되풀이 <select data-chg="sRepeat">${[[0, '안 함'], [5, '5초마다'], [10, '10초마다'], [20, '20초마다'], [30, '30초마다'], [60, '1분마다'], [120, '2분마다']].map(([v, t]) => `<option value="${v}" ${v === s.announceEverySec ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <p class="hint">정한 시각이 되거나 첫 화면에서 루틴(등원 준비·잠자기 전)을 누르면 "등원 준비할 시간이야!" 같은 알림이 크게 뜨고, 아이가 '시작!'을 누를 때까지 그 말을 다시 해요 (최대 15분). 앱이 켜져 있어야 해요.</p>
      <button class="add" data-act="testAnnounce">🔔 알림 미리 들어 보기</button>
      <label>타이머 자동 시작 <input type="checkbox" ${s.timerAuto ? 'checked' : ''} data-chg="sTimerAuto"></label>
      <p class="hint">켜면: 시간을 정한 할 일(예: 양치 2분)로 넘어가면 말이 끝난 뒤 타이머가 저절로 돌아요. 끄면: 아이가 ⏱️ 시계를 눌러야 시작해요. 시계를 다시 누르면 멈춰요.</p>
      <label>화면 켜 두기 <input type="checkbox" ${s.keepAwake ? 'checked' : ''} data-chg="sAwake"></label>
      <p class="hint">${awakeStatus()}</p>
      <label>하루가 바뀌는 시각 <select data-chg="sReset">${[0, 1, 2, 3, 4, 5, 6].map((h) => `<option value="${h}" ${h === s.resetHour ? 'selected' : ''}>새벽 ${h}시</option>`).join('')}</select></label>
      ${document.fullscreenElement
        ? '<button class="add" data-act="fullscreenOff">⛶ 전체 화면 끄기 (주소창 보이기)</button>'
        : '<button class="add" data-act="fullscreen">⛶ 전체 화면 켜기</button>'}
      <p class="hint">홈 화면 아이콘으로 연 앱은 늘 전체 화면이에요. 나가려면 화면 아래(또는 위)에서 쓸어 올린 뒤 뒤로 가기/홈 버튼을 눌러요.</p>
    </div>
    <h3>태블릿에서 앱처럼 쓰기</h3>
    <ol class="hint">
      <li><b>안드로이드(크롬)</b>: 메뉴(⋮) → <b>홈 화면에 추가</b>. 아이가 다른 앱으로 못 가게 하려면 설정 → 보안 → <b>앱 고정</b> 켜기 → 최근 앱 화면에서 이 앱 아이콘 → 고정.</li>
      <li><b>아이패드(사파리)</b>: 공유 버튼(□↑) → <b>홈 화면에 추가</b>. 다른 앱으로 못 가게 하려면 설정 → 손쉬운 사용 → <b>사용법 유도</b> 켜기 → 앱에서 옆 버튼(또는 홈 버튼) 세 번 누르기.</li>
      <li>시각 알림을 받으려면 앱을 켜 둔 채 충전기에 꽂아 두세요.</li>
    </ol>
    <h3>처음 안내</h3>
    <div class="prow">
      <button class="add" data-act="tourParent">📖 부모 안내 다시 보기</button>
      <button class="add" data-act="notesAgain">✨ 바뀐 점 보기</button>
      <button class="add" data-act="tourKidAgain">🐥 아이 안내 다시 하기</button>
    </div>
    <p class="hint">아이 안내는 다음에 루틴 화면을 열 때 한 번 나와요. 🐥가 말하고 👆 손가락이 버튼을 가리켜요.</p>
    <h3>다른 기기로 옮기기 (백업)</h3>
    <p class="hint">이름·사진·루틴·스티커·녹음한 목소리를 파일 하나로 내보내고, 다른 기기에서 불러와요. 파일에는 아이 사진과 목소리가 들어 있으니 가족끼리만 주고받으세요.</p>
    <div class="prow">
      <button class="add" data-act="backupExport">📤 백업 파일 내보내기</button>
      <label class="add photo-btn">📥 백업 파일 불러오기<input type="file" accept=".json,application/json" data-chg="backupImport" hidden></label>
    </div>
    <h3>기록</h3>
    <button class="danger" data-act="wipe">모든 기록과 설정 지우기</button>
    <h3>개인정보 안내</h3>
    <div class="hint">
      <p>이 앱은 아이 이름, 사진, 녹음한 목소리, 스티커 기록을 <b>이 기기의 브라우저 안에만</b> 저장합니다. 만든 사람의 서버로 보내지 않고, 광고·분석·추적 도구가 없으며, 계정도 만들지 않습니다.</p>
      <p>마이크는 부모 화면에서 "녹음"을 누를 때만 씁니다. 기기 목소리는 기기 안 음성만 씁니다.</p>
      <p>브라우저 데이터를 지우거나 아래 "모든 기록과 설정 지우기"를 누르면 모두 지워집니다. 다른 기기로는 옮겨지지 않습니다.</p>
    </div>
    <h3>만든 곳 · 라이선스</h3>
    <div class="hint licenses">
      <p>글꼴 <b>Jua</b> — Copyright 2018 The Jua Project Authors. SIL Open Font License 1.1 · <a href="LICENSES/Jua-OFL.txt" target="_blank">전문 보기</a></p>
      ${LICENSE_NOTES.join('')}
      <p>효과음은 앱 안에서 직접 합성, 그림은 기기 이모지를 씁니다.</p>
    </div>`;
}

// 가족 목소리 묶음: 처음 이름 칸에 미리 채우고, 비어 있는 녹음 칸에 넣는다
async function prefillName() {
  try {
    const p = await (await fetch('voice-pack/pack.json', { cache: 'no-store' })).json();
    const el = document.getElementById('setupName');
    if (el && !el.value && p.kidName) el.value = p.kidName;
    const k = state.kids.find((x) => !x.name);
    if (k && p.kid && applyPackKid(k, p.kid)) { save(); render(); const e2 = document.getElementById('setupName'); if (e2) e2.value = p.kidName || ''; }
  } catch { /* 묶음 없음 */ }
}
// 묶음에 든 아이 사진·동물 아이콘을, 사진이 아직 없는 아이에게만 넣는다
function applyPackKid(k, pk) {
  if (!pk?.photo || k.photo) return false;
  k.photo = pk.photo; if (pk.avatar) k.avatar = pk.avatar; return true;
}
async function loadPack() {
  try {
    const p = await (await fetch('voice-pack/pack.json', { cache: 'no-store' })).json();
    const k = p.kid && state.kids.find((x) => x.name === p.kid.name);
    if (k && applyPackKid(k, p.kid)) { save(); render(); }
  } catch { /* 묶음 없음 */ }
  const r = await V.importVoicePack(state);
  if (r?.added.length) console.info('[voice-pack] 넣음', r.added);
  if (ui.screen === 'parent' && ui.parentTab === 'voice') refreshClips();
}

// ---------- 업데이트 공지 ----------
// 기능을 바꿔 공개할 때마다 맨 위에 한 줄 묶음을 더한다 (짧게, 부모가 읽는 말)
const NOTES = [
  { v: '2026.12.09', items: [
    '첫 화면에서 루틴(등원 준비·잠자기 전)을 누르면 "등원 준비할 시간이야!" 화면이 크게 떠요',
    '알림 말 되풀이: 아이가 "시작!"을 누를 때까지 5초~2분마다 다시 말해요 (설정에서 고르기)',
    '설정에 "🔔 알림 미리 들어 보기" 버튼',
    '처음 쓰는 분을 위한 안내(부모 카드, 아이 손가락 안내)',
    '업데이트되면 이렇게 바뀐 점을 알려 드려요',
  ] },
];
const NOTES_LS = 'routine-notes-seen';
function showNotes(list = NOTES.filter((n) => n.v > (localStorage.getItem(NOTES_LS) || ''))) {
  if (!list.length) return;
  const body = list.slice(0, 3).map((n) => `<div class="note-v">${n.v}</div><ul class="note-list">${n.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('');
  T.parentTour([{ emoji: '✨', title: '새로 바뀐 점', body }], () => localStorage.setItem(NOTES_LS, NOTES[0].v), { doneLabel: '확인', skip: false });
}
const markNotesSeen = () => localStorage.setItem(NOTES_LS, NOTES[0].v);

// ---------- 처음 안내 ----------
const PARENT_CARDS = [
  { emoji: '👋', title: '반가워요!', body: '아이가 그림과 목소리를 따라 등원 준비·잠자기 전 루틴을 스스로 해요. 글을 몰라도 할 수 있어요.' },
  { emoji: '⚙️', title: '부모 화면', body: '오른쪽 위 ⚙️ 를 누르고 간단한 곱셈(예: 4 × 4)을 풀면 열려요. 아이는 잘 못 열어요.' },
  { emoji: '🎙️', title: '엄마·아빠 목소리', body: '부모 화면 → <b>목소리</b> 탭에서 아이 이름 부르기, 칭찬, 할 일을 녹음하면 그 목소리로 나와요. 녹음이 없는 말은 기기 음성이 읽어요.' },
  { emoji: '✏️', title: '루틴 바꾸기', body: '<b>루틴</b> 탭에서 할 일, 그림, 시작 시각, 타이머(분)를 바꿔요. 정한 시각에 앱이 켜져 있으면 화면과 소리로 알려 줘요.' },
  { emoji: '📲', title: '홈 화면에 추가', body: '브라우저 메뉴에서 <b>홈 화면에 추가</b>하면 주소창 없이 전체 화면으로 열려요. 기록과 목소리는 이 기기 안에만 저장돼요.' },
];
function showParentTour() {
  T.parentTour(PARENT_CARDS, () => { state.seen.parentTour = true; save(); });
}
/** 아이 안내: 할 일 그림 → 다시 듣기 → (있으면) 시계 → 다 했어요 버튼을 실제로 눌러 보기 */
function showKidTour(kid, task) {
  const nm = L.vocative(kid.name);
  const steps = [
    { sel: '.card-icon', say: () => V.say('tutLook', `${nm}, 이번에 할 일은 이 그림이야!`) },
    { sel: '.card-tools [data-act="say"]', say: () => V.say('tutAgain', '다시 듣고 싶으면 여기를 눌러!') },
    { sel: '.timer-btn', say: () => V.say('tutTimer', '시계가 다 돌 때까지 해 보자!') },
    { sel: '.done-btn', say: () => V.say('tutDone', '다 하면 여기를 눌러! 한번 눌러 볼까?') },
  ];
  T.kidTour(steps, (pressed) => {
    state.seen.kidTour = true; save();
    if (ui.screen !== 'run') return;
    if (pressed) doToggle(); else sayTaskThenTime(kid, task);
  });
}

// ---------- 백업 ----------
const blobToB64 = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(b); });
const b64ToBlob = (b64, type) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
async function makeBackup() {
  const clips = {};
  for (const k of await V.listClipKeys()) { const b = await V.getClip(k); if (b) clips[k] = { type: b.type || 'audio/wav', b64: await blobToB64(b) }; }
  return { app: 'routine-app', version: 1, made: new Date().toISOString(), state, clips };
}
async function restoreBackup(data) {
  if (data?.app !== 'routine-app' || !data.state) throw new Error('이 앱의 백업 파일이 아니에요');
  state = L.migrate(data.state); save();
  await V.clearClips();
  for (const [k, c] of Object.entries(data.clips || {})) await V.putClip(k, b64ToBlob(c.b64, c.type));
  localStorage.setItem('routine-voice-pack', JSON.stringify({ version: 999, keys: [] })); // 묶음이 백업한 목소리를 덮어쓰지 않게
  return Object.keys(data.clips || {}).length;
}
window.__backup = { makeBackup, restoreBackup };

// 외부 에셋 표시 문구 (에셋을 더할 때 여기에 한 줄씩)
const LICENSE_NOTES = [
  `<p>움직이는 이모지 — <b>Noto Emoji Animation</b> © Google. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank">CC BY 4.0</a> ·
   원본 <a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank">googlefonts.github.io/noto-emoji-animation</a> (512px AVIF 원본 그대로 사용).
   이 앱은 Google 이 만들거나 보증한 앱이 아닙니다. · <a href="LICENSES/noto-animated-emoji-CC-BY-4.0.txt" target="_blank">표시 전문</a></p>`,
];

// ---------- 동작 ----------
async function refreshClips() {
  ui.clips = new Set(await V.listClipKeys());
  if (ui.screen === 'parent' && ui.parentTab === 'voice') {
    const body = $app.querySelector('.pbody');
    if (body) body.innerHTML = pVoice();
  }
}

function go(screen) {
  T.close();
  if (screen !== 'run') stopTimer();
  ui.screen = screen;
  render();
}

// 할 일 말하기 → (설정이 자동이면) 말이 끝난 뒤 타이머 저절로 시작
function sayTaskThenTime(kid, task) {
  return sayTask(kid, task).then(() => {
    if (!state.settings.timerAuto || !task?.minutes) return;
    if (ui.screen !== 'run' || ui.taskId !== task.id || ui.timer) return; // 그새 다른 할 일로 넘어감
    if (doneIds().has(task.id)) return; // 이미 한 일은 타이머 안 돎
    startTimer(null, true);
  });
}
const doneIds = () => new Set(state.progress[today()]?.[ui.kidId]?.[selectedRoutine().id] || []);

function openRun(kidId) {
  ui.kidId = kidId;
  const r = selectedRoutine();
  const kid = kidById(kidId);
  const t = L.nextTask(state, today(), kidId, r);
  ui.taskId = t?.id || r.tasks[0]?.id;
  go('run');
  if (t && !state.seen.kidTour) setTimeout(() => { if (ui.screen === 'run') showKidTour(kid, t); }, 400);
  else if (t) sayTaskThenTime(kid, t);
  else V.say('allDone', `${r.name} 벌써 다 했어!`);
}

function doToggle() {
  if (ui.busy) return;
  const r = selectedRoutine();
  const kid = kidById(ui.kidId);
  const day = today();
  const res = L.toggleTask(state, day, kid.id, r, ui.taskId);
  save();
  if (!res.done) { S.play('undo'); render(); return; }
  stopTimer();
  S.play('check');
  ui.busy = true;
  const card = document.getElementById('card');
  card?.classList.add('pop');
  burstStars(card);
  if (res.finished) {
    ui.lastSticker = L.awardSticker(state, day, kid.id, r.id);
    save();
    setTimeout(() => { ui.busy = false; go('done'); S.play('fanfare'); setTimeout(() => sayFinish(kid, r), 900); }, 900);
    return;
  }
  // 칭찬이 끝난 뒤에 다음 할 일을 말한다 (화면은 최소 1.5초 보여 줌, 칭찬이 길어도 최대 6초)
  const praised = sayPraise();
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  Promise.all([wait(1500), Promise.race([praised, wait(6000)])]).then(() => {
    ui.busy = false;
    if (ui.screen !== 'run') return;
    const next = L.nextTask(state, day, kid.id, r);
    ui.taskId = next?.id;
    render();
    if (next) setTimeout(() => sayTaskThenTime(kid, next), 300);
  });
}

function burstStars(el) {
  if (!el) return;
  for (let i = 0; i < 12; i++) {
    const s = document.createElement('span');
    s.className = 'star';
    s.textContent = pick(['⭐', '✨', '🌟']);
    const a = (Math.PI * 2 * i) / 12;
    s.style.setProperty('--dx', `${Math.cos(a) * 260}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * 200}px`);
    el.appendChild(s);
  }
}

// 타이머
function stopTimer() {
  if (ui.timer) clearInterval(ui.timer.handle);
  ui.timer = null;
}
function startTimer(_el, auto = false) {
  const r = selectedRoutine();
  const task = r.tasks.find((t) => t.id === ui.taskId);
  if (!task?.minutes) return;
  if (ui.timer?.taskId === task.id) { stopTimer(); render(); return; } // 다시 누르면 멈춤
  stopTimer();
  const total = task.minutes * 60 * 1000;
  ui.timer = { taskId: task.id, end: Date.now() + total, total, handle: 0 };
  if (auto) S.play('tap'); // 자동 시작은 방금 할 일을 말했으니 말 없이 소리만
  else V.say('timerStart', `${task.minutes}분 동안 해 보자!`);
  const C = 2 * Math.PI * 42;
  const tick = () => {
    const left = Math.max(0, ui.timer.end - Date.now());
    const fg = document.getElementById('ringfg');
    const txt = document.getElementById('ringtxt');
    if (fg) fg.style.strokeDashoffset = String(C * (1 - left / total));
    if (txt) { const s = Math.ceil(left / 1000); txt.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
    if (left <= 0) { stopTimer(); S.play('timerEnd'); setTimeout(() => V.say('timerEnd', '시간 다 됐어!'), 700); }
  };
  ui.timer.handle = setInterval(tick, 250);
  render();
  tick();
}

// 녹음
async function recStart(key) {
  if (ui.recording) return;
  try {
    V.stop();
    const rec = await V.startRecording(8000);
    ui.recording = { key, rec };
    refreshClips();
    const blob = await rec.finished;
    const clean = blob.size > 0 ? await V.cleanBlob(blob) : null;
    if (clean) { await V.putClip(key, clean); V.markUserClip(key); }
    ui.recording = null;
    V.persist();
    await refreshClips();
    if (clean) V.playBlob(clean);
  } catch (e) {
    ui.recording = null;
    alert('마이크를 쓸 수 없어요. 브라우저에서 마이크 권한을 허용해 주세요.');
  }
}

// 알림
function checkAnnouncements() {
  // 어른이 부모 화면을 보는 중엔 미룸 (나오면 정한 시각 1분 안에서 다시 확인)
  if (ui.screen === 'parent' || ui.screen === 'lock') return;
  const due = L.dueAnnouncements(state, now());
  if (!due.length) return;
  const r = due[due.length - 1];
  for (const x of due) state.announced[x.id] = today();
  save();
  // '시작하기' 화면이어도 알림은 띄움 (소리는 기기 정책상 화면을 한 번 눌러야 날 수 있음)
  showBanner(r);
}
function showBanner(r) {
  document.getElementById('banner')?.remove();
  const b = document.createElement('div');
  b.id = 'banner';
  b.className = 'banner';
  b.style.setProperty('--c', r.color);
  b.innerHTML = `<div class="banner-icon">${emo(r.icon, 'm-hop')}</div><div class="banner-text">${esc(r.announce)}</div><button class="big-btn" data-act="bannerGo" data-id="${r.id}">시작! ▶</button>`;
  document.body.appendChild(b);
  const ring = () => { S.play('chime'); setTimeout(() => V.say(V.KEY.announce(r.id), r.announce), 1400); };
  ring();
  repeatAnnounce(ring, () => document.body.contains(b)); // 아이가 '시작!'을 누를 때까지
}

/** 알림 말 되풀이 (설정): stillOn() 이 참인 동안 정한 간격마다 ring(), 최대 15분. 새로 부르면 이전 것은 멈춤 */
function repeatAnnounce(ring, stillOn) {
  clearInterval(ui.annRepeat);
  const t0 = Date.now(); let last = t0;
  ui.annRepeat = setInterval(() => {
    const t = Date.now();
    if (!stillOn() || t - t0 > L.REPEAT_MAX_MIN * 60000) { clearInterval(ui.annRepeat); return; }
    if (ui.screen === 'parent' || ui.screen === 'lock') return; // 어른이 만지는 중엔 조용히
    if (L.shouldRepeat(state.settings.announceEverySec, t - t0, t - last)) { last = t; ring(); }
  }, 1000);
}

// 꽃가루
function confetti() {
  const c = document.getElementById('confetti');
  if (!c) return;
  const g = c.getContext('2d');
  c.width = innerWidth; c.height = innerHeight;
  const cols = ['#ff6b6b', '#ffd93d', '#6bcB77', '#4d96ff', '#c77dff', '#ff9f1c'];
  const ps = Array.from({ length: 160 }, () => ({
    x: Math.random() * c.width, y: -Math.random() * c.height, vy: 2 + Math.random() * 4, vx: -1.5 + Math.random() * 3,
    r: Math.random() * Math.PI, vr: -0.2 + Math.random() * 0.4, w: 8 + Math.random() * 10, col: pick(cols),
  }));
  const t0 = performance.now();
  const step = (t) => {
    if (!document.body.contains(c) || t - t0 > 6000) return;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.y > c.height + 20) { p.y = -20; p.x = Math.random() * c.width; }
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); g.restore();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- 이벤트 ----------
const actions = {
  start() {
    S.unlock(); V.speakTTS(''); keepAwake(); V.persist();
    ui.noFullscreen = false; goFullscreen();
    ui.routineId = null;
    if (state.kids.some((k) => !k.name)) { markNotesSeen(); go('setup'); prefillName(); } else { go('home'); loadPack(); showNotes(); }
  },
  setupAvatar(el) {
    const k = state.kids.find((x) => !x.name) || state.kids[0];
    const nm = document.getElementById('setupName')?.value;
    k.avatar = el.dataset.v; save(); render();
    if (nm != null) document.getElementById('setupName').value = nm;
  },
  async setupDone() {
    const nm = document.getElementById('setupName').value.trim();
    if (!nm) { document.getElementById('setupName').focus(); return; }
    const k = state.kids.find((x) => !x.name) || state.kids[0];
    k.name = nm; save();
    go(state.kids.some((x) => !x.name) ? 'setup' : 'home');
    if (ui.screen === 'home' && !state.seen.parentTour) showParentTour();
    await loadPack();
    V.say('hello', `${L.vocative(nm)}, 반가워! 같이 해 보자!`);
  },
  home() { V.stop(); go('home'); },
  routine(el) {
    // 루틴을 고르면 정한 시각 알림과 같은 전체 화면 알림 (되풀이 설정도 같이), '시작!' 누르면 시작
    S.play('tap'); ui.routineId = el.dataset.id; render();
    showBanner(selectedRoutine());
  },
  kid(el) { S.play('tap'); openRun(el.dataset.id); },
  focus(el) {
    S.play('tap'); stopTimer(); ui.taskId = el.dataset.id; render();
    const r = selectedRoutine(); sayTaskThenTime(kidById(ui.kidId), r.tasks.find((t) => t.id === ui.taskId));
  },
  say() { const r = selectedRoutine(); sayTask(kidById(ui.kidId), r.tasks.find((t) => t.id === ui.taskId)); },
  toggle: doToggle,
  timer: startTimer,
  bannerGo(el) {
    document.getElementById('banner')?.remove();
    if (ui.screen === 'start') { actions.start(); if (ui.screen === 'setup') return; }
    ui.routineId = el.dataset.id;
    if (state.kids.length === 1) openRun(state.kids[0].id); else go('home');
  },
  lock() {
    const a = 3 + Math.floor(Math.random() * 7); const b = 3 + Math.floor(Math.random() * 7);
    ui.lock = { a, b, input: '' }; go('lock');
  },
  key(el) {
    const k = el.dataset.k; const L2 = ui.lock;
    if (k === '←') L2.input = L2.input.slice(0, -1);
    else if (k === '확인') {
      if (Number(L2.input) === L2.a * L2.b) { ui.parentTab = 'kids'; go('parent'); return; }
      L2.input = ''; actions.lock(); return;
    } else if (L2.input.length < 3) L2.input += k;
    render();
  },
  ptab(el) { ui.parentTab = el.dataset.id; render(); },
  kidAdd() { state.kids.push({ id: L.newId('k'), name: `아이 ${state.kids.length + 1}`, avatar: L.AVATARS[state.kids.length % L.AVATARS.length] }); save(); render(); },
  kidDel(el) {
    const k = kidById(el.dataset.id);
    if (!confirm(`${k.name}의 기록을 모두 지울까요?`)) return;
    state.kids = state.kids.filter((x) => x.id !== k.id); delete state.stickers[k.id]; delete state.rewards[k.id];
    V.delClip(V.KEY.call(k.id)); save(); render();
  },
  kidPhotoDel(el) { delete kidById(el.dataset.id).photo; save(); render(); },
  kidAvatar(el) { kidById(el.dataset.id).avatar = el.dataset.v; save(); render(); },
  editRoutine(el) { ui.editRoutineId = el.dataset.id; render(); },
  routineAdd() {
    const cols = ['#ff8fab', '#4dc9f6', '#f7b500', '#9b5de5', '#00bbf9', '#7ccf7c'];
    const r = { id: L.newId('r'), name: '새 루틴', icon: '⭐', color: cols[state.routines.length % cols.length], time: '18:00', enabled: true,
      announce: '새 루틴 시간이야!', tasks: [{ id: L.newId('t'), label: '새 할 일', icon: '⭐', minutes: 0 }] };
    state.routines.push(r); ui.editRoutineId = r.id; save(); render();
  },
  routineDel() {
    const r = routineById(ui.editRoutineId);
    if (!r || state.routines.length < 2 || !confirm(`"${r.name}" 루틴을 지울까요? 할 일도 함께 지워져요.`)) return;
    state.routines = state.routines.filter((x) => x.id !== r.id);
    V.delClip(V.KEY.announce(r.id)); r.tasks.forEach((t) => V.delClip(V.KEY.task(t.id)));
    ui.editRoutineId = state.routines[0].id; save(); render();
  },
  taskAdd() { routineById(ui.editRoutineId).tasks.push({ id: L.newId('t'), label: '새 할 일', icon: '⭐', minutes: 0 }); save(); render(); },
  taskDel(el) {
    const r = routineById(ui.editRoutineId);
    const t = r.tasks.find((x) => x.id === el.dataset.id);
    if (!confirm(`"${t.label}"을(를) 지울까요?`)) return;
    r.tasks = r.tasks.filter((x) => x.id !== t.id); V.delClip(V.KEY.task(t.id)); save(); render();
  },
  taskUp(el) { const i = Number(el.dataset.i); L.moveItem(routineById(ui.editRoutineId).tasks, i, i - 1); save(); render(); },
  taskDown(el) { const i = Number(el.dataset.i); L.moveItem(routineById(ui.editRoutineId).tasks, i, i + 1); save(); render(); },
  recStart(el) { recStart(el.dataset.key); },
  recStop() { ui.recording?.rec.stop(); },
  async clipPlay(el) { const b = await V.getClip(el.dataset.key); if (b) { V.stop(); V.playBlob(b); } },
  async clipDel(el) { await V.delClip(el.dataset.key); refreshClips(); },
  resetDay(el) {
    const r = routineById(el.dataset.rid);
    if (!confirm(`오늘 '${r.name}' 진행을 처음부터 다시 할까요?`)) return;
    L.resetRoutineDay(state, today(), el.dataset.id, r.id); save(); render();
  },
  rwClaim(el) {
    const id = el.dataset.id; const rw = L.rewardOf(state, id);
    state.rewards[id] = { ...rw, claimed: rw.claimed + rw.goal }; save(); render();
  },
  testAnnounce() {
    const r = selectedRoutine() || state.routines.find((x) => x.enabled);
    go('home'); showBanner(r);
  },
  notesAgain() { go('home'); showNotes(NOTES); },
  tourParent() { go('home'); showParentTour(); },
  tourKidAgain() { state.seen.kidTour = false; save(); alert('다음에 루틴 화면을 열 때 아이 안내가 나와요.'); },
  testVoice() {
    const k = state.kids[0];
    V.sayParts([{ key: V.KEY.call(k.id), text: L.vocative(k.name) }, { text: '이번엔 양치하기!' }]);
  },
  async backupExport() {
    const data = await makeBackup();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `routine-backup-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  fullscreen() { ui.noFullscreen = false; goFullscreen(); setTimeout(render, 300); },
  fullscreenOff() { ui.noFullscreen = true; (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); setTimeout(render, 300); },
  wipe() {
    if (!confirm('모든 기록·설정·녹음을 지울까요? 되돌릴 수 없어요.')) return;
    localStorage.removeItem(LS_KEY); localStorage.removeItem('routine-voice-pack'); V.clearClips();
    caches?.keys?.().then((ks) => ks.forEach((k) => caches.delete(k))); state = L.defaultState(); save(); go('home');
  },
};

const changes = {
  kidName(el) { kidById(el.dataset.id).name = el.value.trim() || '아이'; setTimeout(loadPack, 0); },
  rEnabled(el) { routineById(ui.editRoutineId).enabled = el.checked; },
  rName(el) { routineById(ui.editRoutineId).name = el.value.trim() || '루틴'; },
  rIcon(el) { routineById(ui.editRoutineId).icon = el.value.trim() || '⭐'; },
  rTime(el) { if (L.parseHM(el.value) != null) { const r = routineById(ui.editRoutineId); r.time = el.value; delete state.announced[r.id]; } },
  rAnnounce(el) { routineById(ui.editRoutineId).announce = el.value.trim(); },
  taskIcon(el) { findTask(el.dataset.id).icon = el.value; },
  taskLabel(el) { findTask(el.dataset.id).label = el.value.trim() || '할 일'; },
  taskMin(el) { findTask(el.dataset.id).minutes = Math.max(0, Math.min(30, Number(el.value) || 0)); },
  rwGoal(el) { state.rewards[el.dataset.id] = { ...L.rewardOf(state, el.dataset.id), goal: Math.max(1, Number(el.value) || 1) }; },
  rwText(el) { state.rewards[el.dataset.id] = { ...L.rewardOf(state, el.dataset.id), text: el.value.trim() }; },
  sSound(el) { state.settings.sound = el.checked; },
  sVoice(el) { state.settings.voice = el.checked; },
  sRate(el) { state.settings.speechRate = Number(el.value); },
  sRepeat(el) { state.settings.announceEverySec = Number(el.value) || 0; },
  sTimerAuto(el) { state.settings.timerAuto = el.checked; },
  sAwake(el) { state.settings.keepAwake = el.checked; if (el.checked) keepAwake(); else { wakeLock?.release(); wakeLock = null; } },
  sReset(el) { state.settings.resetHour = Number(el.value); },
  async kidPhoto(el) {
    const f = el.files?.[0];
    if (!f) return;
    const nm = document.getElementById('setupName')?.value;
    try { kidById(el.dataset.id).photo = await shrinkPhoto(f); save(); render(); } catch (e) { alert(e.message); }
    if (nm != null && document.getElementById('setupName')) document.getElementById('setupName').value = nm;
  },
  async backupImport(el) {
    const f = el.files?.[0];
    if (!f) return;
    if (!confirm('지금 기기의 기록·목소리를 백업 파일 내용으로 바꿀까요?')) return;
    try {
      const n = await restoreBackup(JSON.parse(await f.text()));
      alert(`불러왔어요 (목소리 ${n}개)`); ui.parentTab = 'kids'; render();
    } catch (e) { alert(`불러오지 못했어요: ${e.message}`); }
  },
  async clipFile(el) {
    const f = el.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { alert('5MB 보다 작은 파일을 넣어 주세요 (짧게 한 마디).'); return; }
    const clean = await V.cleanBlob(f);
    await V.putClip(el.dataset.key, clean); V.markUserClip(el.dataset.key);
    V.persist();
    await refreshClips();
    V.stop(); V.playBlob(clean);
  },
};
const findTask = (id) => state.routines.flatMap((r) => r.tasks).find((t) => t.id === id);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  S.unlock();
  actions[el.dataset.act]?.(el);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-chg]');
  if (!el) return;
  changes[el.dataset.chg]?.(el);
  save();
  if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.dataset.chg === 'rwGoal') render();
});

// 1초마다 시계, 15초마다 알림 확인
setInterval(() => { const c = document.getElementById('clock'); if (c) c.textContent = clockText(); }, 1000);
setInterval(checkAnnouncements, 15000);
setInterval(() => { L.pruneProgress(state, now()); }, 60 * 60 * 1000);

// 테스트·디버그용 손잡이
window.__app = { get state() { return state; }, ui, render, showBanner: (id) => showBanner(routineById(id)), checkAnnouncements };

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
render();
