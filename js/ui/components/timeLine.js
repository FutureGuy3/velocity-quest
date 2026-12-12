// スイム練習のタイム1本の簡略表記の行(0.54.0)。練習の画面のブロックと、履歴の一覧のカードで使う。
// 1段目:種目・タイム・計測。2段目:スタート・水着(・テンポ・器具は使ったときだけ)。ブロックの設定と違うところはオレンジ(.diff)。
import { h, icon } from '../dom.js';
import { practiceTimeParts } from '../../domain/swim.js';
import { formatSeconds } from '../../domain/calc.js';

const word = (p, last) => h('span', { class: `nb${p.diff ? ' diff' : ''}` }, last ? p.text : `${p.text}・`);

/** 中身(番号・種目・タイム・条件)。ref はブロックの条件とテンポ(違うところをオレンジに) */
function cells(t, ref, n) {
  const p = practiceTimeParts(t.conditions, t.tempo, ref);
  const bad = t.valid === false;
  return [
    h('span', { class: 'n' }, n != null ? String(n) : ''),
    h('span', { class: 'ev' }, p.event.map((x, i) => h('span', { class: x.diff ? 'diff' : '' }, i ? ` ${x.text}` : x.text))),
    h('span', { class: `num t${bad ? ' invalid' : ''}` }, formatSeconds(t.seconds)),
    h('span', { class: 'tm' }, bad ? '無効・' : null, p.timing.text),
    h('span', { class: 'ex' }, p.extras.map((x, i, a) => word(x, i === a.length - 1))),
  ];
}

/** 練習の画面:押すとタイムを直す行の一覧 */
export function practiceTimeRows(times, ref, onPick) {
  return h('div', { class: 'pt-list' }, times.map((t, i) => h('button', {
    type: 'button', class: `pt-row${t.valid === false ? ' invalid' : ''}`, onclick: () => onPick(t),
    'aria-label': `${i + 1}本目 ${formatSeconds(t.seconds)} を直す`,
  }, ...cells(t, ref, i + 1), h('span', { class: 'go', 'aria-hidden': 'true' }, icon('forward', 16)))));
}

/** 履歴の一覧のカード:押せない行(max 本を超えたら max-1 本と「ほか○本」) */
export function practiceTimeLines(times, max = 8) {
  const shown = times.length > max ? times.slice(0, max - 1) : times;
  return h('div', { class: 'pt-list hist' },
    shown.map((t) => h('div', { class: `pt-row${t.valid === false ? ' invalid' : ''}` }, ...cells(t, null, null))),
    times.length > shown.length ? h('span', { class: 'more' }, `ほか${times.length - shown.length}本`) : null);
}
