// 推移を重ねるグラフ(系統A・Bの2つまで。実数の表示では A=左の目盛り、B=右の目盛り)
// lines: [{ key, name, color, dash: 'solid'|'dash'|'dot', pointsOnly, step, axis: 'left'|'right', invert, points: [{ date, y, text }] }]
//   points[].text は、タップしたときに出す値の文字(例:「32.45秒」)。なければ axes の format で y を出す
// axes: { left: { label, format, color? }, right: { label, format, color? } | null }(color は目盛りの文字の色。線と同じ色にして、どちらの目盛りで読むかを分かりやすく)
// 目盛り:縦はきりの良い値ごとに横線と数字(目標のグラフと同じ決め方)、横は週・月・季節ごとに縦線と日付。
// グラフのどこをタップしても一番近い点を選び、日付・系統・値の札を出す。指でなぞると選ぶ点が移る
import { niceStep } from './miniChart.js';

const NS = 'http://www.w3.org/2000/svg';
const DASH = { solid: '', dash: '8 5', dot: '2 5' };
const toDay = (d) => Date.UTC(...d.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) / 86400000;
const fromDay = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 目盛りの数字:整数なら小数を省く(30.00 → 30、1:02.00 → 1:02) */
function tickText(format, v) {
  const t = format(v);
  return Number.isInteger(Math.round(v * 1000) / 1000) ? String(t).replace(/\.0+(?=\D*$)/, '') : t;
}

/** 横軸の目盛り(日付)。期間の長さで 週 / 月 / 3か月 / 1年 ごと */
export function dateTicks(x0, x1) {
  const span = x1 - x0;
  const out = [];
  const first = fromDay(Math.ceil(x0));
  let [y, m] = first.split('-').map(Number);
  if (span <= 50) {
    // 週ごと(月曜)
    let d = Math.ceil(x0);
    while (new Date(d * 86400000).getUTCDay() !== 1) d++;
    for (; d <= x1; d += 7) out.push({ day: d, kind: 'week' });
    return out;
  }
  const every = span <= 400 ? 1 : span <= 1100 ? 3 : 12;
  // 最初の目盛りの月(every の区切りにそろえる)
  m = m + 1;
  if (m > 12) { m = 1; y++; }
  while ((m - 1) % every !== 0) { m++; if (m > 12) { m = 1; y++; } }
  for (;;) {
    const d = toDay(`${y}-${String(m).padStart(2, '0')}-01`);
    if (d > x1) break;
    out.push({ day: d, kind: every === 12 ? 'year' : 'month', y, m });
    m += every;
    while (m > 12) { m -= 12; y++; }
  }
  return out;
}

function tickLabel(t, prev) {
  const d = fromDay(t.day);
  const [y, m, day] = d.split('-').map(Number);
  if (t.kind === 'week') return `${m}/${day}`;
  if (t.kind === 'year') return String(y);
  // 月:年の初め(1月)と最初の目盛りは年も
  return m === 1 || !prev ? `${y}/${m}` : `${m}月`;
}

