// ログインと、許可の確かめ(起動の入口)。設定の「アカウント」と「管理者」の欄。
import { h, icon, mount, toast, saveJsonFile, localDateTimeText } from '../dom.js';
import { openOverlay } from '../components/overlay.js';
import { getMeta, setMeta, exportAll, clearLocalRecords, localDate, BACKUP_FORMAT, schemaVersion } from '../../db/repo.js';
import { SYNC_TABLES, IS_PREVIEW } from '../../db/schema.js';
import {
  initCloud, currentUser, onUserChange, userEmail, signInGoogle, takeOwnRedirectError, signInEmulator, signOutCloud, checkAccess, EMULATOR, ENV,
  listAllowlist, addAllowed, removeAllowed, listUsers, readUserTables,
} from '../../sync/cloud.js';
import { linkedUid, stopSync, syncNow, syncState, onSyncChange, refreshPending } from '../../sync/sync.js';

const META_ALLOWED = 'auth.allowedUid'; // 許可を確かめたアカウント(電波がなくても入れるように覚えておく)
const META_ADMIN = 'auth.admin';
let admin = false;

export function isAdmin() { return admin; }

/** LINE などアプリの中のブラウザ(Google ログインが失敗する) */
function inAppBrowser() {
  const ua = navigator.userAgent || '';
  return /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|KAKAOTALK/i.test(ua);
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

function screen(...children) {
  window.__vqBooted = true; // 起動の見張りを止める(ここからは画面で案内する)
  mount(h('div', { class: 'auth-screen' },
    h('div', { class: 'auth-brand' }, h('span', { class: 'auth-logo' }, 'VELOCITY QUEST'),
      IS_PREVIEW ? h('span', { class: 'hint' }, 'テスト版') : null),
    ...children), { showNav: false });
}

/**
 * 起動の入口。ログインしていて、許可の一覧にあるアカウントなら、そのアカウントを返す。
 * それまでは、ログイン・許可されていない・別のアカウント などの画面を出して待つ。
 * 端末の記録には触れない(別のアカウントに切り替えるときに、利用者が選んだ場合だけ消す)
 */
export async function authGate() {
  window.__vqStage = 'ログインの部品を読み込んでいます';
  try { await initCloud(); } catch (e) {
    console.error(e);
    await waitScreen('ログインの部品を読み込めませんでした。電波のある場所で、もう一度開いてください。', String(e?.message || e));
    location.reload();
    return null;
  }
  for (;;) {
    const u = currentUser();
    if (!u) { await loginScreen(); continue; }
    const linked = await linkedUid();
    if (linked && linked !== u.uid) { await mismatchScreen(u); continue; }
    if ((await getMeta(META_ALLOWED)) === u.uid) {
      admin = (await getMeta(META_ADMIN)) === true;
      verifyLater(u);
      return u;
    }
    if (!navigator.onLine) { await waitScreen('初めてログインしたときは、許可の確かめに電波が要ります。電波のある場所で「もう一度確かめる」を押してください。'); continue; }
    let acc;
    try { acc = await checkAccess(); } catch (e) {
      await waitScreen('許可を確かめられませんでした。電波のある場所で「もう一度確かめる」を押してください。', e?.code || e?.message);
      continue;
    }
    if (acc.allowed) {
      admin = acc.admin;
      await setMeta(META_ALLOWED, u.uid);
      await setMeta(META_ADMIN, admin);
      return u;
    }
    await blockedScreen(u);
  }
}

/** 電波があるときに、許可がまだあるかを確かめ直す。外されていたら同期を止めて入口に戻す */
function verifyLater(u) {
  const run = async () => {
    try {
      const acc = await checkAccess();
      if (acc.allowed) { admin = acc.admin; await setMeta(META_ADMIN, admin); return; }
      await setMeta(META_ALLOWED, null);
      stopSync();
      if (location.hash.startsWith('#/workout/')) { toast('このアカウントは許可の一覧から外れました。同期を止めました'); return; }
      location.reload();
    } catch { /* 電波がないなど。次に開いたときに確かめる */ }
  };
  if (navigator.onLine) run(); else window.addEventListener('online', run, { once: true });
}

function errorText(e) {
  const code = e?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '';
  if (code === 'auth/network-request-failed') return '電波がないため、ログインできませんでした。';
  if (code === 'google/state-mismatch' || code === 'google/nonce-mismatch') return 'ログインを終えられませんでした。もう一度「Google でログイン」を押してください。';
  if (code === 'auth/unauthorized-domain') return 'この場所(URL)からはログインできない設定になっています。管理者に伝えてください。';
  return `ログインできませんでした(${code || e?.message || e})。`;
}

function loginScreen() {
  return new Promise((resolve) => {
    const off = onUserChange((u) => { if (u) { off(); resolve(); } });
    const err = h('p', { class: 'hint warn', role: 'alert' });
    const back = takeOwnRedirectError();
    if (back) err.textContent = errorText(back);
    const btn = h('button', {
      class: 'btn btn-light btn-block auth-google', type: 'button',
      onclick: async () => {
        err.textContent = '';
        btn.disabled = true;
        // iPhone・iPad のホーム画面のアプリは、画面ごと Google に移る方式(ポップアップの結果が届かないことがあるため)
        try { await signInGoogle({ ownRedirect: isIOS() && standalone() }); } catch (e) { err.textContent = errorText(e); } finally { btn.disabled = false; }
      },
    }, googleMark(), 'Google でログイン');
    const emu = EMULATOR ? h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      try { await signInEmulator(e.target.elements.email.value.trim()); } catch (x) { err.textContent = errorText(x); }
    } }, h('input', { class: 'input', name: 'email', placeholder: 'エミュレーター用のメール' }), h('button', { class: 'btn btn-ghost btn-block' }, 'エミュレーターでログイン')) : null;
    screen(
      h('div', { class: 'card stack' },
        h('h1', { class: 'auth-title' }, 'ログイン'),
        h('p', {}, 'このアプリは、管理者が許可した Google アカウントで使えます。'),
        inAppBrowser() ? h('p', { class: 'hint warn' }, 'LINE などのアプリの中で開いています。ここではログインできません。右上(または下)のメニューから「ブラウザで開く」を選び、Chrome や Safari で開いてください。') : null,
        btn, err, emu,
        h('p', { class: 'hint' }, '記録はこのスマホに保存し、ログインしたアカウントのクラウドにも写します(ほかのスマホでも同じ記録を見られます)。管理者は、集計のために記録を見ることがあります。'),
        isIOS() && !standalone() ? h('p', { class: 'hint' }, 'iPhone・iPad は、Safari の共有ボタン(画面の上か下。見当たらなければ「…」の中)→「ホーム画面に追加」で追加したアプリから使ってください(Safari とホーム画面のアプリでは、記録の置き場が別です)。') : null));
  });
}

