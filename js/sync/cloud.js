// クラウド(Firebase)との読み書き。ログイン、許可の一覧、記録の送受信。
// 画面からは直接使わず、js/sync/sync.js と js/ui/screens/account.js から使う。
// 記録は 1件 = 1つの文書。中身は JSON の文字列(j)にまとめる(Firestore の型の制約を気にしないため)。
//   envs/{prod|preview}/users/{uid}            … 利用者の情報(メール・名前・最後の同期)
//   envs/{prod|preview}/users/{uid}/{表}/{id}   … { j: 記録の JSON, u: updatedAt, d: deleted, s: サーバーの時刻 }
//   allowlist/{メールアドレス(小文字)}          … 許可の一覧 { name, admin, addedAt }
import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  GoogleAuthProvider, signInWithCredential, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut,
  connectAuthEmulator, initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc, deleteDoc,
  writeBatch, query, where, orderBy, limit, startAfter, serverTimestamp, Timestamp,
} from '../../vendor/firebase.mjs';
import { IS_PREVIEW } from '../db/schema.js';

// Firebase の設定の値(秘密の値ではない。守りは Firestore のルール〈firestore.rules〉で行う)
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDIJ9sYD7-3yv_oBUn4Y-_Q76PpcrVOlL4',
  authDomain: 'velocity-quest.firebaseapp.com',
  projectId: 'velocity-quest',
  storageBucket: 'velocity-quest.firebasestorage.app',
  messagingSenderId: '501498308507',
  appId: '1:501498308507:web:66410090c6ac2cc3e5e33e',
};

/** テスト版と本番で、クラウドの置き場を分ける */
export const ENV = IS_PREVIEW ? 'preview' : 'prod';

/** 開発用:手元(localhost)で ?emu を付けて開くと、Firebase のエミュレーターにつなぐ */
export const EMULATOR = typeof location !== 'undefined'
  && ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');

let app = null;
let auth = null;
let fs = null;
let user = null;
const listeners = new Set();
let ready = null;

const REDIRECT_FLAG = 'vq.auth.redirect';

/*
 * iPhone・iPad のホーム画面のアプリ用のログイン(0.53.0)。
 * ポップアップ(Firebase の中継の部品を通す)は、ホーム画面のアプリでは結果が届いたり届かなかったりする。
 * そこで、画面ごと Google に移り、Google から直接このアプリの URL へ証明(ID トークン)を返してもらい、
 * それを Firebase に渡してログインする(ほかのサイトの記録を読まないので、Safari の制限に当たらない)。
 * Google Cloud の OAuth クライアント(Firebase が作った「Web client」)に、戻る先の URL の登録が要る。
 */
export const GOOGLE_WEB_CLIENT_ID = '501498308507-gvhcmb2qs0c0c1fp4vlv6cjhu3k0tnsj.apps.googleusercontent.com';
const OWN_STATE = 'vq.auth.own';

/** アプリの入口の URL(本番・テスト版それぞれのフォルダ。Google に登録する戻る先) */
export function appBaseUrl() { return new URL('./', location.href.split('#')[0].split('?')[0]).href; }

export function ownRedirectAvailable() { return !!GOOGLE_WEB_CLIENT_ID && !EMULATOR; }

function randomText() { return crypto.randomUUID().replace(/-/g, ''); }