export function overlayChart({ lines, axes, label = '推移を重ねたグラフ', zeroLine = false }) {
  const W = 340, H = 220, T = 16, B = 22;
  const L = 40, R = axes.right ? 40 : 10;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'overlay-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);

  const all = lines.flatMap((l) => l.points);
  if (!all.length) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="12" fill="var(--muted)">この期間の記録がありません</text>`;
    return svg;
  }
  let x0 = Math.min(...all.map((p) => toDay(p.date))), x1 = Math.max(...all.map((p) => toDay(p.date)));
  if (x0 === x1) { x0 -= 3; x1 += 3; }
  const X = (d) => L + ((typeof d === 'number' ? d : toDay(d)) - x0) / (x1 - x0) * (W - L - R);

  // 縦軸(左右)ごとの範囲。きりの良い目盛りにそろえる
  const range = (side) => {
    const vs = lines.filter((l) => (l.axis || 'left') === side).flatMap((l) => l.points.map((p) => p.y));
    if (!vs.length) return null;
    let lo = Math.min(...vs), hi = Math.max(...vs);
    if (zeroLine) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const step = niceStep((hi - lo) || Math.abs(hi) * 0.05 || 1, 5);
    let a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    if (b - a < step) { a -= step; b += step; }
    return { lo: a, hi: b, step, invert: lines.some((l) => (l.axis || 'left') === side && l.invert) };
  };
  const ranges = { left: range('left'), right: range('right') };
  const Y = (v, side = 'left') => {
    const r = ranges[side];
    const t = (v - r.lo) / (r.hi - r.lo);
    return r.invert ? T + t * (H - T - B) : H - B - t * (H - T - B);
  };

  let html = '';
  // 縦の目盛り:片方(ふだんは左。左に線がなければ右)は目盛りに横線と数字。もう片方は数字だけ
  const gridSide = ranges.left && axes.left ? 'left' : 'right';
  for (const side of ['left', 'right']) {
    const r = ranges[side];
    const ax = axes[side];
    if (!r || !ax) continue;
    const fill = ax.color || 'var(--muted)';
    const n = Math.round((r.hi - r.lo) / r.step);
    const every = Math.max(1, Math.ceil(12 / ((H - T - B) / n)));
    for (let i = 0; i <= n; i++) {
      const v = Math.round((r.lo + i * r.step) * 1000) / 1000;
      const y = Y(v, side);
      if (side === gridSide) html += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-opacity="0.22" stroke-width="1"/>`;
      if (side === 'right') html += `<line x1="${W - R}" x2="${W - R + 3}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-opacity="0.5"/>`;
      if (i % every !== 0) continue;
      html += `<text x="${side === 'left' ? L - 4 : W - R + 5}" y="${y + 3.5}" text-anchor="${side === 'left' ? 'end' : 'start'}" font-size="10" fill="${fill}" font-family="Barlow Condensed, sans-serif">${esc(tickText(ax.format, v))}</text>`;
    }
    // 単位の見出しは、グラフの外の端から内向きに書く(長い単位でも切れないように)
    if (ax.label) html += `<text x="${side === 'left' ? 2 : W - 2}" y="${T - 5}" text-anchor="${side === 'left' ? 'start' : 'end'}" font-size="9.5" font-weight="700" fill="${fill}">${esc(ax.label)}</text>`;
  }
  if (zeroLine && ranges.left) html += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--text-2)" stroke-width="1" opacity="0.6"/>`;
  // 横の目盛り:縦線と日付。文字は重ならないように間引く(36 以上あける)
  let lastX = -Infinity;
  let prevLabel = null;
  for (const t of dateTicks(x0, x1)) {
    const x = X(t.day);
    const strong = t.kind === 'year' || (t.kind === 'month' && t.m === 1);
    html += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="var(--text-2)" stroke-opacity="${strong ? 0.4 : 0.16}" stroke-width="1"/>`;
    if (x - lastX < 36 || x > W - R - 10) continue;
    html += `<text x="${x}" y="${H - 7}" text-anchor="middle" font-size="10" fill="var(--muted)" font-family="Barlow Condensed, sans-serif">${esc(tickLabel(t, prevLabel))}</text>`;
    lastX = x; prevLabel = t;
  }
  html += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="none" stroke="var(--line)"/>`;

  // 線と点。タップで選べる点も集める
  const targets = [];
  for (const l of lines) {
    const side = l.axis || 'left';
    if (!ranges[side] || !l.points.length) continue;
    const pts = l.points.map((p) => [X(p.date), Y(p.y, side)]);
    l.points.forEach((p, i) => targets.push({ x: pts[i][0], y: pts[i][1], line: l, p, side }));
    if (l.step) {
      // 目標値の段差:次の目標の日まで横に引く
      let d = '';
      pts.forEach(([x, y], i) => {
        const nx = i < pts.length - 1 ? pts[i + 1][0] : W - R;
        d += `${i ? 'L' : 'M'}${x},${y} L${nx},${y} `;
      });
      html += `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="2" stroke-dasharray="6 4" opacity="0.9"/>`;
      continue;
    }
    if (!l.pointsOnly && pts.length > 1) {
      html += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${l.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${DASH[l.dash] || ''}"/>`;
    }
    const r = l.pointsOnly ? 4 : 3;
    html += pts.map(([x, y]) => (l.marker === 'square'
      ? `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" fill="${l.color}"/>`
      : `<circle cx="${x}" cy="${y}" r="${r}" fill="${l.color}"/>`)).join('');
  }
  html += '<g class="oc-cursor" pointer-events="none"></g>';
  svg.innerHTML = html;
  attachCursor(svg, { targets, axes, W, H, T, B, L, R });
  return svg;
}

/** タップ・なぞりで一番近い点を選び、札を出す */
function attachCursor(svg, { targets, axes, W, H, T, B, L, R }) {
  if (!targets.length) return;
  const g = svg.querySelector('.oc-cursor');
  let selected = null;
  const toLocal = (e) => {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };
  const pick = (pos) => {
    // 横の近さを重く見る(同じ日付のあたりの点を選びやすく)。縦は少しだけ
    let best = null, bd = Infinity;
    for (const t of targets) {
      const d = (t.x - pos.x) ** 2 + ((t.y - pos.y) * 0.35) ** 2;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  };
  const show = (t) => {
    if (!t || t === selected) return;
    selected = t;
    const [yy, mm, dd] = t.p.date.split('-').map(Number);
    const value = t.p.text ?? axes[t.side]?.format(t.p.y) ?? String(t.p.y);
    const name = t.line.name || '';
    g.innerHTML = `<line x1="${t.x}" x2="${t.x}" y1="${T}" y2="${H - B}" stroke="var(--text)" stroke-opacity="0.55" stroke-width="1"/>`
      + `<circle cx="${t.x}" cy="${t.y}" r="6.5" fill="none" stroke="var(--text)" stroke-width="2"/>`
      + '<rect class="oc-tip-bg" rx="6" fill-opacity="0.92" fill="var(--card-deep)" stroke="var(--line-strong)"/>'
      + `<text class="oc-tip" font-size="11" fill="var(--text)"><tspan class="oc-tip-1" font-weight="700" fill="${t.line.color}">${esc(name)}</tspan>`
      + `<tspan class="oc-tip-2" font-family="Barlow Condensed, sans-serif" font-size="14" font-weight="700">${esc(value)}</tspan>`
      + `<tspan class="oc-tip-3" fill="var(--muted)">${yy}/${mm}/${dd}</tspan></text>`;
    const s1 = g.querySelector('.oc-tip-1'), s2 = g.querySelector('.oc-tip-2'), s3 = g.querySelector('.oc-tip-3');
    // 名前 → 値 → 日付 の3行。札は点の反対側(左右)に、グラフの上の方に置く
    const pad = 7;
    let w = 0;
    try { w = Math.max(s1.getComputedTextLength(), s2.getComputedTextLength(), s3.getComputedTextLength()); } catch { w = 120; }
    w = Math.min(w + pad * 2, W - L - R - 8);
    const hgt = 54;
    const left = t.x > (L + W - R) / 2;
    const bx = left ? Math.max(L + 4, t.x - 10 - w) : Math.min(W - R - 4 - w, t.x + 10);
    const by = t.y - T < hgt + 8 && t.y + hgt + 8 < H - B ? t.y + 10 : T + 4;
    const bg = g.querySelector('.oc-tip-bg');
    bg.setAttribute('x', bx); bg.setAttribute('y', by); bg.setAttribute('width', w); bg.setAttribute('height', hgt);
    for (const [s, dy] of [[s1, 15], [s2, 33], [s3, 48]]) { s.setAttribute('x', bx + pad); s.setAttribute('y', by + dy); }
    svg.setAttribute('aria-label', `${name} ${yy}年${mm}月${dd}日 ${value}`);
  };
  let dragging = false;
  svg.style.touchAction = 'pan-y';
  svg.addEventListener('pointerdown', (e) => {
    const pos = toLocal(e);
    if (!pos) return;
    dragging = true;
    try { svg.setPointerCapture(e.pointerId); } catch { /* 何もしない */ }
    selected = null;
    show(pick(pos));
  });
  svg.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const pos = toLocal(e);
    if (pos) show(pick(pos));
  });
  const end = () => { dragging = false; };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
}

/** 凡例の小さな見本(線の形と色) */
export function lineSwatch({ color, dash, pointsOnly, step }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '30'); svg.setAttribute('height', '12'); svg.setAttribute('viewBox', '0 0 30 12'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = pointsOnly
    ? `<circle cx="8" cy="6" r="3.5" fill="${color}"/><circle cx="22" cy="6" r="3.5" fill="${color}"/>`
    : `<line x1="1" x2="29" y1="6" y2="6" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${step ? '6 4' : (DASH[dash] || '')}"/>`;
  return svg;
}
