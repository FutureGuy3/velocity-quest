// 休憩タイマー。終わる時刻を保存して残りを計算するので、画面を離れても狂わない。
// 最後の5秒は画面全体が赤くなり 5・4・3・2・1・GO と出す(countdown.js)。音は「音を鳴らす」をオンにしたときだけ(sound.js)。
// 休憩が自然に終わったら onFinish(state) を呼ぶ(秒数の種目で次のセットを自動で始めるため。スキップでは呼ばない)。
import { h, icon } from '../dom.js';
import { formatClock } from '../../domain/calc.js';
import { REST_PRESETS } from '../../domain/recordTypes.js';
import { openRestPicker } from './pads.js';
import { showFlash, finishFlash, hideFlash, finalSecond } from './countdown.js';
import { isSoundOn, setSoundOn } from './sound.js';

/**
 * state: { endsAt: ms, total: 秒, label, pap, next, auto, from } | null(auto:終わったら自動で始めるセット { itemKey, setId }、from:この休憩のもとになった種目の key)
 * onChange(state) で保存する。onFinish(state) は休憩が終わった直後に呼ぶ
 */
export function createRestTimer({ initial = null, onChange, onFinish }) {
  let state = initial && initial.endsAt > Date.now() - 5000 ? initial : null;
  let finishedAt = 0;
  let tick = null;
  let cueText = '';
  let cueAt = 0;
  let flashing = false;

  const labelEl = h('span', { class: 'timer-label' });
  const timeEl = h('span', { class: 'timer-time num', role: 'timer', 'aria-live': 'off' });
  const barEl = h('div', { class: 'timer-bar-fill' });
  const plusBtn = h('button', { class: 'timer-btn', type: 'button', 'aria-label': '15秒延長', onclick: () => extend(15) }, '+15');
  // 音のオン・オフ(最後の5秒と GO / STOP。この端末で覚える)
  const soundBtn = h('button', { class: 'timer-btn timer-sound', type: 'button', onclick: () => { setSoundOn(!isSoundOn()); paintSound(); } });
  function paintSound() {
    const on = isSoundOn();
    soundBtn.replaceChildren(icon(on ? 'sound' : 'soundOff', 22, 2));
    soundBtn.setAttribute('aria-pressed', String(on));
    soundBtn.setAttribute('aria-label', on ? 'タイマーの音:オン(押すとオフ)' : 'タイマーの音:オフ(押すとオン)');
  }
  paintSound();
  const skipBtn = h('button', { class: 'timer-btn', type: 'button', onclick: () => stop() }, 'スキップ');
  const presets = h('div', { class: 'timer-presets' },
    REST_PRESETS.map((p) => h('button', {
      class: 'timer-chip', type: 'button',
      onclick: () => {
        if (p.sec == null) {
          openRestPicker({ title: '休憩(任意の時間)', value: state?.total ?? 150, doneLabel: 'スタート', onDone: (n) => { if (n > 0) start(n, { label: '休憩' }); } });
          return;
        }
        start(p.sec, { label: p.pap ? '休憩 · PAP' : '休憩', pap: !!p.pap });
      },
    }, p.label)));

  const el = h('section', { class: 'rest-timer', 'aria-label': '休憩タイマー' },
    h('div', { class: 'timer-main' },
      h('div', { class: 'timer-read' }, labelEl, timeEl),
      h('div', { class: 'timer-actions' }, soundBtn, plusBtn, skipBtn)),
    h('div', { class: 'timer-bar' }, barEl),
    presets);

  function render() {
    const now = Date.now();
    const running = state && state.endsAt > now;
    el.classList.toggle('running', !!running);
    const cueOn = !running && cueText && now - cueAt < 20000;
    el.classList.toggle('done', !running && !cueOn && finishedAt && now - finishedAt < 6000);
    el.classList.toggle('cue', !!cueOn);
    if (cueOn) {
      labelEl.textContent = cueText;
      timeEl.textContent = '休まず';
      barEl.style.width = '0%';
    } else if (running) {
      const left = (state.endsAt - now) / 1000;
      labelEl.textContent = `${state.label || '休憩'}${state.auto ? ' · 終わると自動で開始' : ''}`;
      timeEl.textContent = formatClock(left);
      barEl.style.width = `${Math.max(0, Math.min(100, (left / state.total) * 100))}%`;
    } else if (finishedAt && now - finishedAt < 6000) {
      labelEl.textContent = state?.next ? `休憩終わり · 次:${state.next}` : '休憩終わり';
      timeEl.textContent = '0:00';
      barEl.style.width = '0%';
    } else {
      labelEl.textContent = '休憩タイマー';
      timeEl.textContent = '—';
      barEl.style.width = '0%';
    }
    plusBtn.disabled = !running;
    skipBtn.disabled = !running;
    for (const [i, b] of [...presets.children].entries()) {
      const p = REST_PRESETS[i];
      b.setAttribute('aria-pressed', String(!!(running && p.sec === state.total)));
    }
  }

  function loop() {
    const now = Date.now();
    if (state && state.endsAt <= now && !finishedAt) {
      finishedAt = now;
      // 終わった直後だけ GO を出す(画面に戻ったときにずっと前に終わっていたら出さない)
      const fresh = now - state.endsAt < 3000;
      if (fresh) { finishFlash('GO', 'go'); flashing = false; }
      onChange?.(null);
      if (fresh && state.auto) { const done = state; setTimeout(() => onFinish?.(done), 0); }
    } else if (state && state.endsAt > now) {
      const f = finalSecond(state.endsAt - now);
      if (f) { showFlash(f, 'go'); flashing = true; } else if (flashing) { hideFlash(); flashing = false; }
    }
    render();
  }
  function clearFlash() { if (flashing) { hideFlash(); flashing = false; } }

  function start(sec, { label = '休憩', pap = false, next = null, auto = null, from = null } = {}) {
    clearFlash();
    finishedAt = 0;
    cueText = '';
    state = { endsAt: Date.now() + sec * 1000, total: sec, label: next ? `${label} → 次:${next}` : label, pap, next, auto, from };
    onChange?.(state);
    render();
  }
  function extend(sec) {
    if (!state) return;
    state = { ...state, endsAt: state.endsAt + sec * 1000, total: state.total + sec };
    onChange?.(state);
    loop();
  }
  /** 休憩なしで次へ進む合図(スーパーセットの途中など) */
  function cue(text) {
    clearFlash();
    state = null; finishedAt = 0;
    cueText = text; cueAt = Date.now();
    onChange?.(null);
    render();
  }
  /** 休憩中に「自動で始める」を切り替えたとき */
  function setAuto(auto) {
    if (!state || state.endsAt <= Date.now()) return;
    state = { ...state, auto };
    onChange?.(state);
  }
  function stop() {
    clearFlash();
    state = null; finishedAt = 0; cueText = '';
    onChange?.(null);
    render();
  }

  tick = setInterval(loop, 250);
  render();
  return { el, start, stop, cue, setAuto, destroy: () => { clearInterval(tick); clearFlash(); } };
}
