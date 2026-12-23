// 指標の「栄養」の欄(0.78.0、2026-12-23 依頼者の依頼):1日のたんぱく質の棒と目標の線、期間のまとめ。
// 30日は1日ごと、90日以上は週の平均(1日ごとの上下が大きく、長い期間では読めないため)
import { h } from '../dom.js';
import { barChart } from './barChart.js';
import { dailyIntakes, weeklyProtein, weightAt, nutritionStats, proteinTarget, MIN_WEEK_DAYS } from '../../domain/nutrition.js';
import { weekStart } from '../../domain/swimPractice.js';
import { shiftDate, fmt } from '../../domain/calc.js';

const RANGES = [[30, '30日'], [90, '90日'], [365, '1年'], [0, 'すべて']];
let range = 30; // アプリを開いている間だけ覚える

const md = (d) => { const [, m, day] = d.split('-').map(Number); return `${m}/${day}`; };

/** rows:栄養の記録すべて、weights:体重 [{ date, kg }] 古い順、perKg:体重1kgあたりの目標 g */
export function nutritionTrend({ rows, weights, perKg, today }) {
  const card = h('section', { class: 'card nutri-trend', 'aria-label': '栄養の推移' });
  const daily = dailyIntakes(rows);
  const first = daily[0]?.date || today;
  const targetOf = (date) => proteinTarget(weightAt(weights, date), perKg);

  function makeSlots(from) {
    if (range === 30) {
      const by = new Map(daily.map((d) => [d.date, d]));
      return Array.from({ length: 30 }, (_, i) => {
        const date = shiftDate(from, i);
        const wd = new Date(`${date}T00:00`).getDay();
        return { key: date, value: by.get(date)?.total ?? null, target: targetOf(date), faint: date === today, tick: wd === 1 ? md(date) : null,
          text: `${md(date)}(${'日月火水木金土'[wd]})${date === today ? ' 途中' : ''}` };
      });
    }
    const by = new Map(weeklyProtein(daily, today).map((w) => [w.date, w]));
    const out = [];
    let year = null;
    for (let k = weekStart(from); k <= today; k = shiftDate(k, 7)) {
      const w = by.get(k);
      const [y, m, day] = k.split('-').map(Number);
      const end = shiftDate(k, 6);
      out.push({ key: k, value: w?.value ?? null, target: targetOf(end < today ? end : today), faint: !!w && w.days < MIN_WEEK_DAYS,
        tick: day <= 7 ? (y === year ? `${m}月` : `${y}/${m}`) : null, text: `${y === Number(today.slice(0, 4)) ? '' : `${y}/`}${md(k)} からの週(${w?.days ?? 0}日分の平均)` });
      if (day <= 7) year = y;
    }
    return out;
  }

  function draw() {
    // 記録を始める前の空きは出さない(30日は、抜けた日が分かるようにそのまま)。短くても5週は出す
    const start = range ? shiftDate(today, -(range - 1)) : first;
    const early = shiftDate(today, -28);
    const from = range === 30 ? start : [start, first < early ? first : early].sort().pop();
    const slots = makeSlots(from);
    const st = nutritionStats(daily, { from: range ? start : '', today, targetOf });
    const info = h('p', { class: 'nutri-pick', 'aria-live': 'polite' });
    const tell = (s) => info.replaceChildren(h('span', { class: 'label' }, s.text), h('span', { class: 'num' }, `${fmt(s.value)}g`),
      s.target != null ? h('span', { class: 'label' }, `目標 ${s.target}g`) : '');
    const last = slots.filter((s) => s.value != null).pop();
    if (last) tell(last);
    const cell = (k, v, sub) => h('div', { class: 'cb' }, h('span', { class: 'k' }, k), h('span', { class: 'num' }, v, sub ? h('span', { class: 'k' }, sub) : null));
    card.replaceChildren(...[
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': '期間' }, RANGES.map(([v, l]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(range === v), onclick: () => { range = v; draw(); },
      }, l))),
      last ? info : null,
      last ? barChart({ slots, picked: last.key, onPick: tell, label: `たんぱく質の${range === 30 ? '1日ごと' : '週の平均'}の推移` })
        : h('p', { class: 'empty', style: { padding: '24px 8px' } }, daily.length && range !== 30 ? 'この期間に、昨日までのたんぱく質の記録がありません。' : 'この期間の、たんぱく質の記録がありません。ホームの栄養カードで記録します。'),
      h('div', { class: 'calc-box nutri-stats' },
        cell('平均', st.average == null ? '—' : fmt(st.average), st.average == null ? '' : 'g'),
        cell('目標に届いた', st.reachedDays == null ? '—' : String(st.reachedDays), st.reachedDays == null ? '' : `/${st.proteinDays}日`),
        cell('クレアチン', String(st.creatineDays), '日')),
      h('p', { class: 'hint' }, [
        '平均と日数は昨日までの分です。記録のない日は数えません。',
        range === 30 ? '' : `薄い棒は、記録が${MIN_WEEK_DAYS}日に満たない週です。`,
        weights.length ? `破線は目標(その頃の体重 × ${Number(perKg).toFixed(1)}g)です。` : '体重を記録すると、目標の線が出ます。',
      ].join(''))].filter(Boolean));
  }
  draw();
  return card;
}
