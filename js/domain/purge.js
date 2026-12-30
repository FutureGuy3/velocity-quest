// 削除済みデータの整理(0.83.0):どの記録を完全に消してよいかを決める計算。ここでは何も消さない。
// 消してよいのは、次のすべてに当たる削除済み(deleted: true)の記録だけ:
//  ・削除した日と、削除がクラウドに届いた日の、どちらからも30日(と時計のずれの余裕1日)を過ぎた
//    (届いた日からも数えるのは、削除を遅れて同期したとき、まだ削除を知らない端末から記録が復活するのを防ぐため)
//  ・残す記録(生きている記録と、まだ消せない削除済みの記録)のどこからも参照されていない
//  ・最初から入っている種目・器具ではない(消すと、初期データの更新のときにまた追加されるため)
//  ・設定ではない

const DAY_MS = 24 * 60 * 60 * 1000;
export const PURGE_DAYS = 30;
export const PURGE_MARGIN_DAYS = 1;
export const PURGE_WAIT_MS = (PURGE_DAYS + PURGE_MARGIN_DAYS) * DAY_MS;

/** 値の中にある文字列をすべて out に入れる(入れ子も)。どの項目で参照していても見落とさないため、項目の名前では選ばない */
function collectStrings(v, out) {
  if (typeof v === 'string') { if (v) out.add(v); return; }
  if (Array.isArray(v)) { for (const x of v) collectStrings(x, out); return; }
  if (v && typeof v === 'object') for (const x of Object.values(v)) collectStrings(x, out);
}

/** 記録が参照している id(自分の id は除く) */
export function referencedIds(row) {
  const out = new Set();
  const { id, ...rest } = row;
  collectStrings(rest, out);
  out.delete(id);
  return out;
}

/**
 * tables:{ 表: [記録] }(削除済みも含む)。arrivedAt:{ 表: Map(id → 削除がクラウドに届いた時刻ミリ秒) }。now:ミリ秒
 * 戻り値:{ tables: { 表: { deleted, purge: [id], referenced: [id], waiting: [id], keep: [id] } }, nextAt }
 *  purge = 消せる / referenced = 参照があるので残す / waiting = まだ日数がたっていない・クラウドに届いていない / keep = 対象外
 *  nextAt = waiting のうち、いちばん早く日数を満たす時刻(なければ null)
 */
export function planPurge({ tables, arrivedAt, now }) {
  const out = {};
  const old = []; // 日数を満たした記録
  const roots = [];
  let nextAt = null;
  for (const [t, rows] of Object.entries(tables)) {
    const r = { deleted: 0, purge: [], referenced: [], waiting: [], keep: [] };
    out[t] = r;
    for (const row of rows) {
      if (row.deleted !== true) { roots.push(row); continue; }
      r.deleted++;
      if (row.builtin === true || t === 'settings') { r.keep.push(row.id); roots.push(row); continue; }
      const arrived = row._dirty === 1 ? undefined : arrivedAt[t]?.get(row.id);
      const at = Math.max(Date.parse(row.updatedAt), arrived ?? NaN) + PURGE_WAIT_MS; // どちらかが分からなければ NaN
      if (now > at) { old.push({ t, row }); continue; }
      r.waiting.push(row.id);
      roots.push(row);
      if (Number.isFinite(at)) nextAt = nextAt == null ? at : Math.min(nextAt, at);
    }
  }
  // 残す記録から参照をたどり、行き着いたものは残す(残すと決めた記録が参照しているものも残す)
  const byId = new Map();
  for (const x of old) { if (!byId.has(x.row.id)) byId.set(x.row.id, []); byId.get(x.row.id).push(x); }
  const kept = new Set();
  const stack = [...roots];
  while (stack.length) {
    for (const id of referencedIds(stack.pop())) {
      for (const x of byId.get(id) || []) if (!kept.has(x)) { kept.add(x); stack.push(x.row); }
    }
  }
  for (const x of old) out[x.t][kept.has(x) ? 'referenced' : 'purge'].push(x.row.id);
  return { tables: out, nextAt };
}
