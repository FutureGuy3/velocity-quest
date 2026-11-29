// 小さな推移のグラフ(1つの指標とその目標を見るためのもの。複数の指標を重ねるグラフは段階2)
// 横軸は日付、縦軸は値。better = 'lower' のときは縦軸を上下反対にして「上ほど良い」にそろえる
import { fmt } from '../../domain/calc.js';

const NS = 'http://www.w3.org/2000/svg';
/** きりの良い目盛りの幅(1・2・5 × 10^n)。目盛りが maxTicks 本以下になる最小の幅 */
export function niceStep(range, maxTicks = 7) {
  if (!(range > 0)) return 1;
  const raw = range / maxTicks;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
/** 日付の表示(年が違う・年をまたぐときは年も)'2019/8/4' */
function dateLabel(d, withYear) {
  const [y, m, day] = d.split('-').map(Number);
  return withYear ? `${y}/${m}/${day}` : `${m}/${day}`;
}
const toDay = (d) => Date.UTC(...d.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) / 86400000;

/**
 * points: 値の点 [{ date, value }](線で結ぶ)
 * steps:  目標値の段差 [{ from, to, value, result }](to が null ならいまの日付まで)
 */
export function miniChart({ points = [], steps = [], better = 'higher', unit = '', format = (v) => fmt(v, 2), today, label, tickStep = null }) {
  const W = 340, H = 180, L = 40, R = 10, T = 12, B = 22;
  const dates = [...points.map((p) => p.date), ...steps.flatMap((s) => [s.from, s.to || today])].filter(Boolean);
  const values = [...points.map((p) => p.value), ...steps.map((s) => s.value)].filter((v) => v != null);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'mini-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label || '推移のグラフ');
  if (!dates.length || !values.length) return svg;

  let x0 = Math.min(...dates.map(toDay)), x1 = Math.max(...dates.map(toDay));
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  // 縦軸:きりの良い目盛り(例:タイムなら 1秒刻み)。軸の範囲も目盛りにそろえる
  const vMin = Math.min(...values), vMax = Math.max(...values);
  // tickStep(例:タイムは1秒)があれば、線が多くなりすぎない範囲(30本まで)でその刻みで線を引く
  const auto = niceStep((vMax - vMin) || Math.abs(vMax) * 0.05 || 1);
  const step = tickStep && (vMax - vMin) / tickStep <= 30 ? tickStep : auto;
  let y0 = Math.floor(vMin / step) * step, y1 = Math.ceil(vMax / step) * step;
  if (y1 - y0 < step) { y0 -= step; y1 += step; }
  const X = (d) => L + ((toDay(d) - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => {
    const r = (v - y0) / (y1 - y0);
    return better === 'lower' ? T + r * (H - T - B) : H - B - r * (H - T - B);
  };

  let html = '';
  // 縦軸の目盛り線(きりの良い値ごと)。整数の目盛りは小数を省く(30.00 → 30、1:02.00 → 1:02)
  const tickText = (v) => {
    const t = format(v);
    return Number.isInteger(Math.round(v * 1000) / 1000) ? String(t).replace(/\.0+(?=\D*$)/, '') : t;
  };
  const n = Math.round((y1 - y0) / step);
  // 線はすべての目盛りに。数字は重ならないよう、間が詰まるときは間引く(12px 以上あける)
  const every = Math.max(1, Math.ceil(12 / ((H - T - B) / n)));
  for (let i = 0; i <= n; i++) {
    const v = Math.round((y0 + i * step) * 1000) / 1000;
    html += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--text-2)" stroke-opacity="0.22" stroke-width="1"/>`;
    if (i % every === 0) html += `<text x="${L - 4}" y="${Y(v) + 3.5}" text-anchor="end" font-size="10" fill="var(--muted)" font-family="Barlow Condensed, sans-serif">${tickText(v)}</text>`;
  }
  // 年の切り替わり(1月1日)に縦線と年。近すぎる年の文字は省く
  const firstDate = dates.reduce((a, b) => (a < b ? a : b));
  const lastDate = dates.reduce((a, b) => (a > b ? a : b));
  const fy = Number(firstDate.slice(0, 4)), ly = Number(lastDate.slice(0, 4));
  let lastLabelX = -Infinity;
  for (let y = fy + 1; y <= ly; y++) {
    const x = X(`${y}-01-01`);
    html += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="var(--text-2)" stroke-opacity="0.45" stroke-width="1"/>`;
    if (x - lastLabelX >= 26) {
      html += `<text x="${x + 3}" y="${T + 9}" font-size="10" fill="var(--text-2)" font-family="Barlow Condensed, sans-serif">${y}</text>`;
      lastLabelX = x;
    }
  }
  // 日付(両端)。今年以外・年をまたぐときは年も付ける
  const thisYear = Number((today || lastDate).slice(0, 4));
  const withYear = fy !== ly || fy !== thisYear;
  html += `<text x="${L}" y="${H - 6}" font-size="10" fill="var(--muted)">${dateLabel(firstDate, withYear)}</text>`;
  html += `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="10" fill="var(--muted)">${dateLabel(lastDate, withYear)}</text>`;

  // 目標値の段差(破線)。達成した目標は丸印
  // いまの目標(終えた日のない最後の段差)は、横いっぱいに薄い破線と「目標 29.99」で示す(期間が長いと段差が短すぎて見えないため)
  const cur = steps.filter((s) => !s.result).pop(); // いまの目標:まだ達成・変更で閉じていない最後の目標
  if (cur) {
    const y = Y(cur.value);
    html += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-opacity="0.5" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    html += `<text x="${W - R}" y="${y + 12}" text-anchor="end" font-size="10" fill="var(--text-2)" font-family="Barlow Condensed, sans-serif">目標 ${format(cur.value)}</text>`;
  }
  for (const s of steps) {
    // 同じ日に立てて終えた目標も見えるよう、最低 10 の長さで描く(右端にはみ出すときは左へずらす)
    const y = Y(s.value);
    let xa = X(s.from);
    if (xa + 10 > W - R) xa = W - R - 10;
    const xb = Math.min(W - R, Math.max(X(s.to || today), xa + 10));
    html += `<line x1="${xa}" x2="${xb}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-width="2" stroke-dasharray="6 4"/>`;
    if (s.result === 'achieved') html += `<circle cx="${xb}" cy="${y}" r="4" fill="var(--bg)" stroke="var(--text-2)" stroke-width="2"/>`;
  }
  // 値の線と点
  if (points.length) {
    const pts = points.map((p) => [X(p.date), Y(p.value)]);
    if (pts.length > 1) html += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>`;
    html += pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="var(--accent)"/>`).join('');
  }
  svg.innerHTML = html;
  return svg;
}
