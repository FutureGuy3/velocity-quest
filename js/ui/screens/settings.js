// 設定:テーマの色、器具(バーの重さ)、種目の管理、書き出し・読み込み、アプリの情報
import { h, icon, mount, toast, applyAccent, saveJsonFile, formatDateShort } from '../dom.js';
import { openPicker } from '../components/picker.js';
import { actionSheet } from '../components/overlay.js';
import {
  counts, getDeviceId, IS_PREVIEW, getSettings, saveSettings, listGear, saveGear, deleteGear,
  exportAll, importAll, overwriteAll, localDate,
} from '../../db/repo.js';
import { parseNumber, fmt } from '../../domain/calc.js';
import { back } from '../../router.js';
import { openGuide } from './guide.js';
import { accountSection, adminSection } from './account.js';
import { currentUser } from '../../sync/cloud.js';
import { syncNow, syncState, checkPurge } from '../../sync/sync.js';

const ACCENTS = [
  ['#FF6A1A', 'オレンジ'], ['#FFB020', 'イエロー'], ['#3DDC97', 'グリーン'], ['#4DA3FF', 'ブルー'],
];
const LABELS = {
  exercises: '種目', gear: '器具', routines: 'ルーティン', workouts: '練習', sets: 'セット',
  bodyweights: '体重', trials: '試技', goals: '目標', settings: '設定',
  poolSessions: 'スイム', swimTimes: 'タイム', series: 'タイム系統', intakes: '栄養',
};

/** 「件数を調べる」の結果 */
function purgeResult({ tables, nextAt }) {
  const rows = Object.entries(tables).filter(([, r]) => r.deleted);
  if (!rows.length) return h('p', { class: 'hint' }, '削除済みの記録はありません。');
  const cols = [['purge', '消せる'], ['referenced', '参照あり'], ['waiting', '待ち'], ['keep', '対象外']];
  const sum = (k) => rows.reduce((n, [, r]) => n + r[k].length, 0);
  const line = (name, vals) => h('tr', {}, h('th', { scope: 'row' }, name), vals.map((v) => h('td', {}, String(v))));
  return h('div', { class: 'card stack' },
    h('p', {}, '完全に消せる記録 ', h('strong', { class: 'num', style: { fontSize: '24px' } }, String(sum('purge'))), ' 件'),
    h('table', { class: 'purge-table' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), cols.map(([, l]) => h('th', { scope: 'col' }, l)))),
      h('tbody', {}, rows.map(([t, r]) => line(LABELS[t] || t, cols.map(([k]) => r[k].length))),
        line('合計', cols.map(([k]) => sum(k))))),
    h('p', { class: 'hint' }, '参照あり:ほかの記録が使っているので残します。待ち:削除か、削除がクラウドに届いてから、まだ30日(と余裕の1日)たっていません。対象外:最初から入っている種目・器具と、設定です。'),
    nextAt ? h('p', { class: 'hint' }, `次に30日を過ぎるのは ${formatDateShort(localDate(new Date(nextAt)))} です。`) : null);
}

/**
 * 最新の版を読み込み直す:この配信場所(本番 or テスト版)の Service Worker とキャッシュだけを消して読み込み直す。
 * 記録(IndexedDB)には触らない
 */
async function reloadLatest() {
  if (!confirm('最新の版を読み込み直します。記録は消えません。よろしいですか?')) return;
  try {
    const scope = new URL('./', location.href).href;
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    for (const r of regs) if (r.scope === scope) await r.unregister();
    const prefix = `vq-app-${new URL(scope).pathname}-`;
    for (const k of await caches.keys()) if (k.startsWith(prefix) || /^vq-app-\d/.test(k)) await caches.delete(k);
  } catch (e) { console.warn(e); }
  location.replace(`${location.pathname}?v=${Date.now()}#/home`);
}

