// スイム練習:ブロック(練習メニューの1行)の決まりと集計。計算は純粋関数で、tests/calc.test.html で確かめる
//
// ブロック = 区分・本数 × 1本の量・強度・間隔・泳法・スタート・器具・水着・テンポ・メモ
//   (0.25.0 から画面で作るのは「本数 × 距離」だけ。前に作った「本数 × 秒数」は表示と集計を続ける)
//   suit:'practice'(練習用)/'race'(レース水着)/'zeropos'(ゼロポジ)。タイムの系統の条件になる
//   tempo:テンポトレーナーの設定(片側1ストロークの秒数。使わないときは null)。系統は分けない(参考の記録)
//   unit が 'distance' なら「本数 × 距離」で決めた練習(seconds は1本の目安の秒数。なくてもよい)
//   unit が 'time'     なら「本数 × 秒数」で決めた練習(distance は1本の目安の距離。なくてもよい)
//   例:15mダッシュ = { unit:'distance', count:6, distance:15, seconds:10 }、10秒ダッシュ = { unit:'time', count:8, seconds:10, distance:15 }
import { round } from './calc.js';
import { normalizeConditions, optionLabel, strokeText } from './swim.js';

export const CATEGORIES = [
  ['wup', 'W-up'], ['drill', 'ドリル'], ['kick', 'キック'], ['pull', 'プル'], ['swim', 'スイム'], ['main', 'メイン'], ['down', 'ダウン'],
];
/** 強度:E(Easy)・M(Moderate)・H(Hard)・AO(All out)と、ビルド(1本の中で上げる)・ディセンド(1本ごとに上げる) */
export const LEVELS = [['E', 'E', 'Easy'], ['M', 'M', 'Moderate'], ['H', 'H', 'Hard'], ['AO', 'AO', 'All out']];
export const INTENSITIES = [...LEVELS, ['build', 'ビルド', '1本の中で上げる'], ['descend', 'ディセンド', '1本ごとに上げる']];
export const INTERVALS = [['none', 'なし'], ['cycle', 'サイクル'], ['rest', 'レスト']];

