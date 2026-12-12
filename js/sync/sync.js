// 同期:端末(IndexedDB)が主で、クラウドは写し。
// 1回の同期 = 表ごとに「受け取る(前回より後にクラウドに届いた記録)」→「送る(_dirty の記録)」。
// 同じ記録は updatedAt が新しい方を残す。削除は deleted: true の記録として伝わる。
import {
  getMeta, setMeta, listDirtyRows, markClean, markAllDirty, applyRemoteRows, countDirty, setChangeListener, tidySeries,
} from '../db/repo.js';
import { SYNC_TABLES } from '../db/schema.js';
import { currentUser, pullRows, pushRows, touchProfile, ENV } from './cloud.js';

const META_UID = `sync.${ENV}.uid`;          // この端末の記録がつながっているアカウント
const META_CURSOR = (t) => `sync.${ENV}.cursor.${t}`; // 表ごとの「ここまで受け取った」サーバーの時刻(ミリ秒)
const META_LAST = `sync.${ENV}.lastAt`;      // 最後に同期できた時刻(ISO)
const OVERLAP_MS = 60 * 1000;                // 受け取りは1分さかのぼる(届く順のずれに備える。同じ記録は入れ直さない)

let enabled = false;
let running = null;
let again = false;
let timer = null;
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
  setChangeListener(() => schedule(15000));
  window.addEventListener('online', () => schedule(1000));
  document.addEventListener('visibilitychange', () => {
    // 閉じる・別のアプリに移る前に送る。戻ってきたら受け取る
    schedule(document.visibilityState === 'hidden' ? 0 : 1000);
  });
  setInterval(() => schedule(0), 5 * 60 * 1000);
  syncNow();
}

export function stopSync() { enabled = false; clearTimeout(timer); }

function schedule(ms) {
  if (!enabled) return;
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), ms);
}

/** すぐに同期する。同期中に呼ばれたら、終わったあとにもう1回 */
export function syncNow() {
  if (!enabled) return Promise.resolve(false);
  if (running) { again = true; return running; }
  running = run().finally(() => {
    running = null;
    if (again) { again = false; schedule(500); }
  });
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
      for (const t of SYNC_TABLES) await setMeta(META_CURSOR(t), 0);
    }
    for (const t of SYNC_TABLES) {
      const since = (await getMeta(META_CURSOR(t))) || 0;
      let cursor = since;
      await pullRows(user.uid, t, since ? since - OVERLAP_MS : 0, async (rows, maxMs) => {
        changed += await applyRemoteRows(t, rows, { remoteWins: first });
        cursor = Math.max(cursor, maxMs);
      });
      if (cursor !== since) await setMeta(META_CURSOR(t), cursor);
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
      : (navigator.onLine ? `同期できませんでした(${e?.code || e?.message || e})` : '電波がありません');
  }
  state.pending = await countDirty();
  emit({ changed });
  return changed > 0;
}
