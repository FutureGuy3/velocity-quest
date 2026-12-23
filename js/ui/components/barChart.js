// 棒のグラフ(0.78.0。栄養の推移)。0 から始まる棒と、目標の横線。
// slots: [{ key, value(記録がなければ null), target, faint(途中の日・記録の少ない週は薄く), tick(横軸の文字) }] 左から古い順
// 押す・なぞると、値のある一番近い棒を選び、onPick(slot) で知らせる
import { niceStep } from './miniChart.js';

const NS = 'http://www.w3.org/2000/svg';

export function barChart({ slots, label, onPick, picked = null }) {
  const W = 340, H = 180, L = 34, R = 6, T = 12, B = 22;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'overlay-chart bar-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const top = Math.max(1, ...slots.flatMap((s) => [s.value ?? 0, s.target ?? 0]));
  const step = niceStep(top, 5);
  const max = Math.ceil(top / step) * step;
  const w = (W - L - R) / slots.length;
  const bw = Math.min(26, Math.max(1.5, w * 0.72));
  const X = (i) => L + w * (i + 0.5);
  const Y = (v) => H - B - (v / max) * (H - T - B);

  let html = '';
  for (let v = 0; v <= max; v += step) {
    html += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--text-2)" stroke-opacity="${v ? 0.22 : 0.6}"/>`
      + `<text x="${L - 4}" y="${Y(v) + 3.5}" text-anchor="end" font-size="10" fill="var(--muted)" font-family="Barlow Condensed, sans-serif">${v}</text>`;
  }
  let lastX = -Infinity;
  slots.forEach((s, i) => {
    if (s.value != null) html += `<rect data-i="${i}" x="${X(i) - bw / 2}" y="${Y(s.value)}" width="${bw}" height="${Math.max(1, H - B - Y(s.value))}" rx="${Math.min(3, bw / 4)}" fill="var(--accent)" fill-opacity="${s.faint ? 0.4 : 1}"/>`;
    if (s.tick && X(i) - lastX >= 40 && X(i) <= W - R - 8) {
      html += `<text x="${X(i)}" y="${H - 7}" text-anchor="middle" font-size="10" fill="var(--muted)" font-family="Barlow Condensed, sans-serif">${s.tick}</text>`;
      lastX = X(i);
    }
  });
  // 目標:体重に合わせて段になる(棒の上に重ねる)
  let d = '';
  slots.forEach((s, i) => { if (s.target != null) d += `${slots[i - 1]?.target != null ? 'L' : 'M'}${L + w * i},${Y(s.target)} L${L + w * (i + 1)},${Y(s.target)} `; });
  if (d) html += `<path d="${d}" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  html += '<rect class="bar-pick" fill="none" stroke="var(--text)" stroke-width="1.5" rx="3" visibility="hidden" pointer-events="none"/>';
  svg.innerHTML = html;

  const mark = svg.querySelector('.bar-pick');
  let cur = -1;
  const select = (i, tell = true) => {
    if (i < 0 || i === cur) return;
    cur = i;
    const y = Y(slots[i].value);
    for (const [k, v] of Object.entries({ x: X(i) - bw / 2 - 2, y: y - 2, width: bw + 4, height: H - B - y + 4, visibility: 'visible' })) mark.setAttribute(k, v);
    if (tell) onPick?.(slots[i]);
  };
  const at = (e) => {
    const m = svg.getScreenCTM();
    if (!m) return;
    const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()).x;
    let best = -1;
    slots.forEach((s, i) => { if (s.value != null && (best < 0 || Math.abs(X(i) - x) < Math.abs(X(best) - x))) best = i; });
    select(best);
  };
  svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || e.buttons) at(e); });
  select(slots.findIndex((s) => s.key === picked && s.value != null), false);
  return svg;
}
