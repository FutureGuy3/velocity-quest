// 指標の「総挙上重量」の欄(0.85.0、2026-12-31 依頼者の依頼):ジムの全種目の合計を、週ごとの棒で出す。
// 1回ごとだと、脚の日と上半身の日で大きく上下して傾向が読めないため、週の合計にする
import { h } from '../dom.js';
import { barChart } from './barChart.js';
import { averageWeek } from '../../domain/gymVolume.js';
import { shiftDate, fmt } from '../../domain/calc.js';

const RANGES = [[90, '90日'], [365, '1年'], [0, 'すべて']];
let range = 90; // アプリを開いている間だけ覚える

const kg = (v) => (v == null ? '—' : fmt(v, 0));

/** weeks:weeklyVolume の結果(古い順。最後が今週) */
export function volumeTrend({ weeks, today }) {
  const card = h('section', { class: 'card nutri-trend', 'aria-label': '総挙上重量の推移' });
  const thisYear = today.slice(0, 4);

  function draw() {
    const from = range ? shiftDate(today, -(range - 1)) : '';
    const shown = weeks.filter((w) => shiftDate(w.date, 6) >= from);
    const slots = [];
    // 記録を始めたばかりでも棒が太くなりすぎないように、左に空の週を足して5週は出す
    for (let i = 5 - shown.length; i > 0; i--) slots.push({ key: shiftDate(shown[0].date, -7 * i), value: null });
    slots.push(...shown.map((w) => ({ key: w.date, value: w.value, count: w.count, faint: w.current, current: w.current })));
    let year = null;
    for (const s of slots) {
      const [y, m, d] = s.key.split('-').map(Number);
      s.text = `${String(y) === thisYear ? '' : `${y}/`}${m}/${d} からの週${s.current ? '(途中)' : ''}`;
      if (d <= 7) { s.tick = y === year ? `${m}月` : `${y}/${m}`; year = y; }
    }
    const info = h('p', { class: 'nutri-pick', 'aria-live': 'polite' });
    const tell = (s) => info.replaceChildren(h('span', { class: 'label' }, s.text), h('span', { class: 'num' }, `${kg(s.value)}kg`), h('span', { class: 'label' }, `${s.count}回`));
    const last = slots[slots.length - 1];
    tell(last);
    const cell = (k, v) => h('div', { class: 'cb' }, h('span', { class: 'k' }, k), h('span', { class: 'num' }, kg(v), v == null ? null : h('span', { class: 'k' }, 'kg')));
    card.replaceChildren(
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': '期間' }, RANGES.map(([v, l]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(range === v), onclick: () => { range = v; draw(); },
      }, l))),
      info,
      barChart({ slots, picked: last.key, onPick: tell, label: '総挙上重量の週ごとの推移' }),
      h('div', { class: 'calc-box nutri-stats' },
        cell('今週(途中)', last.value), cell('先週', weeks[weeks.length - 2]?.value ?? null), cell('週の平均', averageWeek(shown))),
      h('p', { class: 'hint' }, 'ジムの全種目の「重さ×回数」の合計です(月曜始まり。計算は履歴の総挙上重量と同じ)。平均には今週を入れず、練習のない週は0で数えます。'),
      h('p', { class: 'hint' }, '練習量の目安で、多いほど良いわけではありません。最大筋力や試合前の時期は減るのが普通です。レッグプレスのような重い種目を足すと大きく増えるので、伸びは「種目の推移」で見てください。'));
  }
  draw();
  return card;
}