function blockedScreen(u) {
  return new Promise((resolve) => {
    screen(h('div', { class: 'card stack' },
      h('h1', { class: 'auth-title' }, 'まだ使えません'),
      h('p', {}, 'このアカウントは、許可の一覧にありません。管理者に、次のメールアドレスを伝えてください。'),
      h('p', { class: 'auth-email' }, userEmail(u)),
      h('p', { class: 'hint' }, 'このスマホにある記録は消えていません。許可されたら「もう一度確かめる」を押してください。'),
      h('button', { class: 'btn btn-light btn-block', type: 'button', onclick: () => resolve() }, 'もう一度確かめる'),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: async () => { await signOutCloud(); resolve(); } }, '別のアカウントでログインする')));
  });
}

function waitScreen(message, detail = '') {
  return new Promise((resolve) => {
    screen(h('div', { class: 'card stack' },
      h('p', {}, message),
      detail ? h('p', { class: 'hint' }, detail) : null,
      h('button', { class: 'btn btn-light btn-block', type: 'button', onclick: () => resolve() }, 'もう一度確かめる')));
  });
}

function mismatchScreen(u) {
  return new Promise((resolve) => {
    screen(h('div', { class: 'card stack' },
      h('h1', { class: 'auth-title' }, '別のアカウントの記録があります'),
      h('p', {}, `このスマホの記録は、別の Google アカウントとつながっています。いまログインしているのは ${userEmail(u)} です。`),
      h('p', { class: 'hint' }, 'もとのアカウントで使うなら、ログアウトして、もとのアカウントでログインし直してください。'),
      h('button', { class: 'btn btn-light btn-block', type: 'button', onclick: async () => { await signOutCloud(); resolve(); } }, 'ログアウトする'),
      h('p', { class: 'hint', style: { marginTop: '12px' } }, 'このアカウントに切り替えるときは、このスマホの記録を消します(もとのアカウントの記録はクラウドに残っています。まだ送っていない記録があれば消えるので、先に書き出してください)。'),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: async () => {
        await saveJsonFile(await exportAll(), `velocity-quest-${localDate().replace(/-/g, '')}.json`);
      } }, 'この端末の記録を書き出す'),
      h('button', { class: 'btn btn-danger btn-block', type: 'button', onclick: async () => {
        if (!confirm('このスマホの記録をすべて消して、このアカウントに切り替えます。よろしいですか?')) return;
        await clearLocalRecords();
        location.reload();
      } }, 'このスマホの記録を消して切り替える')));
  });
}

