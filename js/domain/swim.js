// スイム(水泳)の条件・系統・タイムの決まり。計算は純粋関数で、tests/calc.test.html で確かめる
import { round } from './calc.js';

/** 条件の選択肢(値は保存用の短い記号、label は画面の文字) */
export const CONDITIONS = [
  { key: 'pool', label: 'プール', options: [['short', '短水路'], ['long', '長水路']] },
  // 距離は 15/25/50/100m のほかに任意の距離(m)も入れられる(画面で「任意」を押す)
  { key: 'distance', label: '距離', options: [[15, '15m'], [25, '25m'], [50, '50m'], [100, '100m']] },
  // 泳法の「その他」は名前を書く(平バタ・IMスライドなど)。書いた名前ごとに別の系統
  { key: 'stroke', label: '泳法', options: [['free', '自由形'], ['fly', 'バタフライ'], ['back', '背泳ぎ'], ['breast', '平泳ぎ'], ['im', '個人メドレー'], ['other', 'その他']] },
  { key: 'start', label: 'スタート', options: [['push', '壁を蹴って'], ['dive', '飛び込み']] },
  { key: 'timing', label: '計測', options: [['hand', '手動(指)'], ['buddy', '手動(SW)'], ['video', '動画'], ['official', '大会公式']] }, // 0.54.0:自分(手動)→手動(指)、仲間(手動)→手動(SW)(依頼者)
  { key: 'gear', label: '器具', options: [['none', 'なし'], ['fins', 'フィン'], ['paddles', 'パドル'], ['both', 'フィン+パドル'], ['other', 'その他']] },
  // 水着も系統を分ける(レース水着は練習用より速いため)。練習用のときは、系統の key と名前を水着を足す前と同じにする
  { key: 'suit', label: '水着', options: [['practice', '練習用'], ['race', 'レース水着'], ['zeropos', 'ゼロポジ']] },
];

/** 目標などで選べる泳法(「その他」を除く) */
export const MAIN_STROKES = CONDITIONS.find((c) => c.key === 'stroke').options.filter(([v]) => v !== 'other');

export const DEFAULT_CONDITIONS = { pool: 'short', distance: 25, stroke: 'free', strokeOther: '', start: 'push', timing: 'hand', gear: 'none', gearOther: '', suit: 'practice' };

/** 版5で付けていた系統の自動の名前(計測の表記が「指ウォッチ」「仲間」だったころ)。名前の直しに使う */
export function seriesAutoNameV5(c) {
  const n = normalizeConditions(c);
  const old = { hand: '指ウォッチ', buddy: '仲間', video: '動画', official: '大会公式' };
  const gear = n.gear === 'none' ? '' : `・${n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear)}`;
  return `${optionLabel('pool', n.pool)}${n.distance}m ${optionLabel('stroke', n.stroke)}・${n.start === 'dive' ? '飛び込み' : '壁'}・${old[n.timing] || n.timing}${gear}`;
}

/** 0.54.0 より前の系統の自動の名前(計測が「自分(手動)」「仲間(手動)」だったころ)。名前の直しに使う */
export function seriesAutoNameV053(c) {
  const old = { hand: '自分(手動)', buddy: '仲間(手動)' };
  const n = normalizeConditions(c);
  const name = seriesAutoName(n);
  if (!old[n.timing]) return null;
  return name.replace(`・${optionLabel('timing', n.timing)}`, `・${old[n.timing]}`);
}

export function optionLabel(key, value) {
  const c = CONDITIONS.find((x) => x.key === key);
  const o = c?.options.find(([v]) => String(v) === String(value));
  return o ? o[1] : String(value ?? '');
}

/** 条件をそろえる(足りない項目は既定値) */
export function normalizeConditions(c = {}) {
  const out = { ...DEFAULT_CONDITIONS, ...c };
  out.distance = Number(out.distance);
  out.gearOther = out.gear === 'other' ? String(out.gearOther || '').trim() : '';
  out.strokeOther = out.stroke === 'other' ? String(out.strokeOther || '').trim() : '';
  if (!['practice', 'race', 'zeropos'].includes(out.suit)) out.suit = 'practice';
  return out;
}

