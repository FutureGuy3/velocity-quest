// 同期:端末(IndexedDB)が主で、クラウドは写し。
// 1回の同期 = 表ごとに「受け取る(前回より後にクラウドに届いた記録)」→「送る(_dirty の記録)」。
// 同じ記録は updatedAt が新しい方を残す。削除は deleted: true の記録として伝わる。
// 同期するとき(0.63.0、2026-12-22 依頼者):アプリを起動したとき(30分以上たって戻ったときも起動とみなす)と、設定の「今すぐ同期する」を押したときだけ。
// 記録は端末に残り、送っていない記録には _dirty の印が付いているので、急に閉じても次の起動で送られる。
import {
  getMeta, setMeta, listDirtyRows, markClean, markAllDirty, applyRemoteRows, countDirty, tidySeries, readAllRaw,
} from '../db/repo.js';
import { SYNC_TABLES } from '../db/schema.js';
import { currentUser, pullRows, pushRows, touchProfile, readDeletedArrivals, ENV } from './cloud.js';
import { planPurge } from '../domain/purge.js';

const META_UID = `sync.${ENV}.uid`;          // この端末の記録がつながっているアカウント
const META_CURSOR = (t) => `sync.${ENV}.cursor.${t}`; // 表ごとの「ここまで受け取った」サーバーの時刻(ミリ秒)
const META_SETTLED = (t) => `sync.${ENV}.settled.${t}`; // その「ここまで」より前の記録は、もう遅れて届かないと確かめた印
const META_LAST = `sync.${ENV}.lastAt`;      // 最後に同期できた時刻(ISO)
const OVERLAP_MS = 60 * 1000;                // 受け取りは1分さかのぼる(届く順のずれに備える。同じ記録は入れ直さない)
// 最後の記録が届いてから10分以上たって読み終えたら、もう遅れて届く記録はないので、次からはさかのぼらない(端末の時計の数分のずれも見込む)。
// これがないと、まとめて届いた記録(初回の送信・上書きなど)を、同期のたびに全部読み直して1日の上限に達する(0.62.0 まで)
const SETTLE_MS = 10 * 60 * 1000;
const RESUME_MS = 30 * 60 * 1000;            // これ以上たって戻ったら、起動と同じに扱う

let enabled = false;
let running = null;
let next = null; // 同期中に頼まれた、次の1回
let lastTryAt = 0;
const state = { status: 'idle', lastAt: null, error: '', pending: 0 };
const listeners = new Set();

export function syncState() { return { ...state }; }
export function onSyncChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(extra = {}) { for (const fn of listeners) { try { fn({ ...state, ...extra }); } catch (e) { console.error(e); } } }

/** この端末の記録がつながっているアカウント(なければ null) */
export async function linkedUid() { return (await getMeta(META_UID)) || null; }

/** 同期を始める(ログインして許可を確かめたあとに呼ぶ) */
export async function startSync() {
  if (enabled) return;
  enabled = true;
  state.lastAt = (await getMeta(META_LAST)) || null;
  // 起動のときに電波がなかったら、つながったときに行う
  window.addEventListener('online', () => { if (state.status === 'offline') syncNow(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastTryAt >= RESUME_MS) syncNow();
  });
  syncNow();
}

export function stopSync() { enabled = false; }

/** 送っていない記録の件数を数え直す(設定の画面に出すとき) */
export async function refreshPending() { state.pending = await countDirty(); emit(); }

/** すぐに同期する。同期中に呼ばれたら、終わったあとにもう1回行い、その終わりまで待つ */
export function syncNow() {
  if (!enabled) return Promise.resolve(false);
  if (running) {
    next ??= running.catch(() => {}).then(() => { next = null; return syncNow(); });
    return next;
  }
  lastTryAt = Date.now();
  running = run().finally(() => { running = null; });
  return running;
}

async function run() {
  const user = currentUser();
  if (!user) return false;
  if (!navigator.onLine) { state.status = 'offline'; state.pending = await countDirty(); emit(); return false; }
  state.status = 'syncing'; state.error = ''; emit();
  let changed = 0;
  try {
    // 初めてつなぐ端末:端末の記録をすべて送る対象にし、受け取りはクラウドを優先する
    const first = (await getMeta(META_UID)) !== user.uid;
    if (first) {
      await markAllDirty();
      for (const t of SYNC_TABLES) { await setMeta(META_CURSOR(t), 0); await setMeta(META_SETTLED(t), false); }
    }
    for (const t of SYNC_TABLES) {
      const since = (await getMeta(META_CURSOR(t))) || 0;
      const settled = (await getMeta(META_SETTLED(t))) === true;
      const pulledAt = Date.now();
      let cursor = since;
      // クラウドの時刻はミリ秒より細かいので、続きから読むときは1ミリ秒先から(最後の記録を読み直さない)
      await pullRows(user.uid, t, !since ? 0 : settled ? since + 1 : since - OVERLAP_MS, async (rows, maxMs) => {
        changed += await applyRemoteRows(t, rows, { remoteWins: first });
        cursor = Math.max(cursor, maxMs);
      });
      if (cursor !== since) await setMeta(META_CURSOR(t), cursor);
      const nowSettled = cursor > 0 && pulledAt - cursor >= SETTLE_MS;
      if (nowSettled !== settled) await setMeta(META_SETTLED(t), nowSettled);
    }
    if (first) await setMeta(META_UID, user.uid);
    if (changed) await tidySeries(); // 古い版の端末から来た系統も、今の決まりでまとめる
    for (const t of SYNC_TABLES) {
      const rows = await listDirtyRows(t);
      if (!rows.length) continue;
      await pushRows(user.uid, t, rows);
      await markClean(t, rows);
    }
    await touchProfile(user, { deviceAt: new Date().toISOString() });
    state.lastAt = new Date().toISOString();
    await setMeta(META_LAST, state.lastAt);
    state.status = 'done';
  } catch (e) {
    console.warn('同期に失敗', e);
    state.status = 'error';
    state.error = e?.code === 'permission-denied'
      ? '同期が許可されていません(許可の一覧から外れた可能性があります)'
      : e?.code === 'resource-exhausted' ? 'クラウドの1日の上限に達しました。日本時間の17時ごろ(夏は16時ごろ)に戻ります。記録はこのスマホに残っています'
      : (navigator.onLine ? `同期できませんでした(${e?.code || e?.message || e})` : '電波がありません');
  }
  state.pending = await countDirty();
  emit({ changed });
  return changed > 0;
}

/**
 * 削除済みの記録のうち、完全に消せる件数を調べる(0.83.0。数えるだけで、何も消さない)。
 * 参照を見落とさないよう、先に同期を済ませる。同期できなければ例外
 */
export async function checkPurge() {
  await syncNow();
  const user = currentUser();
  if (!user || state.status !== 'done') throw new Error(state.error || '電波のある場所で、もう一度行ってください');
  const arrivedAt = {};
  for (const t of SYNC_TABLES) arrivedAt[t] = await readDeletedArrivals(user.uid, t);
  return planPurge({ tables: await readAllRaw(), arrivedAt, now: Date.now() });
}