/** 画面ごと Google のログインに移る */
export function startOwnRedirect() {
  const state = randomText();
  const nonce = randomText();
  // 戻ってきたときに照らし合わせる(ホーム画面のアプリでは sessionStorage が残らないことがあるので localStorage)
  localStorage.setItem(OWN_STATE, JSON.stringify({ state, nonce, at: Date.now() }));
  const q = new URLSearchParams({
    client_id: GOOGLE_WEB_CLIENT_ID, redirect_uri: appBaseUrl(), response_type: 'id_token',
    scope: 'openid email profile', nonce, state, prompt: 'select_account',
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

function jwtPayload(token) {
  const b = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - b.length % 4) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

/**
 * Google から戻ってきたとき(URL の # に id_token か error がある)に、ログインを終える。
 * 戻りでなければ何もしない。URL の # は消して、ホームに戻す。失敗したら例外(画面で知らせる)
 */
async function finishOwnRedirect() {
  const hash = location.hash.slice(1);
  if (!/(^|&)(id_token|error)=/.test(hash)) return;
  const p = new URLSearchParams(hash);
  history.replaceState(null, '', `${appBaseUrl()}#/home`);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(OWN_STATE) || 'null'); } catch { /* 読めなければ照らし合わせに失敗 */ }
  localStorage.removeItem(OWN_STATE);
  if (p.get('error')) {
    if (p.get('error') === 'access_denied') return; // 利用者がやめた
    throw Object.assign(new Error(p.get('error')), { code: `google/${p.get('error')}` });
  }
  const token = p.get('id_token');
  if (!saved || p.get('state') !== saved.state) throw Object.assign(new Error('state'), { code: 'google/state-mismatch' });
  if (jwtPayload(token).nonce !== saved.nonce) throw Object.assign(new Error('nonce'), { code: 'google/nonce-mismatch' });
  await signInWithCredential(auth, GoogleAuthProvider.credential(token));
}

/** Google から戻ってきたときのログインの失敗(ログインの画面で知らせる) */
let ownRedirectError = null;
export function takeOwnRedirectError() { const e = ownRedirectError; ownRedirectError = null; return e; }

export function initCloud() {
  if (ready) return ready;
  app = initializeApp(EMULATOR ? { ...FIREBASE_CONFIG, projectId: 'demo-vq', apiKey: 'demo-key' } : FIREBASE_CONFIG);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  fs = initializeFirestore(app, {});
  if (EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fs, '127.0.0.1', 8081);
  }
  ready = new Promise((resolve) => {
    let first = true;
    onAuthStateChanged(auth, (u) => {
      user = u;
      if (first) { first = false; resolve(u); }
      for (const fn of listeners) { try { fn(u); } catch (e) { console.error(e); } }
    });
  }).then(async (u) => {
    // 別の画面に移ってログインする方式(リダイレクト)から戻ったときだけ、その結果を受け取る
    if (!u && sessionStorage.getItem(REDIRECT_FLAG)) {
      sessionStorage.removeItem(REDIRECT_FLAG);
      try { await getRedirectResult(auth, browserPopupRedirectResolver); } catch (e) { console.warn(e); }
    }
    // iPhone・iPad のホーム画面のアプリで、Google から戻ってきたとき
    try { await finishOwnRedirect(); } catch (e) { console.warn(e); ownRedirectError = e; }
    return user;
  });
  return ready;
}

export function currentUser() { return user; }
export function onUserChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** ログインした人のメールアドレス(小文字) */
export function userEmail(u = user) { return (u?.email || '').toLowerCase(); }

/** Google でログイン。ポップアップが使えない環境では、画面を移る方式に切り替える */
export async function signInGoogle({ ownRedirect = false } = {}) {
  if (ownRedirect && ownRedirectAvailable()) { startOwnRedirect(); return null; }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider, browserPopupRedirectResolver);
  } catch (e) {
    const code = e?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
      sessionStorage.setItem(REDIRECT_FLAG, '1');
      await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
      return null;
    }
    throw e;
  }
}

/** 開発用(エミュレーターだけ):メールアドレスだけでログインする */
export async function signInEmulator(email) {
  if (!EMULATOR) throw new Error('エミュレーターでだけ使えます');
  const token = JSON.stringify({ sub: `emu-${email}`, email, email_verified: true, name: email.split('@')[0] });
  return signInWithCredential(auth, GoogleAuthProvider.credential(token));
}

export async function signOutCloud() { await signOut(auth); }

/* ---------- 許可の一覧 ---------- */

/** 自分が許可の一覧にあるか。{ allowed, admin } を返す。電波がないなどで確かめられなければ例外 */
export async function checkAccess() {
  const email = userEmail();
  if (!email) return { allowed: false, admin: false };
  const snap = await getDoc(doc(fs, 'allowlist', email));
  if (!snap.exists()) return { allowed: false, admin: false };
  return { allowed: true, admin: snap.data().admin === true };
}