function googleMark() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>';
  return s;
}

/* ===================== 設定の欄 ===================== */

function syncLine(st) {
  if (st.status === 'syncing') return '同期しています…';
  const parts = [];
  if (st.lastAt) parts.push(`最後の同期 ${localDateTimeText(st.lastAt)}`);
  else parts.push('まだ同期していません');
  if (st.pending) parts.push(`送っていない記録 ${st.pending}件`);
  return parts.join(' · ');
}

/** 設定の「アカウントと同期」 */
export function accountSection() {
  const u = currentUser();
  if (!u) return null;
  const line = h('p', { class: 'hint' }, syncLine(syncState()));
  const errText = (st) => (st.status === 'error' ? st.error : (st.status === 'offline' ? '電波がないため、つながったら同期します' : ''));
  const err = h('p', { class: 'hint warn' }, errText(syncState()));
  const off = onSyncChange((st) => {
    if (!line.isConnected) { off(); return; }
    line.textContent = syncLine(st);
    err.textContent = errText(st);
  });
  setTimeout(() => refreshPending().catch(console.error), 0); // 画面に出たあとで、送っていない件数を数え直す
  return h('div', { class: 'card stack' },
    h('p', { class: 'label' }, 'ログイン中のアカウント'),
    h('p', { class: 'auth-email' }, userEmail(u)),
    line, err,
    h('p', { class: 'hint' }, '同期するのは、アプリを開いたときと、下の「今すぐ同期する」を押したときです(トレーニングの記録中は、開いても同期しません)。それまでの記録はこのスマホに残っています。'),
    h('button', { class: 'btn btn-light btn-block', type: 'button', onclick: () => { syncNow(); } }, '今すぐ同期する'),
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: async () => {
      if (!confirm('ログアウトしますか?このスマホの記録は消えません。次に使うときは、同じアカウントでログインしてください。')) return;
      await syncNow();
      await setMeta(META_ALLOWED, null);
      await signOutCloud();
      location.replace(`${location.pathname}#/home`);
      location.reload();
    } }, 'ログアウト'));
}

/** 設定の「管理者」(管理者のアカウントだけ) */
export function adminSection() {
  if (!admin) return null;
  return h('div', { class: 'stack' },
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: openAllowlist }, '許可の一覧(使える人の追加・削除)'),
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: openUsers }, `利用者の記録を書き出す(${IS_PREVIEW ? 'テスト版' : '本番'})`));
}

