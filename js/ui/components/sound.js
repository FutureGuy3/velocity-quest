// タイマーの音(オプション。既定は鳴らさない)。この端末で覚える。
// 最後の5秒は短い音を1秒ごと、GO / STOP は長めの音。Web Audio で作るので音のファイルは要らない。
// スマホのブラウザは、画面に触れたときでないと音を出す準備ができないので、タップのたびに準備しておく。
// iPhone はマナーモード(消音)のときは鳴らない(ほかのアプリの音楽を止めないための既定の動き)。

const KEY = 'vq.timerSound';
let ctx = null;

export function isSoundOn() {
  try { return localStorage.getItem(KEY) === 'on'; } catch { return false; }
}

export function setSoundOn(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* 何もしない */ }
  if (on) { unlock(); beep('tick'); }
}

function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx.state !== 'running') ctx.resume();
  } catch { /* 何もしない */ }
}

// タップのたびに音の準備(音がオンのときだけ)
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { if (isSoundOn()) unlock(); }, { capture: true, passive: true });
}

/** kind: 'tick'(5〜1)/ 'end'(GO・STOP) */
export function beep(kind = 'tick') {
  if (!isSoundOn() || !ctx || ctx.state !== 'running') return;
  try {
    const tones = kind === 'end' ? [[0, 1320, 0.18], [0.24, 1320, 0.45]] : [[0, 880, 0.12]];
    for (const [at, freq, dur] of tones) {
      const t = ctx.currentTime + at;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  } catch { /* 何もしない */ }
}