/** 泳法の文字(「その他」は書いた名前) */
export function strokeText(c) {
  const n = normalizeConditions(c);
  return n.stroke === 'other' ? (n.strokeOther || 'その他') : optionLabel('stroke', n.stroke);
}
/** 水着の文字(練習用は出さない) */
function suitText(n) { return n.suit === 'practice' ? null : optionLabel('suit', n.suit); }

/**
 * メモ(泳法・器具の「その他」に書いた名前)を比べるための文字(0.55.0)。
 * 全角と半角、大文字と小文字(Bdk・BDK・bDK など)、スペース(前後も途中も)を区別しない
 */
export function memoKey(s) { return String(s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase(); }

/**
 * 系統の key:プール・距離・泳法・スタート・計測方法・器具が同じなら同じ key。
 * 長水路の25m と短水路の25m は別。「その他」は書いた名前まで含めて区別する(表記の揺れは memoKey で吸収)
 */
export function seriesKey(c) {
  const n = normalizeConditions(c);
  return [n.pool, `${n.distance}m`, n.stroke === 'other' ? `other:${memoKey(n.strokeOther)}` : n.stroke, n.start, n.timing, n.gear === 'other' ? `other:${memoKey(n.gearOther)}` : n.gear,
    ...(n.suit === 'practice' ? [] : [`suit:${n.suit}`])].join('|');
}

/** 系統の自動の名前(例:短水路25m 自由形・壁・指ウォッチ) */
export function seriesAutoName(c) {
  const n = normalizeConditions(c);
  const gear = n.gear === 'none' ? '' : `・${n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear)}`;
  const start = n.start === 'dive' ? '飛び込み' : '壁';
  const suit = suitText(n) ? `・${suitText(n)}` : '';
  return `${optionLabel('pool', n.pool)}${n.distance}m ${strokeText(n)}・${start}・${optionLabel('timing', n.timing)}${gear}${suit}`;
}

/** 条件の説明(一覧の小さな文字) */
export function conditionsText(c) {
  const n = normalizeConditions(c);
  return [
    optionLabel('pool', n.pool), `${n.distance}m`, strokeText(n), optionLabel('start', n.start),
    optionLabel('timing', n.timing), n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear), optionLabel('suit', n.suit),
  ].join(' · ');
}

/* ---------- 種目(距離+泳法):条件の違う系統をまとめる単位 ---------- */

/** 条件から種目のキー(例 "50|free")。プール・スタート・計測・器具は問わない */
export function eventKey(c) {
  const n = normalizeConditions(c);
  return `${n.distance}|${n.stroke === 'other' ? `other:${memoKey(n.strokeOther)}` : n.stroke}`;
}
/** 種目の名前(例「50m 自由形」) */
export function eventName(c) {
  const n = normalizeConditions(c);
  return `${n.distance}m ${strokeText(n)}`;
}
/** 種目の中で系統を見分ける短い名前(例「長水路・飛び込み・大会公式」)。種目と同じ部分は省く */
export function seriesShortName(c) {
  const n = normalizeConditions(c);
  return [
    optionLabel('pool', n.pool), optionLabel('start', n.start), optionLabel('timing', n.timing),
    n.gear === 'none' ? null : (n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear)),
    suitText(n),
  ].filter(Boolean).join('・');
}

/** 水泳タイムの目標:どの条件のタイムをベストに数えるか(既定は大会公式だけ。プールは any = どちらでも) */
export const SWIM_GOAL_DEFAULT = { distance: 50, stroke: 'free', pool: 'long', timings: ['official'] };
export function matchesSwimGoal(conditions, m) {
  const n = normalizeConditions(conditions);
  const g = { ...SWIM_GOAL_DEFAULT, ...(m || {}) };
  return Number(n.distance) === Number(g.distance) && n.stroke === g.stroke
    && n.gear === 'none' // 器具を使ったタイムは数えない(0.71.0。器具ありの目標は「練習の系統」で作る)
    && (g.pool === 'any' || n.pool === g.pool)
    && (g.timings || []).includes(n.timing);
}
/** 水泳タイムの目標の自動の名前(例「長水路 50m 自由形」) */
export function swimGoalName(m) {
  const g = { ...SWIM_GOAL_DEFAULT, ...(m || {}) };
  return `${g.pool === 'any' ? '' : `${optionLabel('pool', g.pool)} `}${g.distance}m ${optionLabel('stroke', g.stroke)}`;
}