const label = (list, v) => list.find(([k]) => k === v)?.[1] ?? '';
export const categoryLabel = (v) => label(CATEGORIES, v);
export function intensityLabel(b) {
  if (b.intensity === 'build' || b.intensity === 'descend') return `${label(INTENSITIES, b.intensity)}→${b.intensityTo || 'H'}`;
  return label(INTENSITIES, b.intensity);
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** 新しいブロック。prev があれば区分以外を引き継ぐ(同じような行を続けて入れやすく) */
export function newBlock(key, prev = null) {
  if (prev) return { ...prev, key, memo: '' };
  return {
    key, category: 'wup', count: 1, unit: 'distance', distance: 400, seconds: null,
    intensity: 'E', intensityTo: 'H', interval: { type: 'none', sec: null },
    stroke: 'free', strokeOther: '', start: 'push', gear: 'none', gearOther: '', suit: 'practice', tempo: null, memo: '',
  };
}

/** テンポトレーナーの既定(片側1ストロークの秒数) */
export const TEMPO_DEFAULT = 0.5;
/** テンポの文字(0.5 → 「テンポ 0.50」) */
export function tempoText(t) { return t == null || t === '' ? '' : `テンポ ${Number(t).toFixed(2)}`; }

/** 1本の秒数 → 「1:00」 */
export function clockText(sec) {
  if (sec == null) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 「15m × 6」「10秒 × 8」(1本の量 × 本数。依頼者の希望で 0.28.0 から この順) */
export function blockMain(b) {
  const n = num(b.count) ?? '—';
  return b.unit === 'time' ? `${num(b.seconds) ?? '—'}秒 × ${n}` : `${num(b.distance) ?? '—'}m × ${n}`;
}

/** カードの2行目:強度・泳法・スタート・器具・間隔・目安 */
export function blockDetail(b) {
  const c = normalizeConditions({ stroke: b.stroke, strokeOther: b.strokeOther, start: b.start, gear: b.gear, gearOther: b.gearOther, suit: b.suit });
  const parts = [intensityLabel(b), strokeText(c), optionLabel('start', c.start)];
  if (c.gear !== 'none') parts.push(c.gear === 'other' ? (c.gearOther || 'その他') : optionLabel('gear', c.gear));
  if (c.suit !== 'practice') parts.push(optionLabel('suit', c.suit));
  if (num(b.tempo) != null) parts.push(tempoText(b.tempo));
  const iv = b.interval || {};
  if (iv.type === 'cycle' && iv.sec) parts.push(`サイクル ${clockText(iv.sec)}`);
  if (iv.type === 'rest' && iv.sec) parts.push(`レスト ${clockText(iv.sec)}`);
  if (b.unit === 'time' && num(b.distance)) parts.push(`目安 ${num(b.distance)}m`);
  if (b.unit !== 'time' && num(b.seconds)) parts.push(`目安 ${num(b.seconds)}秒`);
  return parts.filter(Boolean).join(' · ');
}

/** ブロックの距離(m)。秒数で決めた練習は、目安の距離があるときだけ数える */
export function blockDistance(b) {
  const n = num(b.count) ?? 0;
  const d = num(b.distance);
  return d == null ? 0 : n * d;
}

/**
 * ブロックの秒数。秒数で決めた練習はそのまま。距離で決めた練習は、測ったタイムがあればそれを使い、
 * 残りの本数は目安の秒数(なければ測ったタイムの平均)で見積もる。分からなければ null
 * → { seconds, estimated }(estimated:目安・見積もりを使ったか)
 */
export function blockSeconds(b, measured = []) {
  const n = num(b.count) ?? 0;
  if (b.unit === 'time') {
    const s = num(b.seconds);
    return s == null ? { seconds: null, estimated: false } : { seconds: n * s, estimated: false };
  }
  const got = measured.filter((t) => t && t.valid !== false && t.seconds > 0).map((t) => t.seconds).slice(0, n);
  const rest = n - got.length;
  const each = num(b.seconds) ?? (got.length ? got.reduce((a, x) => a + x, 0) / got.length : null);
  if (rest > 0 && each == null) return { seconds: null, estimated: true };
  const total = got.reduce((a, x) => a + x, 0) + rest * (each ?? 0);
  return { seconds: round(total, 2), estimated: rest > 0 };
}

/**
 * 練習の集計。blocks と、ブロックごとのタイム(timesOf(key) → [{seconds, valid}])から
 * → { distance(自動), byIntensity{E,M,H,AO,build,descend}, aoDistance, aoSeconds, aoEstimated, aoUnknown }
 */
export function practiceTotals(blocks = [], timesOf = () => []) {
  const byIntensity = { E: 0, M: 0, H: 0, AO: 0, build: 0, descend: 0 };
  let distance = 0, aoSeconds = 0, aoEstimated = false, aoUnknown = false;
  for (const b of blocks) {
    const d = blockDistance(b);
    distance += d;
    if (b.intensity in byIntensity) byIntensity[b.intensity] += d;
    if (b.intensity === 'AO') {
      const s = blockSeconds(b, timesOf(b.key));
      if (s.seconds == null) aoUnknown = true; else aoSeconds += s.seconds;
      if (s.estimated) aoEstimated = true;
    }
  }
  return { distance, byIntensity, aoDistance: byIntensity.AO, aoSeconds: round(aoSeconds, 1), aoEstimated, aoUnknown };
}

/** 練習の総距離(手で直した値があればそれ) */
export function practiceDistance(session, totals) {
  return num(session?.distanceManual) ?? totals.distance;
}

/** ブロックでタイムを測るときの条件(距離は1本の距離。秒数で決めた練習は目安の距離) */
export function blockConditions(b, pool, timing) {
  return normalizeConditions({
    pool, distance: num(b.distance) ?? 25, stroke: b.stroke, strokeOther: b.strokeOther, start: b.start, gear: b.gear, gearOther: b.gearOther, suit: b.suit, timing,
  });
}

/* ---------- 週ごとの集計(重ねるグラフ用) ---------- */

/** その日を含む週の月曜日('YYYY-MM-DD') */
export function weekStart(date) {
  const [y, mo, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  const back = (t.getUTCDay() + 6) % 7; // 月曜=0
  t.setUTCDate(t.getUTCDate() - back);
  return t.toISOString().slice(0, 10);
}

/** [{date, value}] を週(月曜日の日付)ごとに足す → 古い順 */
export function weeklySums(rows) {
  const map = new Map();
  for (const r of rows) {
    if (r.value == null) continue;
    const k = weekStart(r.date);
    map.set(k, (map.get(k) || 0) + r.value);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value: round(value, 1) }));
}
