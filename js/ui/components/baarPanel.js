// Baar プロトコルの設定(目的・負荷の目安・部位・前回からの時間)。トレーニングの画面とルーティンの編集で同じものを使う
import { h } from '../dom.js';
import { BAAR, BAAR_MODES, BAAR_PARTS } from '../../domain/recordTypes.js';
import { openGuide } from '../screens/guide.js';

/** 前回の Baar からの時間の文(6時間あけると効果的)。ジムでも日常でも、最後に完了した Baar から数える */
export function baarSinceText(lastAt, now = Date.now()) {
  if (!lastAt) return { text: '前回の Baar:まだ記録がありません', ok: true };
  const mins = Math.floor((now - new Date(lastAt).getTime()) / 60000);
  if (mins < 0) return { text: '', ok: true };
  const ago = mins >= 60 * 48 ? `${Math.floor(mins / 1440)}日前` : `${Math.floor(mins / 60)}時間${mins % 60}分前`;
  if (mins >= 360) return { text: `前回の Baar:${ago}。6時間以上あいています`, ok: true };
  const left = 360 - mins;
  return { text: `前回の Baar:${ago}。6時間まであと${Math.floor(left / 60)}時間${left % 60}分(続けて行うと効果が小さい)`, ok: false };
}

/**
 * baar:{ part, purpose }。onPurpose(purpose) / onPart(part) で保存は呼び出し側。lastAt は前回の Baar の完了時刻
 * extra は、その画面だけの欄(トレーニングのサプリのチェックや痛みの記録)
 */
export function baarPanel({ baar, idKey, lastAt, onPurpose, onPart, extra = [] }) {
  const purpose = BAAR_MODES[baar.purpose] ? baar.purpose : BAAR.purpose;
  const mode = BAAR_MODES[purpose];
  const part = baar.part || BAAR.part;
  const parts = BAAR_PARTS.includes(part) ? BAAR_PARTS : [part, ...BAAR_PARTS];
  const since = baarSinceText(lastAt);
  return h('div', { class: 'baar-box' },
    h('button', { type: 'button', class: 'link-btn', style: { alignSelf: 'flex-start' }, onclick: () => openGuide('baar') }, 'Baar プロトコルとは'),
    since.text ? h('p', { class: `hint baar-since${since.ok ? '' : ' warn'}` }, since.text) : null,
    h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Baar の目的' },
      Object.entries(BAAR_MODES).map(([k, m]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(purpose === k), onclick: () => onPurpose(k),
      }, m.label))),
    h('p', { class: 'hint' }, `${mode.seconds}秒 × ${mode.sets}セット、休憩${mode.restSec / 60}分。${mode.load}`),
    ...extra,
    h('div', { class: 'baar-part' },
      h('label', { for: `baar-part-${idKey}` }, '部位'),
      h('select', { id: `baar-part-${idKey}`, class: 'select', onchange: (e) => onPart(e.target.value) },
        parts.map((p) => h('option', { value: p, selected: p === part }, p)))));
}
