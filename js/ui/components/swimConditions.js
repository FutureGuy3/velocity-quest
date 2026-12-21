// スイムの条件の選び方(プール・距離・泳法…)とテンポトレーナーの欄。タイムを測る画面・タイムを直す画面・ブロックの編集で使う
import { h, toast } from '../dom.js';
import { openValuePad } from './pads.js';
import { CONDITIONS, normalizeConditions } from '../../domain/swim.js';
import { TEMPO_DEFAULT } from '../../domain/swimPractice.js';

/**
 * 条件の行(プール・距離・泳法・スタート・計測・器具・水着)と、「その他」の名前の欄。
 * 押すと onChange(新しい条件) を呼ぶ(描き直しは呼んだ側で)
 */
export function conditionFields(cond, onChange) {
  const set = (patch) => onChange(normalizeConditions({ ...cond, ...patch }));
  return [
    ...CONDITIONS.map((c) => h('div', { class: 'cond-row', role: 'radiogroup', 'aria-label': c.label },
      h('span', { class: 'cond-label' }, c.label),
      h('div', { class: 'cond-opts' },
        c.options.map(([v, label]) => h('button', {
          type: 'button', role: 'radio', class: 'cond-opt', 'aria-checked': String(String(cond[c.key]) === String(v)),
          onclick: () => set({ [c.key]: v }),
        }, label)),
        // 距離は任意の値も入れられる
        c.key === 'distance' ? h('button', {
          type: 'button', role: 'radio', class: 'cond-opt',
          'aria-checked': String(!c.options.some(([v]) => Number(v) === Number(cond.distance))),
          onclick: () => {
            const v = prompt('距離(m)', c.options.some(([x]) => Number(x) === Number(cond.distance)) ? '' : String(cond.distance));
            const n = Math.round(Number(String(v ?? '').normalize('NFKC')));
            if (!v) return;
            if (!(n > 0 && n <= 1500)) { toast('距離は 1〜1500 の数字で入れてください'); return; }
            set({ distance: n });
          },
        }, c.options.some(([v]) => Number(v) === Number(cond.distance)) ? '任意' : `${cond.distance}m(任意)`) : null))),
    cond.gear === 'other' ? h('div', { class: 'field' },
      h('label', { for: 'gear-other' }, '器具名'),
      h('input', { id: 'gear-other', class: 'input', value: cond.gearOther, placeholder: '例:シュノーケル', onchange: (e) => set({ gearOther: e.target.value }) })) : null,
    cond.stroke === 'other' ? h('div', { class: 'field' },
      h('label', { for: 'stroke-other' }, '泳法の名前'),
      h('input', { id: 'stroke-other', class: 'input', value: cond.strokeOther, placeholder: '例:平バタ、IMスライド', onchange: (e) => set({ strokeOther: e.target.value }) })) : null,
  ];
}

/** 「その他」の名前が空なら、知らせる文(よければ null) */
export function conditionProblem(cond) {
  if (cond.gear === 'other' && !cond.gearOther) return '器具の名前を入れてください';
  if (cond.stroke === 'other' && !cond.strokeOther) return '泳法の名前を入れてください';
  return null;
}

/** テンポトレーナーの欄(使わない/使う と、片側1ストロークの秒数) */
export function tempoField(tempo, onChange) {
  const on = tempo != null;
  return h('div', { class: 'field' }, h('span', { class: 'label' }, 'テンポトレーナー'),
    h('div', { class: 'tempo-row' },
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'テンポトレーナー' },
        [[false, '使わない'], [true, '使う']].map(([v, l]) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(on === v), onclick: () => onChange(v ? (tempo ?? TEMPO_DEFAULT) : null),
        }, l))),
      on ? h('button', {
        type: 'button', class: 'cell-btn tempo-val num', 'aria-label': `テンポ ${Number(tempo).toFixed(2)}秒(押して変える)`,
        onclick: () => openValuePad({
          title: 'テンポ(片側1ストロークの秒数)', unit: '秒', value: tempo, start: TEMPO_DEFAULT, steps: [0.01, 0.05, 0.1], min: 0.1,
          onChange: (v) => { if (v != null) onChange(v); },
        }),
      }, Number(tempo).toFixed(2)) : null),
    on ? h('span', { class: 'hint' }, '片側1ストロークの秒数') : null);
}