function openAllowlist() {
  openOverlay({
    title: '許可の一覧',
    render: (api) => {
      const load = async () => {
        let rows;
        try { rows = await listAllowlist(); } catch (e) { api.setBody(h('p', { class: 'empty' }, `読み込めませんでした(${e?.code || e?.message})`)); return; }
        const me = userEmail();
        const email = h('input', { class: 'input', type: 'email', name: 'email', placeholder: 'メールアドレス', autocomplete: 'off', 'aria-label': 'メールアドレス' });
        const name = h('input', { class: 'input', name: 'name', placeholder: '名前のメモ(例:山田さん)', 'aria-label': '名前のメモ' });
        api.setBody(h('div', { class: 'stack' },
          h('p', { class: 'hint' }, 'ここにあるメールアドレスの Google アカウントだけが、このアプリ(本番もテスト版も)を使えます。Gmail でなくても、Google にログインできるアドレスなら使えます。'),
          h('form', { class: 'card stack', onsubmit: async (e) => {
            e.preventDefault();
            try { const added = await addAllowed(email.value, name.value); toast(`${added} を追加しました`); load(); } catch (x) { toast(x.message || String(x)); }
          } }, h('p', { class: 'label' }, '追加する'), email, name, h('button', { class: 'btn btn-light btn-block', type: 'submit' }, '追加する')),
          rows.map((r) => h('div', { class: 'card allow-row' },
            h('div', { class: 'allow-main' },
              h('span', { class: 'allow-email' }, r.email),
              h('span', { class: 'hint' }, [r.name, r.admin ? '管理者' : null, r.addedAt ? `${String(r.addedAt).slice(0, 10)} に追加` : null].filter(Boolean).join(' · '))),
            r.email === me ? null : h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${r.email} を一覧から外す`, onclick: async () => {
              if (!confirm(`${r.email} を許可の一覧から外しますか?この人は次に開いたときから使えなくなります。クラウドの記録は残ります。`)) return;
              try { await removeAllowed(r.email); toast('外しました'); load(); } catch (x) { toast(x.message || String(x)); }
            } }, icon('trash', 18))))));
      };
      load();
      return h('p', { class: 'empty' }, '読み込んでいます…');
    },
  });
}

function openUsers() {
  openOverlay({
    title: `利用者(${IS_PREVIEW ? 'テスト版' : '本番'})`,
    render: (api) => {
      (async () => {
        let users;
        try { users = await listUsers(); } catch (e) { api.setBody(h('p', { class: 'empty' }, `読み込めませんでした(${e?.code || e?.message})`)); return; }
        users.sort((a, b) => (b.lastSyncAt?.getTime() || 0) - (a.lastSyncAt?.getTime() || 0));
        api.setBody(h('div', { class: 'stack' },
          h('p', { class: 'hint' }, '一度でも同期した人が出ます。書き出したファイルは、設定の「バックアップ」と同じ形です(集計に使えます)。'),
          users.length ? users.map((u) => h('div', { class: 'card allow-row' },
            h('div', { class: 'allow-main' },
              h('span', { class: 'allow-email' }, u.email || u.uid),
              h('span', { class: 'hint' }, [u.name, u.lastSyncAt ? `最後の同期 ${localDateTimeText(u.lastSyncAt.toISOString())}` : null, u.appVersion ? `版 ${u.appVersion}` : null].filter(Boolean).join(' · '))),
            h('button', { class: 'btn btn-ghost', type: 'button', onclick: async (e) => {
              const b = e.currentTarget; b.disabled = true; b.textContent = '読み込み中…';
              try {
                const tables = await readUserTables(u.uid, SYNC_TABLES);
                const who = (u.email || u.uid).split('@')[0].replace(/[^\w.-]/g, '_');
                await saveJsonFile({ format: BACKUP_FORMAT, scope: 'admin-export', schemaVersion: schemaVersion(), exportedAt: new Date().toISOString(), source: { env: ENV, uid: u.uid, email: u.email }, tables },
                  `velocity-quest-${who}-${localDate().replace(/-/g, '')}.json`);
              } catch (x) { toast(`書き出せませんでした(${x?.code || x?.message})`); }
              b.disabled = false; b.textContent = '書き出す';
            } }, '書き出す'))) : h('p', { class: 'empty' }, 'まだだれも同期していません')));
      })();
      return h('p', { class: 'empty' }, '読み込んでいます…');
    },
  });
}