export async function renderSettings() {
  const [settings, gear, c] = await Promise.all([getSettings(), listGear(), counts()]);

  const section = (title, ...children) => [
    h('div', { class: 'section-head' }, h('h2', {}, title)),
    h('div', { class: 'stack settings-group' }, ...children),
  ];

  /* ---------- テーマの色 ---------- */
  const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'テーマの色' },
    ACCENTS.map(([color, name]) => h('button', {
      class: 'swatch', type: 'button', role: 'radio', 'aria-label': name, 'aria-checked': String(settings.accent === color),
      style: { background: color },
      onclick: async () => { await saveSettings({ accent: color }); applyAccent(color); renderSettings(); },
    })));

  /* ---------- 器具 ---------- */
  const gearRows = gear.map((g) => {
    const name = h('input', { class: 'input', value: g.name, 'aria-label': '器具の名前', onchange: async (e) => { const v = e.target.value.trim(); if (v) await saveGear({ ...g, name: v }); } });
    const bar = h('input', {
      class: 'input num-input', inputmode: 'decimal', value: fmt(g.barWeight), 'aria-label': `${g.name}のバーの重さ kg`,
      onchange: async (e) => {
        const v = parseNumber(e.target.value);
        if (v == null || v < 0 || v > 100) { toast('バーの重さは 0〜100 の数字で入れてください'); e.target.value = fmt(g.barWeight); return; }
        await saveGear({ ...g, barWeight: v }); toast('保存しました');
      },
    });
    return h('div', { class: 'gear-row' }, name, bar,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${g.name}を削除`, onclick: async () => {
        if (!confirm(`「${g.name}」を削除しますか?この器具を使う種目は、プレートの重さが出なくなります。`)) return;
        await deleteGear(g.id); renderSettings();
      } }, icon('trash', 18)));
  });

  /* ---------- 書き出し・読み込み ---------- */
  async function doExport() {
    await saveJsonFile(await exportAll(), `velocity-quest-${localDate().replace(/-/g, '')}.json`);
  }

  const fileInput = h('input', {
    type: 'file', accept: 'application/json,.json', class: 'sr-only', 'aria-hidden': 'true', tabindex: '-1',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      let data;
      try { data = JSON.parse(await f.text()); } catch { toast('ファイルを読めませんでした'); return; }
      const run = async (mode) => {
        if (mode === 'replace' && !confirm('この端末のデータをすべて消して、ファイルの内容に置き換えます。よろしいですか?')) return;
        try {
          const rep = await importAll(data, { mode });
          const added = Object.values(rep).reduce((s, r) => s + r.added + r.updated, 0);
          toast(added ? `読み込みました(追加・更新 ${added}件)` : '読み込みました(新しいデータはありませんでした)');
          const st = await getSettings(); applyAccent(st.accent);
          renderSettings();
        } catch (err) { toast(err.message); }
      };
      // 選んだ記録のファイル:この端末のデータは消さずに、記録を足す
      if (data?.scope === 'selected') {
        const sm = data.summary || {};
        const days = (sm.dates || []).map((d) => formatDateShort(d)).join('・');
        if (!confirm(`選んだ記録のファイルです(ジム ${sm.workouts ?? 0}件・スイム ${sm.poolSessions ?? 0}件${days ? `、${days}` : ''})。\nこの端末の記録は消さずに足します。よろしいですか?`)) return;
        run('merge');
        return;
      }
      // ログインして同期しているときは「置き換え」の代わりに「上書き」(表を空にしても、クラウドの記録が戻ってくるため。0.56.0)
      const overwrite = async () => {
        if (!confirm('この端末とクラウドの記録を、ファイルの中身にそろえます。\nファイルにない記録は削除され、ほかの端末からも消えます。\n\n念のため、先に「書き出す」で今の記録を保存してください。続けますか?')) return;
        if (!navigator.onLine) { toast('電波のある場所で行ってください'); return; }
        try {
          toast('クラウドの記録を受け取っています…');
          await syncNow(); // クラウドにだけある記録も端末に入れてから、ファイルにそろえる
          if (syncState().status !== 'done') { toast('同期できなかったので、上書きをやめました。電波のある場所でもう一度'); return; }
          const rep = await overwriteAll(data);
          const sum = (k) => Object.values(rep).reduce((s, r) => s + r[k], 0);
          await syncNow();
          toast(`上書きしました(追加 ${sum('added')}・更新 ${sum('updated')}・削除 ${sum('removed')}件)${syncState().status === 'done' ? '' : '。クラウドへは電波のあるときに送ります'}`);
          const st = await getSettings(); applyAccent(st.accent);
          renderSettings();
        } catch (err) { toast(err.message); }
      };
      actionSheet({
        title: '読み込み方を選んでください',
        actions: [
          { label: '統合(同じデータは新しい方を残す)', onSelect: () => run('merge') },
          currentUser()
            ? { label: '上書き(この端末とクラウドをファイルにそろえる)', danger: true, onSelect: overwrite }
            : { label: '置き換え(この端末のデータを消す)', danger: true, onSelect: () => run('replace') },
        ],
      });
    },
  });

  /* ---------- 栄養カード(0.67.0) ---------- */
  const setFactor = async (d) => {
    const v = Math.round((settings.proteinPerKg + d) * 10) / 10;
    if (v < 0.8 || v > 3) return;
    await saveSettings({ proteinPerKg: v }); renderSettings();
  };
  const factorBtn = (d) => h('button', { type: 'button', class: 'bw-step', 'aria-label': `目標を${d > 0 ? '0.1増やす' : '0.1減らす'}`, onclick: () => setFactor(d) }, d > 0 ? '+0.1' : '−0.1');
  const nutrition = [
    h('label', { class: 'switch-row' }, h('span', {}, 'ホームに栄養カードを出す'),
      h('span', { class: 'switch' }, h('input', {
        type: 'checkbox', checked: settings.nutritionShow === true,
        onchange: async (e) => { await saveSettings({ nutritionShow: e.target.checked }); renderSettings(); },
      }), h('span', {}))),
    settings.nutritionShow ? h('div', { class: 'card nutri-factor' },
      h('div', {}, h('p', { style: { fontSize: '14px' } }, 'たんぱく質の目標'), h('p', { class: 'label' }, '体重1kgあたり(1日)')),
      h('div', { class: 'bw-adjust' }, factorBtn(-0.1), h('span', { class: 'num', style: { fontSize: '24px' } }, `${settings.proteinPerKg.toFixed(1)}g`), factorBtn(0.1))) : null,
    h('p', { class: 'hint' }, 'クレアチンを飲んだかどうかと、1日のたんぱく質の量を記録します。目標は一般的な目安で、医療の助言ではありません。腎臓の病気がある人、薬を飲んでいる人は、医師に相談してください。'),
    h('button', { type: 'button', class: 'link-btn', onclick: () => openGuide('nutrition') }, '使い方を読む:栄養カードの使い方'),
  ];

  /* ---------- 削除済みデータの整理(0.83.0。今は件数を調べるだけ) ---------- */
  const purgeOut = h('div', { class: 'stack', 'aria-live': 'polite' });
  const purgeBtn = h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: async () => {
    purgeBtn.disabled = true;
    purgeOut.replaceChildren(h('p', { class: 'hint' }, '同期してから調べています…'));
    try { purgeOut.replaceChildren(purgeResult(await checkPurge())); } catch (e) {
      console.warn(e);
      purgeOut.replaceChildren(h('p', { class: 'hint warn' }, `調べられませんでした。${e?.message || e}`));
    } finally { purgeBtn.disabled = false; }
  } }, '件数を調べる');

  const adm = adminSection();
  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => back('/home') }, icon('back')),
      h('div', { class: 'topbar-title' }, h('span', { class: 'topbar-h' }, '設定'))),

    section('アカウントと同期', accountSection()),
    adm ? section('管理者', adm) : null,

    section('テーマの色', h('div', { class: 'card' }, swatches)),

    section('栄養', nutrition),

    section('器具とバーの重さ',
      h('p', { class: 'hint' }, 'バーを使う種目では、重さ(バーも含めた合計)から、左右に何kgずつ付けるかを計算して出します。'),
      h('div', { class: 'gear-row label' }, h('span', {}, '名前'), h('span', {}, 'バー kg'), h('span', {})),
      gearRows,
      h('button', { class: 'btn btn-ghost btn-block', onclick: async () => { await saveGear({ name: '新しいバー', barWeight: 20 }); renderSettings(); } }, '+ 器具を追加'),
      h('button', { type: 'button', class: 'link-btn', onclick: () => openGuide('gym-weight') }, '使い方を読む:重さの入れ方とバーの設定')),

    section('種目',
      h('button', { class: 'btn btn-ghost btn-block', onclick: () => openPicker({ mode: 'manage', context: '登録・編集・非表示' }) }, '種目の管理(登録・編集・非表示)')),

    section('ガイド',
      h('p', { class: 'hint' }, '筋トレとスプリントの考え方、Baar プロトコル、アプリの使い方。'),
      h('a', { class: 'btn btn-ghost btn-block', href: '#/guide' }, 'ガイドを読む')),

    section('バックアップ',
      h('p', { class: 'hint' }, 'すべての記録を1つのファイルに書き出します。機種変更や、もしものときに読み込んで戻せます。別のスマホで記録した日の分だけを足したいときは、履歴の「選んで書き出す」を使ってください。'),
      h('button', { class: 'btn btn-light btn-block', onclick: doExport }, '書き出す'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: () => fileInput.click() }, '読み込む'),
      fileInput),

    currentUser() ? section('削除済みデータの整理',
      h('p', { class: 'hint' }, '削除した記録は、画面に出なくなっても、同期のために削除の印を付けて残してあります。削除から30日を過ぎて、完全に消せるものが何件あるかを調べます。今は調べるだけで、何も消しません。'),
      purgeBtn, purgeOut) : null,

    section('アプリの情報',
      h('div', { class: 'card' },
        h('p', { class: 'label' }, '版'),
        h('p', { class: 'num', style: { fontSize: '22px' } }, self.VQ_VERSION, IS_PREVIEW ? '(テスト版)' : ''),
        h('p', { class: 'label', style: { marginTop: '10px' } }, 'データの件数'),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: '8px', marginTop: '6px' } },
          Object.entries(c).map(([k, v]) => h('div', { style: { display: 'flex', flexDirection: 'column' } },
            h('span', { class: 'label' }, LABELS[k] || k),
            h('span', { class: 'num', style: { fontSize: '22px' } }, v)))),
        h('p', { class: 'label', style: { marginTop: '10px' } }, 'この端末の ID'),
        h('p', { style: { fontSize: '12px', wordBreak: 'break-all' } }, getDeviceId())),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: reloadLatest }, '最新の版を読み込み直す'),
      h('p', { class: 'hint' }, '新しい版が出ているのに画面が変わらないときに押してください。この端末に保存したアプリの部品だけを消して読み込み直します。記録は消えません。'),
      h('a', { class: 'btn btn-ghost btn-block', href: './tests/calc.test.html' }, '計算のテストを開く')),
    h('div', { style: { height: '24px' } }),
  ), { showNav: false });
}
