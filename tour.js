// 처음 쓰는 사람을 위한 안내
// - 부모용: 카드 몇 장 (글)
// - 아이용: 글 없이 🐥 말 + 👆 손가락이 실제 버튼을 가리킴. 마지막엔 아이가 진짜 버튼을 눌러 봄

/** 부모용 안내 카드. 다 보거나 건너뛰면 onEnd() */
export function parentTour(cards, onEnd, { doneLabel = '시작하기', skip = true } = {}) {
  close();
  let i = 0;
  const box = document.createElement('div');
  box.id = 'tour';
  box.className = 'ptour';
  const draw = () => {
    const c = cards[i];
    box.innerHTML = `
      <div class="ptour-card" role="dialog" aria-modal="true">
        <div class="ptour-emoji">${c.emoji}</div>
        <h2>${c.title}</h2>
        <p>${c.body}</p>
        ${cards.length < 2 ? '' : '<div class="ptour-dots">'}${cards.length < 2 ? '' : cards.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}${cards.length < 2 ? '' : '</div>'}
        <div class="ptour-btns">
          ${skip ? '<button class="ptour-skip" data-t="skip">건너뛰기</button>' : '<span></span>'}
          <button class="ptour-next" data-t="next">${i === cards.length - 1 ? doneLabel : '다음'}</button>
        </div>
      </div>`;
  };
  box.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t;
    e.stopPropagation();
    if (t === 'skip' || (t === 'next' && i === cards.length - 1)) { close(); onEnd?.(); return; }
    if (t === 'next') { i += 1; draw(); }
  });
  draw();
  document.body.appendChild(box);
}

/**
 * 아이용 안내. steps: [{ sel, say: () => Promise }]
 * 화면을 어둡게 하고 sel 버튼만 밝게, 손가락이 그 버튼을 톡톡.
 * 아무 데나 누르면 다음 단계. 마지막 단계에서 그 버튼을 누르면 onEnd(true) (버튼을 진짜로 누른 것으로 침)
 */
export function kidTour(steps, onEnd) {
  close();
  steps = steps.filter((s) => document.querySelector(s.sel));
  if (!steps.length) { onEnd?.(false); return; }
  let i = 0;
  const box = document.createElement('div');
  box.id = 'tour';
  box.className = 'ktour';
  box.innerHTML = '<div class="ktour-dim"></div><div class="ktour-hole"></div><div class="ktour-hand">👆</div>';
  const [dim, hole, hand] = box.children;
  let target = null;
  const place = () => {
    target = document.querySelector(steps[i].sel);
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = 10;
    const L = r.left - pad, T = r.top - pad, R = r.right + pad, B = r.bottom + pad;
    Object.assign(hole.style, { left: `${L}px`, top: `${T}px`, width: `${R - L}px`, height: `${B - T}px` });
    // 어두운 막에 버튼 자리만 구멍 (다각형 안쪽을 한 번 더 돌아 나옴)
    dim.style.clipPath = `polygon(0 0, 0 100%, ${L}px 100%, ${L}px ${T}px, ${R}px ${T}px, ${R}px ${B}px, ${L}px ${B}px, ${L}px 100%, 100% 100%, 100% 0)`;
    // 손가락은 버튼 아래 가운데에서 위를 가리킴 (화면 아래로 넘치면 위쪽에서)
    const below = r.bottom + 90 < window.innerHeight;
    hand.classList.toggle('flip', !below);
    Object.assign(hand.style, { left: `${r.left + r.width / 2}px`, top: below ? `${r.bottom}px` : `${r.top}px` });
  };
  const show = () => { place(); steps[i].say?.(); };
  const inTarget = (e) => {
    if (!target) return false;
    const r = target.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  box.addEventListener('click', (e) => {
    e.stopPropagation();
    if (i < steps.length - 1) { i += 1; show(); return; }
    const pressed = inTarget(e);
    close(); onEnd?.(pressed);
  });
  window.addEventListener('resize', place);
  box._off = () => window.removeEventListener('resize', place);
  document.body.appendChild(box);
  show();
}

export function close() {
  const b = document.getElementById('tour');
  if (b) { b._off?.(); b.remove(); }
}
export const isOpen = () => !!document.getElementById('tour');
