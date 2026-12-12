// タイムの一括読み込み(表計算ソフトからの貼り付け)。画面と保存から切り離した純粋関数
// ひな型の列:日付 | 大会名・メモ | プール | 距離 | 泳法 | タイム | スタート | 計測 | 水着 | 器具 | テンポトレーナー
// (器具とテンポトレーナーは空欄が普通なので最後。依頼者の決定)
// 1行目は既定値の行(*飛び込み など。* で始まるセルだけの行)、2行目が見出し。既定値の行は読まない
// 空欄の既定:スタート=飛び込み、計測=大会公式、水着=レース水着、器具=なし、テンポトレーナー=使わない
import { parseNumber, formatSeconds } from './calc.js';
import { normalizeConditions, memoKey } from './swim.js';

export const IMPORT_COLUMNS = ['date', 'memo', 'pool', 'distance', 'stroke', 'time', 'start', 'timing', 'suit', 'gear', 'tempo'];
export const IMPORT_DEFAULTS = { start: 'dive', timing: 'official', gear: 'none', suit: 'race' };

// 見出しの文字 → 列(含んでいれば当てはめる。上から順に調べる)
const HEADER_WORDS = [
  ['date', ['日付', '日にち', 'date']],
  ['memo', ['大会', 'メモ', '備考', 'memo']],
  ['pool', ['プール', '水路', 'pool']],
  ['distance', ['距離', 'distance']],
  ['stroke', ['泳法', '種目', 'stroke']],
  ['time', ['タイム', 'time']],
  ['start', ['スタート', 'start']],
  ['timing', ['計測', 'timing']],
  ['gear', ['器具', 'gear']],
  ['suit', ['水着', 'suit']],
  ['tempo', ['テンポ', 'tempo']],
];

const norm = (s) => String(s ?? '').normalize('NFKC').trim();
const key = (s) => norm(s).toLowerCase().replace(/\s+/g, '');

// 選択肢の書き方(NFKC と小文字にしてから比べる)
const WORDS = {
  pool: { short: ['短水路', '短', 'sc', 's', '25mプール'], long: ['長水路', '長', 'lc', 'l', '50mプール'] },
  stroke: {
    free: ['自由形', 'フリー', 'クロール', 'fr', 'free'], fly: ['バタフライ', 'バタ', 'fly'], back: ['背泳ぎ', '背泳', '背', 'ba', 'back'],
    breast: ['平泳ぎ', '平', 'br', 'breast'], im: ['個人メドレー', '個メ', 'メドレー', 'im'],
  },
  start: { dive: ['飛び込み', '飛込み', '飛込', '飛び込', 'dive'], push: ['壁を蹴って', '壁', '壁蹴り', 'push'] },
  timing: { official: ['大会公式', '公式', 'official'], video: ['動画', 'ビデオ', 'video'], hand: ['手動(指)', '指', '自分(手動)', '自分', '手動', 'hand'], buddy: ['手動(SW)', 'SW', 'ストップウォッチ', '仲間(手動)', '仲間', 'buddy'] }, // 0.54.0 で表記を変えた。前の表記も読む
  gear: { none: ['なし', '無し', 'none', '-'], fins: ['フィン', 'fins'], paddles: ['パドル', 'paddles'], both: ['フィン+パドル', 'フィンとパドル', 'パドル+フィン', 'both'] },
  suit: { race: ['レース水着', 'レース', 'race'], practice: ['練習用', '練習', '練習水着', 'practice'], zeropos: ['ゼロポジ', 'ゼロポジション', 'zeropos'] },
};
function pick(kind, text) {
  const k = key(text);
  for (const [value, words] of Object.entries(WORDS[kind])) if (words.some((w) => key(w) === k)) return value;
  return null;
}

