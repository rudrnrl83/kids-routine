// 순수 로직 (화면·저장소에 기대지 않음) — test.html 에서 단위 테스트한다.

export const STATE_VERSION = 1;

let _id = 0;
export function newId(prefix = 'x') {
  _id += 1;
  return `${prefix}${Date.now().toString(36)}${_id}`;
}

// 앞쪽 8개는 움직이는 그림이 있음
export const AVATARS = ['🐻', '🦊', '🐼', '🦁', '🐸', '🐧', '🦄', '🦖', '🐰', '🐯', '🐶', '🐱'];
// 스티커는 모두 움직이는 그림이 있는 것으로
export const STICKERS = ['⭐', '🌈', '🦄', '🦖', '🚀', '🐳', '🍓', '🐥', '🎈', '🍩', '🐞', '🦋', '🍎', '🎉', '🐙', '🌟'];
export const TASK_ICONS = [
  '🛏️', '🚽', '🧼', '🪥', '🛁', '🚿', '🍚', '🥛', '🍎', '👕', '👖', '🧦', '👟', '🎒', '🧥', '🧢',
  '👚', '🧸', '📖', '😴', '🌙', '🙆', '💧', '💊', '🧴', '💇', '🖐️', '🗑️', '🪴', '🐟', '✏️', '🎵',
];
export const PRAISES = ['최고야!', '잘했어!', '멋지다!', '대단해!', '훌륭해!', '짝짝짝!'];

const t = (label, icon, minutes = 0) => ({ id: newId('t'), label, icon, minutes });

export function defaultState() {
  return {
    version: STATE_VERSION,
    kids: [{ id: newId('k'), name: '', avatar: '🐻' }], // 이름은 처음 시작할 때 등록
    routines: [
      {
        id: 'morning', name: '등원 준비', icon: '🌅', color: '#ffb347', time: '07:30', enabled: true,
        announce: '등원 준비할 시간이야!',
        tasks: [
          t('이불 정리하기', '🛏️'), t('쉬하기', '🚽'), t('세수하기', '🧼'), t('아침 먹기', '🍚'),
          t('양치하기', '🪥', 2), t('옷 입기', '👕'), t('양말 신기', '🧦'), t('가방 메기', '🎒'),
        ],
      },
      {
        id: 'afternoon', name: '하원 후', icon: '🏠', color: '#7ccf7c', time: '16:30', enabled: false,
        announce: '집에 왔어! 정리할 시간이야!',
        tasks: [t('손 씻기', '🧼'), t('가방 정리하기', '🎒'), t('옷 갈아입기', '👕'), t('간식 먹기', '🍎')],
      },
      {
        id: 'bedtime', name: '잠자기 전', icon: '🌙', color: '#8f8cf0', time: '20:30', enabled: true,
        announce: '잘 준비할 시간이야!',
        tasks: [
          t('장난감 정리하기', '🧸'), t('씻기', '🛁'), t('잠옷 입기', '👚'), t('양치하기', '🪥', 2),
          t('쉬하기', '🚽'), t('책 읽기', '📖', 10), t('잘 자 인사하기', '😴'),
        ],
      },
    ],
    // progress[dayKey][kidId][routineId] = [완료한 taskId...]
    progress: {},
    // stickers[kidId] = [{ day, routineId, emoji }]
    stickers: {},
    // rewards[kidId] = { goal, text, claimed }  claimed = 이미 보상에 쓴 스티커 수
    rewards: {},
    // announced[routineId] = dayKey (그날 이미 알림)
    announced: {},
    // seen.parentTour / seen.kidTour = 처음 안내를 이미 봄
    seen: {},
    settings: { resetHour: 4, sound: true, voice: true, keepAwake: true, speechRate: 0.95, timerAuto: true, announceEverySec: 0 },
  };
}

/** 저장값을 읽어 기본값과 합친다. 깨졌으면 기본값. */
export function migrate(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.routines) || !Array.isArray(raw.kids)) return base;
  const s = { ...base, ...raw };
  s.settings = { ...base.settings, ...(raw.settings || {}) };
  // 예전 '분' 단위 되풀이 설정을 '초' 로 옮김
  if (raw.settings?.announceRepeat > 0 && raw.settings.announceEverySec == null) s.settings.announceEverySec = raw.settings.announceRepeat * 60;
  delete s.settings.announceRepeat;
  for (const k of ['progress', 'stickers', 'rewards', 'announced', 'seen']) {
    if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {};
  }
  if (s.kids.length === 0) s.kids = base.kids;
  s.routines = s.routines
    .filter((r) => r && typeof r === 'object' && r.id)
    .map((r) => ({ ...r, tasks: Array.isArray(r.tasks) ? r.tasks.filter((x) => x && x.id) : [] }));
  if (s.routines.length === 0) s.routines = base.routines;
  s.version = STATE_VERSION;
  return s;
}

const pad = (n) => String(n).padStart(2, '0');