export async function listAllowlist() {
  const snap = await getDocs(collection(fs, 'allowlist'));
  return snap.docs.map((d) => ({ email: d.id, ...d.data() }))
    .sort((a, b) => (b.admin === true) - (a.admin === true) || a.email.localeCompare(b.email));
}

export async function addAllowed(email, name = '') {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) throw new Error('メールアドレスの形になっていません');
  const ref = doc(fs, 'allowlist', e);
  const cur = await getDoc(ref);
  await setDoc(ref, { ...(cur.exists() ? cur.data() : { admin: false, addedAt: new Date().toISOString() }), name: String(name || '').trim() });
  return e;
}

export async function removeAllowed(email) {
  await deleteDoc(doc(fs, 'allowlist', email));
}

/* ---------- 記録の送受信 ---------- */

const userRef = (uid) => doc(fs, 'envs', ENV, 'users', uid);
const tableRef = (uid, table) => collection(fs, 'envs', ENV, 'users', uid, table);

/** 記録をまとめて送る(1回に 400件まで) */
export async function pushRows(uid, table, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const batch = writeBatch(fs);
    for (const r of rows.slice(i, i + 400)) {
      batch.set(doc(tableRef(uid, table), r.id), { j: JSON.stringify(r), u: r.updatedAt || '', d: r.deleted === true, s: serverTimestamp() });
    }
    await batch.commit();
  }
}

/**
 * sinceMs(サーバーの時刻、ミリ秒)より後に届いた記録を、古い順に読む。
 * onPage(rows, maxMs) をページごとに呼ぶ。戻り値は読んだ件数
 */
export async function pullRows(uid, table, sinceMs, onPage, pageSize = 300) {
  let last = null;
  let total = 0;
  for (;;) {
    const parts = [where('s', '>', Timestamp.fromMillis(Math.max(0, sinceMs))), orderBy('s'), limit(pageSize)];
    if (last) parts.splice(2, 0, startAfter(last));
    const snap = await getDocs(query(tableRef(uid, table), ...parts));
    if (!snap.size) break;
    const rows = [];
    let maxMs = sinceMs;
    for (const d of snap.docs) {
      const x = d.data();
      try { rows.push(JSON.parse(x.j)); } catch { /* 読めない文書は飛ばす */ }
      if (x.s) maxMs = Math.max(maxMs, x.s.toMillis());
    }
    total += snap.size;
    await onPage(rows, maxMs);
    if (snap.size < pageSize) break;
    last = snap.docs[snap.docs.length - 1];
  }
  return total;
}

/** 削除済みの記録がクラウドに届いた時刻 → Map(id → ミリ秒)。読む件数は、削除済みの件数だけ(0件でも1件と数える) */
export async function readDeletedArrivals(uid, table) {
  const snap = await getDocs(query(tableRef(uid, table), where('d', '==', true)));
  const out = new Map();
  for (const d of snap.docs) { const s = d.data().s; if (s) out.set(d.id, s.toMillis()); }
  return out;
}

/** 自分の利用者の情報を書く(管理者の一覧に出す) */
export async function touchProfile(u, extra = {}) {
  await setDoc(userRef(u.uid), {
    email: userEmail(u), name: u.displayName || '', lastSyncAt: serverTimestamp(), appVersion: self.VQ_VERSION || '', ...extra,
  }, { merge: true });
}

/** 管理者:この配信場所(本番/テスト版)の利用者の一覧 */
export async function listUsers() {
  const snap = await getDocs(collection(fs, 'envs', ENV, 'users'));
  return snap.docs.map((d) => {
    const x = d.data();
    return { uid: d.id, email: x.email || '', name: x.name || '', lastSyncAt: x.lastSyncAt?.toDate?.() || null, appVersion: x.appVersion || '' };
  });
}

/** 管理者:利用者の記録をすべて読む → { 表: [記録] } */
export async function readUserTables(uid, tables) {
  const out = {};
  for (const t of tables) {
    const snap = await getDocs(tableRef(uid, t));
    out[t] = [];
    for (const d of snap.docs) { try { out[t].push(JSON.parse(d.data().j)); } catch { /* 飛ばす */ } }
  }
  return out;
}