/** 1行を区切る(タブがあればタブ、なければカンマ。カンマのときは "…" で囲んだ中のカンマを区切らない) */
export function splitLine(line) {
  if (line.includes('\t')) return line.split('\t');
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 見出しの行なら列の並び(cells の位置 → 列名)、見出しでなければ null */
export function headerMap(cells) {
  const map = cells.map((c) => { const k = key(c); const hit = HEADER_WORDS.find(([, ws]) => ws.some((w) => k.includes(key(w)))); return hit ? hit[0] : null; });
  return map.includes('time') && map.includes('distance') ? map : null;
}

/** 日付:2026/11/23、2026-11-23、2026.11.23、2026年11月23日 → '2026-11-23'。読めなければ null */
export function parseDate(text) {
  const m = norm(text).match(/^(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})\s*日?$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** タイム:26.85 / 1:02.34 → 秒。読めなければ null */
export function parseTime(text) {
  const v = parseNumber(norm(text), { allowClock: true });
  return v != null && v > 0 && v < 3600 ? v : null;
}

/**
 * 貼り付けた文字を読む。
 * 戻り値 { rows: [{ line, date, memo, conditions, seconds, tempo }], errors: [{ line, message }], hasHeader }
 * line は貼り付けた中の何行目か(1から)。読めない行は errors に入れ、rows には入れない
 */
export function parseTimeTable(text, { today = null } = {}) {
  let all = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  // 「コピー用」シートのセル1つをコピーすると、全体が "…" で囲まれて届くことがある(中の " は "" になる)
  if (all.length > 1 && all.startsWith('"') && all.endsWith('"') && /[\t\n]/.test(all)) all = all.slice(1, -1).replace(/""/g, '"');
  const lines = all.split('\n');
  const rows = [], errors = [];
  let map = null, hasHeader = false;
  lines.forEach((raw, i) => {
    const line = i + 1;
    const cells = splitLine(raw).map(norm);
    if (!cells.some(Boolean)) return; // 空の行
    if (cells.filter(Boolean).every((c) => c.startsWith('*'))) return; // 既定値の行(*飛び込み など)
    if (!map) {
      const hm = headerMap(cells);
      if (hm) { map = hm; hasHeader = true; return; }
      map = IMPORT_COLUMNS; // 見出しがなければ、ひな型の並びとみなす
    } else if (headerMap(cells)) return; // 途中の見出し行(2回貼ったときなど)はとばす
    const v = {};
    map.forEach((col, j) => { if (col && v[col] == null) v[col] = cells[j] ?? ''; });
    const msgs = [];
    const date = parseDate(v.date);
    if (!v.date) msgs.push('日付がありません');
    else if (!date) msgs.push(`日付が読めません(${v.date})`);
    else if (today && date > today) msgs.push(`日付が先の日です(${v.date})`);
    const pool = pick('pool', v.pool);
    if (!v.pool) msgs.push('プールがありません');
    else if (!pool) msgs.push(`プールが読めません(${v.pool})`);
    const distance = Number(norm(v.distance).replace(/m$/i, ''));
    if (!v.distance) msgs.push('距離がありません');
    else if (!Number.isInteger(distance) || distance <= 0 || distance > 10000) msgs.push(`距離が読めません(${v.distance})`);
    let stroke = null, strokeOther = '';
    if (!v.stroke) msgs.push('泳法がありません');
    else { stroke = pick('stroke', v.stroke); if (!stroke) { stroke = 'other'; strokeOther = v.stroke; } }
    const seconds = parseTime(v.time);
    if (!v.time) msgs.push('タイムがありません');
    else if (seconds == null) msgs.push(`タイムが読めません(${v.time})`);
    const one = (kind, label) => {
      if (!v[kind]) return IMPORT_DEFAULTS[kind];
      const p = pick(kind, v[kind]);
      if (!p) msgs.push(`${label}が読めません(${v[kind]})`);
      return p;
    };
    const start = one('start', 'スタート'), timing = one('timing', '計測'), suit = one('suit', '水着');
    let gear = IMPORT_DEFAULTS.gear, gearOther = '';
    if (v.gear) { gear = pick('gear', v.gear); if (!gear) { gear = 'other'; gearOther = v.gear; } }
    let tempo = null;
    if (v.tempo && !['使わない', 'なし', '-'].includes(v.tempo)) {
      tempo = parseNumber(v.tempo);
      if (tempo == null || tempo <= 0 || tempo >= 10) { msgs.push(`テンポが読めません(${v.tempo})`); tempo = null; }
    }
    if (msgs.length) { errors.push({ line, message: msgs.join('、') }); return; }
    rows.push({
      line, date, memo: v.memo || '', seconds, tempo,
      conditions: normalizeConditions({ pool, distance, stroke, strokeOther, start, timing, gear, gearOther, suit }),
    });
  });
  return { rows, errors, hasHeader };
}

/** 同じ記録かを見分ける key(日付・プール・距離・泳法・タイムが同じなら同じとみなす) */
export function timeDupKey({ date, conditions, seconds }) {
  const c = normalizeConditions(conditions);
  return [date, c.pool, c.distance, c.stroke === 'other' ? `other:${memoKey(c.strokeOther)}` : c.stroke, formatSeconds(seconds)].join('|');
}

/** 日付と大会名ごとにまとめる(日付の古い順)。[{ date, memo, rows }] */
export function groupImportRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = `${r.date}|${r.memo}`;
    if (!map.has(k)) map.set(k, { date: r.date, memo: r.memo, rows: [] });
    map.get(k).rows.push(r);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.memo.localeCompare(b.memo));
}