/** 系統の色(新しい系統に順に割り当てる) */
export const SERIES_COLORS = ['#5AB4FF', '#F5C542', '#3DDC97', '#E58BF0', '#FF8A4C', '#A3E635', '#F87171', '#C4B5FD'];

/**
 * 同じ練習・同じ系統のタイムのまとめ(記録した順に渡す)。無効の本は除く。
 * 打ち切りの判定(以前の「最初の3本の平均より3%遅い」)は 0.25.0 で外した(その場で泳ぐ人が判断する)
 * times: [{ seconds, valid }] → { best, average, validCount, total }
 */
export function timesSummary(times) {
  const counted = times.filter((t) => t.valid !== false && Number.isFinite(Number(t.seconds))).map((t) => Number(t.seconds));
  return {
    best: counted.length ? Math.min(...counted) : null,
    average: counted.length ? round(counted.reduce((a, b) => a + b, 0) / counted.length, 3) : null,
    validCount: counted.length,
    total: times.length,
  };
}

/** 1回の練習の代表値:'best'=最高(最も速い)、'average'=有効な本数の平均 */
export function sessionValue(times, mode = 'best') {
  const info = timesSummary(times);
  return mode === 'average' ? info.average : info.best;
}

/**
 * 重ねるグラフの値の直し方
 * points: [{ date, value }](日付順) better: 'lower' | 'higher'
 *  shape:最初の値を0、期間内の最も良い値を100
 *  rate :最初の値からの改善率(%)。タイムは縮むほど、重さは増えるほどプラス
 */
export function toShape(points, better = 'higher') {
  if (!points.length) return [];
  const first = points[0].value;
  const vals = points.map((p) => p.value);
  const best = better === 'lower' ? Math.min(...vals) : Math.max(...vals);
  const span = better === 'lower' ? first - best : best - first;
  return points.map((p) => ({ ...p, y: span === 0 ? 0 : round(((better === 'lower' ? first - p.value : p.value - first) / span) * 100, 1) }));
}
export function toRate(points, better = 'higher') {
  if (!points.length) return [];
  const first = points[0].value;
  return points.map((p) => ({ ...p, y: first === 0 ? 0 : round(((better === 'lower' ? first - p.value : p.value - first) / Math.abs(first)) * 100, 2) }));
}

/** 伸び幅:最初と最後の差と改善率(タイムは縮んだらマイナスの秒、改善率はプラス) */
export function changeOf(points, better = 'higher') {
  if (points.length < 2) return null;
  const first = points[0].value, last = points[points.length - 1].value;
  const diff = round(last - first, 3);
  const rate = first === 0 ? null : round(((better === 'lower' ? first - last : last - first) / Math.abs(first)) * 100, 1);
  return { diff, rate };
}

/** データの少ない系統(練習の間が平均20日以上)は線でつながず点だけにする */
export function isSparse(points) {
  if (points.length < 2) return true;
  const day = (d) => Date.UTC(...d.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) / 86400000;
  const gaps = [];
  for (let i = 1; i < points.length; i++) gaps.push(day(points[i].date) - day(points[i - 1].date));
  return gaps.reduce((a, b) => a + b, 0) / gaps.length >= 20;
}

/**
 * 数字キーの入力 → 秒。小数点がないときはストップウォッチの表示どおりに読む:
 *   3〜4桁は 秒・1/100秒(1308 → 13.08)
 *   5〜6桁は 分・秒・1/100秒(10234 → 1:02.34 = 62.34秒)
 * 小数点を打ったときは秒として読む(62.34 → 62.34)
 */
export function digitsToSeconds(d) {
  if (!d) return null;
  let v;
  if (!d.includes('.') && d.length >= 5) {
    const mm = Number(d.slice(0, -4)), sec = Number(d.slice(-4, -2)), cs = Number(d.slice(-2));
    if (sec >= 60) return null;
    v = mm * 60 + sec + cs / 100;
  } else if (!d.includes('.') && d.length >= 3) {
    v = Number(`${d.slice(0, -2)}.${d.slice(-2)}`);
  } else {
    v = Number(d);
  }
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
}

/* ---------- 履歴の一覧のタイムの簡略表記(0.45.0) ---------- */

