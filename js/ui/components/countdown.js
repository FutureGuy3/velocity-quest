// 画面全体のカウントダウン(遠くからでも見えるように、画面全体の色と大きな数字で知らせる。音は設定でオンにしたときだけ:sound.js)
//  休憩の終わり:最後の5秒で画面全体が赤くなり 5・4・3・2・1・GO
//  秒数の種目(Baar プロトコルなど):押すと数え始め、最後の5秒で明るい緑になり 5・4・3・2・1・STOP
import { h } from '../dom.js';
import { beep } from './sound.js';

let flashEl = null;
let flashHideTimer = null;

/** 最後の5秒の表示(variant: 'go' = 赤、'stop' = 緑)。text は「5」〜「1」や「GO」 */
export function showFlash(text, variant = 'go') {
  clearTimeout(flashHideTimer);
  if (!flashEl) {
    flashEl = h('div', { class: 'final-count', role: 'timer', 'aria-live': 'assertive', onclick: hideFlash },
      h('span', { class: 'fc-num num' }),
      h('span', { class: 'fc-note' }, 'タップで閉じる'));
    document.body.appendChild(flashEl);
  }
  flashEl.className = `final-count ${variant}`;
  const num = flashEl.querySelector('.fc-num');
  if (num.textContent !== text) {
    num.textContent = text;
    beep(/^\d+$/.test(text) ? 'tick' : 'end');
    // 数字が変わるたびに少し弾ませる
    num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
  }
}

/** GO / STOP を見せてから消す */
export function finishFlash(word, variant = 'go', ms = 1300) {
  showFlash(word, variant);
  try { navigator.vibrate?.([250, 100, 250]); } catch { /* 何もしない */ }
  flashHideTimer = setTimeout(hideFlash, ms);
}

export function hideFlash() {
  clearTimeout(flashHideTimer);
  flashEl?.remove();
  flashEl = null;
}

/** 最後の5秒なら残りの数字(5〜1)、それ以外は null */
export function finalSecond(leftMs) {
  if (leftMs <= 0 || leftMs > 5000) return null;
  return String(Math.ceil(leftMs / 1000));
}

/**
 * 秒数の種目のタイマー(画面全体)。押すと始まり、最後の5秒は緑で 5〜1、終わると STOP を出して onDone()。
 * 途中でやめると onCancel()。
 */
export function startHoldTimer({ seconds, title = '', sub = '', onDone, onCancel }) {
  hideFlash();
  const total = Math.max(1, Number(seconds) || 30);
  const endsAt = Date.now() + total * 1000;
  let finished = false;

  const numEl = h('span', { class: 'fc-num num' });
  const barEl = h('div', { class: 'hold-bar-fill' });
  const el = h('div', { class: 'final-count hold', role: 'timer', 'aria-live': 'off', 'aria-label': `${title} の秒数タイマー` },
    h('span', { class: 'hold-title' }, title),
    sub ? h('span', { class: 'hold-sub' }, sub) : null,
    numEl,
    h('div', { class: 'hold-bar' }, barEl),
    h('button', { type: 'button', class: 'btn hold-cancel', onclick: (e) => { e.stopPropagation(); cancel(); } }, 'やめる'));
  document.body.appendChild(el);

  function render() {
    const left = endsAt - Date.now();
    if (left <= 0) {
      if (finished) return;
      finished = true;
      clearInterval(tick);
      el.className = 'final-count stop';
      numEl.textContent = 'STOP';
      numEl.classList.remove('pop'); void numEl.offsetWidth; numEl.classList.add('pop');
      beep('end');
      try { navigator.vibrate?.([250, 100, 250]); } catch { /* 何もしない */ }
      setTimeout(() => { el.remove(); onDone?.(); }, 1300);
      return;
    }
    const last = finalSecond(left);
    el.classList.toggle('stop', !!last);
    el.classList.toggle('hold', !last);
    const text = last ?? String(Math.ceil(left / 1000));
    if (numEl.textContent !== text) {
      numEl.textContent = text;
      if (last) { numEl.classList.remove('pop'); void numEl.offsetWidth; numEl.classList.add('pop'); beep('tick'); }
    }
    barEl.style.width = `${Math.max(0, Math.min(100, (left / (total * 1000)) * 100))}%`;
  }
  function cancel() {
    if (finished) return;
    finished = true;
    clearInterval(tick);
    el.remove();
    onCancel?.();
  }
  const tick = setInterval(render, 100);
  render();
  return { cancel };
}