/** 하루 기준 날짜. resetHour 시 전이면 전날로 친다. */
export function dayKey(date, resetHour = 4) {
  const d = new Date(date.getTime());
  if (d.getHours() < resetHour) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseHM(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || '');
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 지금 할 루틴: 켜진 루틴 중 시작 시각이 지난 가장 늦은 것. 없으면 가장 늦은 것(전날 밤). */
export function currentRoutine(routines, date) {
  const on = routines.filter((r) => r.enabled && parseHM(r.time) != null);
  if (on.length === 0) return routines[0] || null;
  const now = date.getHours() * 60 + date.getMinutes();
  const sorted = [...on].sort((a, b) => parseHM(a.time) - parseHM(b.time));
  const past = sorted.filter((r) => parseHM(r.time) <= now);
  return past.length ? past[past.length - 1] : sorted[sorted.length - 1];
}

export function doneList(state, day, kidId, routineId) {
  return state.progress?.[day]?.[kidId]?.[routineId] || [];
}

/** 체크 토글. 반환: { done: 완료 여부, finished: 이번 동작으로 루틴을 다 끝냈는지 } */
export function toggleTask(state, day, kidId, routine, taskId) {
  state.progress[day] ??= {};
  state.progress[day][kidId] ??= {};
  const list = state.progress[day][kidId][routine.id] ??= [];
  const before = isFinished(state, day, kidId, routine);
  const i = list.indexOf(taskId);
  if (i >= 0) list.splice(i, 1);
  else list.push(taskId);
  const after = isFinished(state, day, kidId, routine);
  return { done: i < 0, finished: !before && after };
}

export function progressOf(state, day, kidId, routine) {
  const ids = new Set(routine.tasks.map((x) => x.id));
  const done = doneList(state, day, kidId, routine.id).filter((x) => ids.has(x)).length;
  return { done, total: routine.tasks.length };
}

export function isFinished(state, day, kidId, routine) {
  const p = progressOf(state, day, kidId, routine);
  return p.total > 0 && p.done === p.total;
}

/** 다음 할 일 (아직 안 한 첫 번째). 다 했으면 null */
export function nextTask(state, day, kidId, routine) {
  const done = new Set(doneList(state, day, kidId, routine.id));
  return routine.tasks.find((x) => !done.has(x.id)) || null;
}

/** 스티커 주기. 같은 날 같은 루틴은 한 번만. 새로 줬으면 스티커, 아니면 null */
export function awardSticker(state, day, kidId, routineId, rand = Math.random) {
  const list = state.stickers[kidId] ??= [];
  if (list.some((s) => s.day === day && s.routineId === routineId)) return null;
  const emoji = STICKERS[Math.floor(rand() * STICKERS.length) % STICKERS.length];
  const s = { day, routineId, emoji };
  list.push(s);
  return s;
}

/** 오늘 한 루틴을 처음부터 다시: 체크 지우고, 그 루틴으로 오늘 받은 스티커도 뺀다 */
export function resetRoutineDay(state, day, kidId, routineId) {
  const p = state.progress[day]?.[kidId];
  if (p) delete p[routineId];
  const list = state.stickers[kidId];
  if (list) state.stickers[kidId] = list.filter((s) => !(s.day === day && s.routineId === routineId));
}

export function rewardOf(state, kidId) {
  return { goal: 10, text: '', claimed: 0, ...(state.rewards[kidId] || {}) };
}

/** 보상까지 모은 수 */
export function rewardCount(state, kidId) {
  const r = rewardOf(state, kidId);
  return Math.max(0, (state.stickers[kidId] || []).length - r.claimed);
}

/** 알림 대상 루틴들 (정한 시각부터 1분 안, 그날 아직 안 한 것) */
export function dueAnnouncements(state, date) {
  const now = date.getHours() * 60 + date.getMinutes();
  const day = dayKey(date, state.settings.resetHour);
  return state.routines.filter((r) => {
    const m = parseHM(r.time);
    return r.enabled && m != null && now >= m && now <= m + 1 && state.announced[r.id] !== day;
  });
}

export const REPEAT_MAX_MIN = 15; // 되풀이는 처음 알림부터 최대 15분
/** 알림 말 되풀이: everySec 초마다, 처음부터 maxMin 분 안에서만. elapsedMs = 처음 알림 뒤 지난 시간, sinceLastMs = 마지막으로 말한 뒤 */
export function shouldRepeat(everySec, elapsedMs, sinceLastMs, maxMin = REPEAT_MAX_MIN) {
  if (!(everySec > 0)) return false;
  return elapsedMs <= maxMin * 60000 && sinceLastMs >= everySec * 1000;
}

/** 이름 뒤 부르는 말: 받침 있으면 "아", 없으면 "야" (한글이 아니면 빈 말) */
export function vocative(name) {
  const s = (name || '').trim();
  if (!s) return '';
  const c = s.charCodeAt(s.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return s;
  return s + (((c - 0xac00) % 28) ? '아' : '야');
}

export function moveItem(arr, from, to) {
  if (from < 0 || from >= arr.length || to < 0 || to >= arr.length) return arr;
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
  return arr;
}

/** 최근 n일 dayKey (오늘 포함, 오래된 순) */
export function recentDays(date, n, resetHour = 4) {
  const out = [];
  const base = new Date(date.getTime());
  if (base.getHours() < resetHour) base.setDate(base.getDate() - 1);
  base.setHours(12, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base.getTime());
    d.setDate(d.getDate() - i);
    out.push(dayKey(d, resetHour));
  }
  return out;
}

/** 오래된 진행 기록 정리 (keepDays 일보다 오래된 날 삭제) */
export function pruneProgress(state, date, keepDays = 60) {
  const keep = new Set(recentDays(date, keepDays, state.settings.resetHour));
  for (const k of Object.keys(state.progress)) if (!keep.has(k)) delete state.progress[k];
}