/** 簡略表記の既定:まとめて貼り付けの空欄の既定と同じ(飛び込み・大会公式・レース水着・器具なし・テンポトレーナーなし) */
export const SHORT_DEFAULTS = { start: 'dive', timing: 'official', suit: 'race', gear: 'none' };
const SHORT_STROKE = { free: 'Fr', fly: 'Fly', back: 'Ba', breast: 'Br', im: 'IM' };
const SHORT_TIMING = { hand: '手動(指)', buddy: '手動(SW)', video: '動画', official: '大会公式' };
const SHORT_SUIT = { practice: '練習水着', race: 'レース水着', zeropos: 'ゼロポジ' };

/**
 * タイム1本の簡略表記。event は「長50 Fly」、extras は既定と違うところだけ(並びはスタート・計測・水着・器具・テンポ)。
 * 例:{ event: '短25 Fly', extras: '壁・手動(SW)' }
 */
export function shortTimeParts(conditions, tempo = null) {
  const n = normalizeConditions(conditions);
  const stroke = n.stroke === 'other' ? (n.strokeOther || 'その他') : (SHORT_STROKE[n.stroke] || strokeText(n));
  const extras = [
    n.start !== SHORT_DEFAULTS.start ? (n.start === 'push' ? '壁' : optionLabel('start', n.start)) : null,
    n.timing !== SHORT_DEFAULTS.timing ? (SHORT_TIMING[n.timing] || optionLabel('timing', n.timing)) : null,
    n.suit !== SHORT_DEFAULTS.suit ? SHORT_SUIT[n.suit] : null,
    n.gear !== SHORT_DEFAULTS.gear ? (n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear)) : null,
    tempo != null && tempo !== '' ? `テンポ${Number(tempo).toFixed(2)}` : null,
  ].filter(Boolean);
  return { event: `${n.pool === 'long' ? '長' : '短'}${n.distance} ${stroke}`, extras: extras.join('・') };
}

/* ---------- スイム練習のタイムの簡略表記(0.54.0) ---------- */

/**
 * スイム練習のタイム1本の簡略表記。練習は大会と既定が大きく違うので、条件はすべて出す
 * (並びは、依頼者が挙げた入れ間違いの多い順:計測・スタート・水着・テンポ・器具)。
 * ref(ブロックの条件とテンポ { conditions, tempo })を渡すと、違うところに diff: true を付ける(計測はブロックで決めないので比べない)。
 * 戻り値 { event: [{ text, diff }...](プール+距離・泳法), extras: [{ text, diff }...] }
 */
export function practiceTimeParts(conditions, tempo = null, ref = null) {
  const n = normalizeConditions(conditions);
  const r = ref ? normalizeConditions(ref.conditions) : null;
  const tp = tempo != null && tempo !== '' ? Number(tempo) : null;
  const rt = ref && ref.tempo != null && ref.tempo !== '' ? Number(ref.tempo) : null;
  const stroke = n.stroke === 'other' ? (n.strokeOther || 'その他') : (SHORT_STROKE[n.stroke] || strokeText(n));
  const gear = n.gear === 'none' ? '器具なし' : n.gear === 'other' ? (n.gearOther || 'その他') : optionLabel('gear', n.gear);
  const d = (cond) => !!r && cond;
  const tempoDiff = d(tp !== rt);
  const gearDiff = d(n.gear !== r?.gear || memoKey(n.gearOther) !== memoKey(r?.gearOther));
  return {
    event: [
      { text: `${n.pool === 'long' ? '長' : '短'}${n.distance}`, diff: d(n.pool !== r?.pool || n.distance !== r?.distance) },
      { text: stroke, diff: d(n.stroke !== r?.stroke || memoKey(n.strokeOther) !== memoKey(r?.strokeOther)) },
    ],
    // 0.54.1:計測はタイムのすぐ後ろ(1段目)。残りは2段目。テンポと器具は使ったときだけ(ブロックと違うときは「なし」も出す)
    timing: { text: SHORT_TIMING[n.timing] || optionLabel('timing', n.timing), diff: false },
    extras: [
      { text: n.start === 'push' ? '壁' : '飛び込み', diff: d(n.start !== r?.start) },
      { text: SHORT_SUIT[n.suit], diff: d(n.suit !== r?.suit) },
      ...(tp != null || tempoDiff ? [{ text: tp != null ? `テンポ${tp.toFixed(2)}` : 'テンポなし', diff: tempoDiff }] : []),
      ...(n.gear !== 'none' || gearDiff ? [{ text: gear, diff: gearDiff }] : []),
    ],
  };
}
