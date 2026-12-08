// スイム:スイムタブ、スイム練習(ブロック=練習メニュー・総距離・感触・メモ)、タイムを測る画面(試作 design/TimeEntry.dc.html)
import { h, icon, foldToggle, mount, toast, formatDateJa, formatDateShort, faceIcon, FACE_COLORS } from '../dom.js';
import { actionSheet, openOverlay } from '../components/overlay.js';
import { openReorder } from '../components/reorder.js';
import { openValuePad, openRestPicker, cellButton } from '../components/pads.js';
import { seriesSection } from './compare.js';
import { openGuide } from './guide.js';
import { SWIM_PRESET_GROUPS } from '../../domain/swimPresets.js';
import {
  startPoolSession, getActivePoolSession, getPoolSession, savePoolSession, finishPoolSession, deletePoolSession,
  addSwimTime, listSwimTimes, saveSwimTime, deleteSwimTime, getLastConditions, listSeries, seriesIdOf,
  setPoolSessionDate, localDate, changeSwimTimeConditions, newBlockKey, deletePracticeBlock,
  listSwimRoutines, saveSwimRoutine, createSwimRoutineFromPractice, applyPracticeToRoutine, getSwimRoutineLastDates,
  getLastPracticeWithBlocks, getRoutine, deleteRoutine, startTimeRecordSession, createSwimRoutineFromPreset, applyRoutineListEdit,
  listSwimPartRoutines, getSwimPartWorkout, getSwimPartRoutine, startSwimPart, setSwimPartRoutine, listSets, deleteWorkout,
  listSwimTimeDupKeys, importSwimTimes,
} from '../../db/repo.js';
import { parseTimeTable, groupImportRows, timeDupKey } from '../../domain/timeImport.js';
import { formatSeconds } from '../../domain/calc.js';
import { FACES } from '../../domain/recordTypes.js';
import {
  CONDITIONS, normalizeConditions, seriesAutoName, timesSummary, conditionsText, optionLabel, strokeText,
} from '../../domain/swim.js';
import {
  CATEGORIES, INTENSITIES, LEVELS, INTERVALS, categoryLabel, newBlock, blockMain, blockDetail, clockText, TEMPO_DEFAULT, tempoText,
  practiceTotals, practiceDistance, blockConditions, blockSeconds,
} from '../../domain/swimPractice.js';
import { navigate, back } from '../../router.js';

/** スイム練習を始める(date を渡すと過去の日付で記録)。今日の分で記録中があればそれを開く
 *  routineId:スイムのルーティンのメニューで/fromSessionId:その練習のメニューで/どちらもなし:空 */
export async function startPool({ date = null, routineId = null, fromSessionId = null } = {}) {
  const active = await getActivePoolSession();
  if (active && !date) {
    if (routineId || fromSessionId) toast('記録中のスイム練習があります。そちらを開きます');
    navigate(`/pool/${active.id}`); return;
  }
  const s = await startPoolSession({ date, routineId, fromSessionId });
  navigate(`/pool/${s.id}`);
}

/** 始め方を選ぶ:空の練習/前回のメニュー/スイムのルーティン */
async function chooseStart({ date = null } = {}) {
  const active = await getActivePoolSession();
  if (active && !date) { navigate(`/pool/${active.id}`); return; }
  const last = await getLastPracticeWithBlocks();
  const routines = await listSwimRoutines();
  actionSheet({
    title: date ? `${formatDateJa(date)} のスイム練習:メニューを選んでください` : 'スイム練習を始めます。メニューを選んでください',
    // 今日の練習は「空」と「前回」だけ(ルーティンは一覧の ▶ から始める。0.36.0)。過去の分はほかに選び方がないのでルーティンも出す
    actions: [
      { label: '空の練習から(ブロックを1つずつ入れる)', onSelect: () => startPool({ date }) },
      last ? { label: `前回のメニューから(${formatDateShort(last.date)} · ${last.blocks.length}ブロック)`, onSelect: () => startPool({ date, fromSessionId: last.id }) } : null,
      ...(date ? routines : []).map((r) => ({ label: `ルーティン:${r.name}(${r.pool ? `${POOL_LABEL[r.pool]} · ` : ''}${(r.blocks || []).length}ブロック)`, onSelect: () => startPool({ date, routineId: r.id }) })),
    ].filter(Boolean),
  });
}

/** ブロックの並べ替え(≡ をつかんで動かす一覧)。onDone に並べ替えたブロックの配列を渡す */
function reorderBlocks(blocks, onDone) {
  openReorder({
    title: 'ブロックの並べ替え',
    rows: blocks.map((b) => ({ key: b.key, label: `${categoryLabel(b.category)} ${blockMain(b)}`, sub: blockDetail(b) })),
    onDone: (keys) => { const byKey = new Map(blocks.map((b) => [b.key, b])); onDone(keys.map((k) => byKey.get(k))); },
  });
}

const POOL_LABEL = { short: '短水路', long: '長水路' };

/** ルーティンの集計の文字(例「12ブロック · 3,200m · AO 210m」) */
function routineSummary(blocks = []) {
  const t = practiceTotals(blocks, () => []);
  return [`${blocks.length}ブロック`, m(t.distance), t.aoDistance ? `AO ${m(t.aoDistance)}` : null].filter(Boolean).join(' · ');
}

/** タイム記録(練習の外:大会など)を始める。日付を選んで、すぐタイムの画面へ */
function startTimeRecord() {
  openOverlay({
    title: 'タイム記録(大会など)',
    render(api) {
      const dIn = h('input', { id: 'tr-date', class: 'input', type: 'date', max: localDate(), value: localDate() });
      const memo = h('input', { id: 'tr-memo', class: 'input', placeholder: '例:県選手権' });
      return h('div', { class: 'form' },
        h('div', { class: 'field' }, h('label', { for: 'tr-date' }, '日付'), dIn),
        h('div', { class: 'field' }, h('label', { for: 'tr-memo' }, '大会名・メモ(なくてもよい)'), memo),
        h('p', { class: 'hint' }, '練習とは別に、タイムだけを記録します。計測は「大会公式」、スタートは「飛び込み」から始めます(変えられます)。'),
        h('button', {
          class: 'btn btn-primary btn-block', type: 'button',
          onclick: async () => {
            const date = dIn.value || localDate(), note = memo.value.trim();
            api.close(); // 先に閉じる(閉じると1つ前に戻るので、移ったあとに閉じると元の画面に戻ってしまう)
            const s = await startTimeRecordSession({ date, memo: note });
            navigate(`/pool/${s.id}/time`);
          },
        }, 'タイムを入れる'));
    },
  });
}

/** タイムの一括入力のひな型(依頼者のドライブの Google スプレッドシート)。末尾 /copy で、開いた人の自分用のコピーを作る */
const TIME_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1m-5Z2iGzs7ouRrGqfDjGkxnbBdkHBDzf7oZdSYX4Xt8/copy';

/** タイムをまとめて貼り付ける(表計算ソフトのひな型から。大会・練習のタイムを一度に入れる) */
async function pasteTimes() {
  const have = await listSwimTimeDupKeys();
  let groups = [];
  openOverlay({
    title: 'タイムをまとめて貼り付け',
    render(api) {
      const box = h('div', { class: 'import-preview' });
      const saveBtn = h('button', { class: 'btn btn-primary btn-block import-save', type: 'button', disabled: true }, '保存する');
      const ta = h('textarea', {
        id: 'imp-text', class: 'input textarea', rows: 6, placeholder: '「コピー用」シートのオレンジの枠のセルをコピーして、ここに貼る',
        style: { fontSize: '13px', whiteSpace: 'pre', overflowX: 'auto' }, oninput: () => update(),
      });
      const update = () => {
        const { rows, errors } = parseTimeTable(ta.value, { today: localDate() });
        groups = groupImportRows(rows);
        const fresh = rows.filter((r) => !have.has(timeDupKey(r))).length;
        const dup = rows.length - fresh;
        saveBtn.disabled = !fresh;
        saveBtn.textContent = fresh ? `${fresh}本を保存する` : '保存する';
        if (!ta.value.trim()) { box.replaceChildren(); return; }
        box.replaceChildren(
          h('p', { class: 'hint' }, [`読めた ${rows.length}本`, dup ? `うち入っている記録と同じ ${dup}本(とばす)` : null, errors.length ? `読めない行 ${errors.length}` : null].filter(Boolean).join(' · ')),
          errors.length ? h('div', { class: 'import-errors' },
            h('p', { class: 'hint warn' }, '読めない行は保存しません。ひな型を直して貼り直してください。'),
            ...errors.map((e) => h('p', { class: 'hint warn' }, `${e.line}行目:${e.message}`))) : null,
          ...groups.map((g) => h('div', { class: 'import-group' },
            h('p', { class: 'import-group-h' }, `${formatDateJa(g.date)}${g.memo ? ` · ${g.memo}` : ''}`),
            ...g.rows.map((r) => {
              const isDup = have.has(timeDupKey(r));
              return h('div', { class: `import-row${isDup ? ' is-dup' : ''}` },
                h('span', { class: 'import-time' }, formatSeconds(r.seconds)),
                h('span', { class: 'import-cond' }, conditionsText(r.conditions) + (r.tempo != null ? ` · テンポトレーナー ${r.tempo.toFixed(2)}` : '') + (isDup ? '(入っている記録・とばす)' : '')));
            }))));
      };
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        const res = await importSwimTimes(groups);
        api.close();
        toast(`${res.saved}本を保存しました${res.skipped ? `(同じ記録 ${res.skipped}本はとばしました)` : ''}`);
        renderSwimTab();
      };
      return h('div', { class: 'form' },
        h('p', { class: 'hint' }, 'スプレッドシートのひな型の「コピー用」シートのセル(または「記録」シートの1行目から最後の行まで)をコピーして貼ると、日付と大会名ごとに「タイム記録」を作ります。空欄はスタート=飛び込み、計測=大会公式、水着=レース水着、器具=なし、テンポトレーナー=使わない。'),
        h('a', {
          class: 'btn btn-light btn-block import-sheet-link', href: TIME_SHEET_URL, target: '_blank', rel: 'noopener',
        }, 'ひな型のシートを開く(自分用のコピーを作る)'),
        h('div', { class: 'field' }, h('label', { for: 'imp-text' }, '貼り付ける'), ta),
        box, saveBtn);
    },
  });
}

/** スイムのプリセットから、スイムのルーティンを作る(ガイド「マケボイ流スプリントの方法論」に沿ったメニュー) */
async function chooseSwimPreset() {
  // プール(短水路/長水路)を選んでから作る。初めは前回のタイムのプール
  let pool = (await getLastConditions()).pool === 'long' ? 'long' : 'short';
  openOverlay({
    title: 'プリセットから作る',
    subtitle: 'スイムのメニュー',
    render(api) {
      const make = async (p) => {
        api.close(); // 先に閉じる(閉じると1つ前に戻るので、移ったあとに閉じると元の画面に戻ってしまう)
        const r = await createSwimRoutineFromPreset(p, pool);
        toast(`「${r.name}」を作りました`);
        navigate(`/swim-routine/${r.id}`);
      };
      const poolSeg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'プール' });
      const drawPool = () => poolSeg.replaceChildren(...Object.entries(POOL_LABEL).map(([v, l]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(pool === v), onclick: () => { pool = v; drawPool(); },
      }, l)));
      drawPool();
      return h('div', { class: 'preset-list' },
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'どのプールで泳ぎますか'), poolSeg),
        h('p', { class: 'hint' }, '作ったメニューは、スイムのルーティンとして ▶ で始められます(選んだプールで記録します)。距離・本数・休みは自由に直せます。'),
        h('button', { type: 'button', class: 'link-btn', onclick: () => openGuide('sprint') }, '考え方を読む:マケボイ流スプリントの方法論'),
        SWIM_PRESET_GROUPS.map((g) => h('section', { class: 'card preset-group', 'aria-label': g.title },
          h('div', { class: 'trial-head' }, h('h2', {}, g.title)),
          h('p', { class: 'preset-aim' }, g.aim),
          h('ul', { class: 'preset-rules' }, g.rules.map((x) => h('li', {}, x))),
          h('div', { class: 'stack' }, g.presets.map((p) => {
            const t = practiceTotals(p.blocks, () => []);
            return h('button', { type: 'button', class: 'preset-row', onclick: () => make(p) },
              h('span', { class: 'info' },
                h('span', { class: 'name' }, p.name),
                h('span', { class: 'meta' }, `${p.blocks.length}ブロック · ${m(t.distance)}${p.blocks.some((x) => x.unit !== 'time' && x.distance == null) ? '(空のブロックを除く)' : ''}${t.aoDistance ? ` · AO ${m(t.aoDistance)}/${Math.round(t.aoSeconds)}秒` : ''}`),
                h('span', { class: 'meta' }, p.note)),
              h('span', { class: 'preset-make' }, '作る'));
          })))));
    },
  });
}

/** 新しいスイムのルーティンを作って編集を開く */
export async function newSwimRoutine() {
  const name = prompt('ルーティンの名前', 'スプリント練習');
  if (!name || !name.trim()) return;
  const r = await saveSwimRoutine({ name: name.trim(), blocks: [], pool: (await getLastConditions()).pool || 'short' });
  navigate(`/swim-routine/${r.id}`);
}

const m = (v) => `${Math.round(v).toLocaleString('ja-JP')}m`;

/* ======================= #/swim(スイムタブ) ======================= */

/** スイムのルーティンの並べ替えと削除 */
function reorderRoutineList(routines) {
  openReorder({
    title: 'スイムのルーティンの並べ替え・削除',
    rows: routines.map((r) => ({ key: r.id, label: r.name, sub: `${r.pool ? `${POOL_LABEL[r.pool]} · ` : ''}${routineSummary(r.blocks)}` })),
    deletable: true, deleteWhat: 'ルーティン',
    onDone: async (ids, removed) => {
      await applyRoutineListEdit(ids, removed);
      toast(removed.length ? `${removed.length}件を削除し、並び順を保存しました` : '並び順を保存しました(ホームの一覧も同じ順です)');
      renderSwimTab();
    },
  });
}

/** スイムタブの「日付を選んで記録」「タイム記録」を出すか(既定は隠す。アプリを開いている間は覚えておく) */
let swimExtrasOpen = false;

export async function renderSwimTab() {
  const active = await getActivePoolSession();
  const routines = await listSwimRoutines();
  const lastDates = await getSwimRoutineLastDates();
  const series = await seriesSection(renderSwimTab);
  const startPast = () => openOverlay({
    title: '日付を選んで記録',
    render(api) {
      const dIn = h('input', { id: 'swim-date', class: 'input', type: 'date', max: localDate(), value: localDate() });
      return h('div', { class: 'form' },
        h('div', { class: 'field' }, h('label', { for: 'swim-date' }, '泳いだ日'), dIn),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => { const d = dIn.value || localDate(); api.close(); chooseStart({ date: d }); } }, 'この日のスイム練習を記録する'));
    },
  });
  mount(h('div', {},
    h('header', { class: 'topbar' }, h('div', { class: 'topbar-title' }, h('div', { class: 'topbar-title-row' }, h('h1', { class: 'topbar-h' }, 'スイム'),
      foldToggle({ open: swimExtrasOpen, label: '「日付を選んで記録」と「タイム記録」', onToggle: () => { swimExtrasOpen = !swimExtrasOpen; renderSwimTab(); } })))),
    active ? h('section', { class: 'active-card', 'aria-label': '記録中のスイム練習' },
      h('div', {},
        h('p', { class: 'label', style: { color: 'var(--accent)', fontWeight: 700 } }, '記録中'),
        h('p', { style: { fontSize: '15px', fontWeight: 700 } }, `スイム練習 · ${formatDateJa(active.date)}`)),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', onclick: () => navigate(`/pool/${active.id}`) }, '再開'))) : null,
    h('div', { class: 'section-head', style: { paddingTop: '8px' } }, h('h2', {}, 'スイム練習')),
    h('div', { class: 'stack' },
      h('button', { class: 'btn btn-primary btn-block pool-start', onclick: () => chooseStart() }, active ? 'スイム練習を再開' : 'スイム練習を始める'),
      // 普段は使わないので、見出しの右のボタンで出す
      swimExtrasOpen ? h('button', { class: 'btn btn-ghost btn-block', onclick: startPast }, '日付を選んで記録(過去の分)') : null),
    swimExtrasOpen ? h('div', { class: 'section-head' }, h('h2', {}, 'タイム記録')) : null,
    swimExtrasOpen ? h('div', { class: 'stack' },
      h('button', { class: 'btn btn-light btn-block time-record-start', onclick: startTimeRecord }, 'タイム記録(大会など)'),
      h('button', { class: 'btn btn-ghost btn-block time-paste', onclick: pasteTimes }, 'タイムをまとめて貼り付け'),
      h('p', { class: 'hint', style: { padding: '0 4px' } }, '練習メニューをブロック(例:メイン 15m × 6 AO)で入れ、ブロックの中でタイムを測れます。練習の外(大会など)のタイムは「タイム記録」から入れます。どちらも「履歴」タブに並びます。')) : null,
    h('div', { class: 'section-head' }, h('h2', {}, 'スイムのルーティン'),
      h('div', { class: 'row', style: { gap: '8px' } },
        routines.length ? h('button', { class: 'link-btn sort-btn', type: 'button', 'aria-label': 'ルーティンの並べ替え・削除', onclick: () => reorderRoutineList(routines) }, icon('grip', 20)) : null,
        h('button', { class: 'link-btn', type: 'button', onclick: chooseSwimPreset }, 'プリセット'),
        h('button', { class: 'link-btn', type: 'button', onclick: newSwimRoutine }, '+ 作る'))),
    h('div', { class: 'stack' },
      routines.length ? routines.map((r) => h('div', { class: 'routine-row' },
        h('a', { class: 'info', href: `#/swim-routine/${r.id}`, 'aria-label': `${r.name}を編集` },
          h('span', { class: 'name' }, r.name),
          h('span', { class: 'meta' }, `${r.pool ? `${POOL_LABEL[r.pool]} · ` : ''}${routineSummary(r.blocks)} · ${lastDates.get(r.id) ? `前回 ${formatDateShort(lastDates.get(r.id))}` : '未実施'} · 押して編集`)),
        h('button', { class: 'play-btn', 'aria-label': `${r.name}で始める`, onclick: () => startPool({ routineId: r.id }) }, icon('play'))))
        : h('p', { class: 'empty', style: { padding: '8px 4px' } }, '練習メニューをルーティンにしておくと、▶ で同じメニューから始められます。「+ 作る」か、練習の画面の「このメニューをルーティンとして保存」で作れます。')),
    h('div', { class: 'section-head' }, h('h2', {}, '練習タイムの系統')),
    series,
  ), { showNav: true, navKey: 'swim' });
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

/* ======================= #/pool/:id(スイム練習) ======================= */

/* ======================= スイム前・スイム後 ======================= */
// スイムのルーティン・スイム練習のメニューの一番上に「スイム前ルーティン」、一番下に「スイム後ルーティン」を置く。
// 中身はジムと同じ種目の並び(routines 表の kind 'swimPre' / 'swimPost')。記録はジムと同じ入力画面で行い、スイム練習につなぐ。

const PART_LABEL = { pre: 'スイム前', post: 'スイム後' };

/** パネルを閉じ、履歴が戻ってから fn を呼ぶ(閉じる操作の「戻る」で、移った画面が戻されないように) */
function closeThen(api, fn) {
  window.addEventListener('popstate', () => fn(), { once: true });
  api.close();
}

/**
 * スイム前・スイム後の表示に使う情報を読む。src はスイムのルーティンかスイム練習。
 * withRecord: スイム練習のとき、記録(練習)と完了したセット数も読む
 */
async function loadSwimParts(src, withRecord) {
  const out = {};
  for (const part of ['pre', 'post']) {
    const routine = await getSwimPartRoutine(src[`${part}RoutineId`]);
    const workout = withRecord ? await getSwimPartWorkout(src, part) : null;
    const sets = workout ? await listSets(workout.id) : [];
    out[part] = { routine, workout, done: sets.filter((x) => x.done).length, total: sets.length };
  }
  return out;
}

/**
 * スイム前・スイム後のルーティンを選ぶパネル。onPick(routineId | null) で知らせる
 * target: { type: 'routine' | 'session', id }(新しく作ったルーティンを選ぶ先)
 * allowNone: 「ルーティンなしで始める」を出す(スイム練習のとき)
 */
async function chooseSwimPartRoutine({ part, target, allowNone = false, onPick }) {
  const label = PART_LABEL[part];
  let routines = await listSwimPartRoutines(part);
  openOverlay({
    title: `${label}ルーティンを選ぶ`,
    render(api) {
      const wrap = h('div', {});
      const manage = () => openReorder({
        title: `${label}ルーティンの並べ替え・削除`,
        rows: routines.map((r) => ({ key: r.id, label: r.name, sub: `${r.items.length}種目` })),
        deletable: true, deleteWhat: `${label}ルーティン`,
        onDone: async (ids, removed) => {
          await applyRoutineListEdit(ids, removed);
          routines = await listSwimPartRoutines(part);
          toast(removed.length ? `${removed.length}件を削除し、並び順を保存しました` : '並び順を保存しました');
          drawList();
        },
      });
      function drawList() {
        wrap.replaceChildren(
          h('div', { class: 'section-head', style: { paddingTop: '4px' } },
            h('h2', {}, `${label}ルーティン`),
            routines.length ? h('button', { class: 'link-btn sort-btn', type: 'button', 'aria-label': `${label}ルーティンの並べ替え・削除`, onclick: manage }, icon('grip', 20)) : null),
          h('div', { class: 'stack' },
            routines.length ? routines.map((r) => h('div', { class: 'routine-row' },
              h('button', { type: 'button', class: 'info', style: { background: 'none', border: 0, padding: 0, textAlign: 'left' }, onclick: () => closeThen(api, () => onPick(r.id)) },
                h('span', { class: 'name' }, r.name),
                h('span', { class: 'meta' }, `${r.items.length}種目 · 押して選ぶ`)),
              h('button', { class: 'link-btn', type: 'button', onclick: () => closeThen(api, () => navigate(`/routine/${r.id}`)) }, '直す')))
              : h('p', { class: 'empty', style: { padding: '8px 4px' } }, `${label}ルーティンはまだありません。「+ 新しく作る」から、種目を選んで作れます。`),
            h('button', {
              class: 'btn btn-dashed btn-block', type: 'button',
              onclick: () => closeThen(api, () => navigate(`/routine/new?part=${part}&attach=${target.type}:${target.id}`)),
            }, '+ 新しく作る'),
            allowNone ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => closeThen(api, () => onPick(null)) }, 'ルーティンなしで始める(種目をその場で選ぶ)') : null));
      }
      drawList();
      return wrap;
    },
  });
}

/**
 * スイム前・スイム後のボタン。
 * ctx: { part, info(loadSwimParts の結果の part 分), mode: 'routine' | 'session', target, live, onChanged }
 *  routine(スイムのルーティンの編集):押すと 選ぶ・直す・外す
 *  session(スイム練習):押すと 記録を開く/選んであるルーティンで始める/選ぶ。︙ で選び直す・外す・記録の削除
 */
function swimPartCard({ part, info, mode, target, onChanged }) {
  const label = PART_LABEL[part];
  const { routine, workout } = info;
  const select = (id) => setSwimPartRoutine(target, part, id).then(onChanged);
  const pick = (start) => chooseSwimPartRoutine({
    part, target, allowNone: start,
    onPick: async (id) => {
      await setSwimPartRoutine(target, part, id);
      if (!start) { await onChanged(); return; }
      const w = await startSwimPart(target.id, part);
      navigate(`/workout/${w.id}`);
    },
  });

  let main; let meta; let onTap;
  if (mode === 'session' && workout) {
    main = workout.title || label;
    meta = workout.status === 'active' ? `記録中 · 完了 ${info.done}/${info.total} セット · 押して開く` : `済み · ${info.done}セット · 押して見る`;
    onTap = () => navigate(`/workout/${workout.id}`);
  } else if (routine) {
    main = routine.name;
    meta = mode === 'session' ? `${routine.items.length}種目 · 押して始める` : `${routine.items.length}種目 · 押して選び直す・直す`;
    onTap = mode === 'session'
      ? async () => { const w = await startSwimPart(target.id, part); navigate(`/workout/${w.id}`); }
      : () => menu();
  } else {
    main = 'なし';
    meta = mode === 'session' ? '押して選ぶ・作る・始める' : '押して選ぶ・作る';
    onTap = () => pick(mode === 'session');
  }

  function menu() {
    actionSheet({
      title: `${label}ルーティン`,
      actions: [
        mode === 'session' && workout && { label: '記録を開く', onSelect: onTap },
        !workout && { label: routine ? '別のルーティンを選ぶ' : 'ルーティンを選ぶ', onSelect: () => pick(false) },
        routine && { label: `「${routine.name}」の中身を直す`, onSelect: () => navigate(`/routine/${routine.id}`) },
        !workout && routine && { label: '外す(ルーティンは残ります)', onSelect: () => select(null) },
        mode === 'session' && workout && {
          label: `この${label}の記録を削除`, danger: true,
          onSelect: async () => {
            if (!confirm(`この${label}の記録を削除しますか?入力したセットも消えます。`)) return;
            await deleteWorkout(workout.id); toast('削除しました'); await onChanged();
          },
        },
      ].filter(Boolean),
    });
  }

  const showMenu = mode === 'session' ? (workout || routine) : routine;
  return h('div', { class: `routine-row swim-part${workout ? ' has-record' : ''}` },
    h('button', { type: 'button', class: 'info', onclick: onTap, 'aria-label': `${label}ルーティン:${main}` },
      h('span', { class: 'tag-mini' }, `${label}ルーティン`),
      h('span', { class: 'name' }, main),
      h('span', { class: 'meta' }, meta)),
    showMenu ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${label}ルーティンのメニュー`, onclick: menu }, icon('more')) : null);
}

export async function renderPool({ params }) {
  let session = await getPoolSession(params.id);
  if (!session) { toast('スイム練習が見つかりません'); navigate('/swim', { replace: true }); return; }
  session = { blocks: [], pool: 'short', durationMin: null, distanceManual: null, face: null, ...session };
  const live = session.status === 'active';
  let times = await listSwimTimes(session.id);
  const seriesMap = new Map((await listSeries()).map((s) => [s.id, s]));
  const timesOf = (key) => times.filter((t) => t.blockKey === key);
  const save = async (patch) => { session = await savePoolSession({ ...session, ...patch }); };
  let parts = await loadSwimParts(session, true);
  // スイム前・スイム後を選び直したとき:練習を読み直して描き直す
  const refreshParts = async () => { session = { ...session, ...(await getPoolSession(session.id)) }; parts = await loadSwimParts(session, true); draw(true); };

  async function onFinish() {
    const empty = !session.blocks.length && !times.length && !parts.pre.workout && !parts.post.workout;
    if (empty && !confirm('ブロックもタイムもまだありません。終了しますか?(この練習は残りません)')) return;
    if (empty) { await deletePoolSession(session.id); navigate('/swim', { replace: true }); return; }
    // ルーティンから始めてメニューを変えたら、ルーティンにも反映するか聞く
    if (session.routineId) {
      const r = await getRoutine(session.routineId);
      const shape = (x) => JSON.stringify([(x.blocks || []).map(({ key, ...rest }) => rest), x.preRoutineId || null, x.postRoutineId || null]);
      if (r && shape(r) !== shape(session) && confirm(`メニューを変えました。ルーティン「${r.name}」にも反映しますか?`)) {
        await applyPracticeToRoutine(session);
        toast(`ルーティン「${r.name}」に反映しました`);
      }
    }
    await finishPoolSession(session.id);
    toast('お疲れさまでした');
    navigate('/history', { replace: true });
  }
  async function saveAsRoutine() {
    if (!session.blocks.length) { toast('ブロックがまだありません'); return; }
    const name = prompt('ルーティンの名前', `${formatDateShort(session.date)} のメニュー`);
    if (!name || !name.trim()) return;
    const r = await createSwimRoutineFromPractice(session.id, name.trim());
    toast(`ルーティン「${r.name}」を作りました`);
  }
  async function onDelete() {
    if (!confirm('このスイム練習を削除しますか?ブロックとタイムも消えます。')) return;
    await deletePoolSession(session.id);
    toast('削除しました');
    navigate(live ? '/swim' : '/history', { replace: true });
  }

  /* ---------- ブロック ---------- */
  function addBlock() {
    const prev = session.blocks[session.blocks.length - 1] || null;
    openBlockEditor({
      block: newBlock(newBlockKey(), prev), isNew: true,
      onSave: async (b) => { await save({ blocks: [...session.blocks, b] }); draw(true); },
    });
  }
  function editBlock(b) {
    openBlockEditor({
      block: b, isNew: false,
      onSave: async (nb) => { await save({ blocks: session.blocks.map((x) => (x.key === b.key ? nb : x)) }); draw(true); },
      onDelete: () => removeBlock(b),
    });
  }
  async function removeBlock(b) {
    const n = timesOf(b.key).length;
    if (!confirm(n ? `このブロックを削除しますか?測ったタイム ${n}本も消えます。` : 'このブロックを削除しますか?')) return false;
    session = await deletePracticeBlock(session, b.key);
    times = await listSwimTimes(session.id);
    draw(true);
    return true;
  }
  function blockMenu(b, i) {
    const list = session.blocks;
    actionSheet({
      title: `${categoryLabel(b.category)} ${blockMain(b)}`,
      actions: [
        { label: '編集', onSelect: () => editBlock(b) },
        { label: '複製(すぐ下に同じブロック)', onSelect: async () => { const c = { ...b, key: newBlockKey() }; const next = list.slice(); next.splice(i + 1, 0, c); await save({ blocks: next }); draw(true); } },
        { label: 'このブロックを削除', danger: true, onSelect: () => removeBlock(b) },
      ].filter(Boolean),
    });
  }

  /* ---------- 画面 ---------- */
  let first = true;
  function draw(keepScroll = false) {
    const totals = practiceTotals(session.blocks, timesOf);
    const dist = practiceDistance(session, totals);
    const manual = session.distanceManual != null;
    const keys = new Set(session.blocks.map((b) => b.key));
    const free = times.filter((t) => !t.blockKey || !keys.has(t.blockKey));

    const durBtn = cellButton({
      value: session.durationMin, placeholder: '—', label: '練習時間(分)',
      onOpen: (btn) => openValuePad({
        title: '練習時間', unit: '分', value: session.durationMin, start: 90, steps: [5, 15, 30], min: 0,
        onChange: async (v) => { btn.setValue(v); await save({ durationMin: v }); },
      }),
    });

    mount(h('div', {},
      h('header', { class: 'topbar workout-top' },
        h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => (live ? navigate('/swim') : back('/history')) }, icon('back')),
        h('div', { class: 'topbar-title' },
          h('span', { class: 'topbar-sub' }, formatDateJa(session.date)),
          h('span', { class: 'topbar-h' }, 'スイム練習')),
        live ? h('button', { class: 'btn btn-light', onclick: onFinish }, '終了')
          : h('button', { class: 'btn btn-light', onclick: () => back('/history') }, '完了')),

      // 集計:総距離(手で直せる)・AO の距離と秒数・強度ごとの距離
      h('section', { class: 'card practice-sum', 'aria-label': '練習の集計' },
        h('div', { class: 'calc-box' },
          // 総距離は押すと手で直せる
          h('button', {
            type: 'button', class: 'cb grow sum-edit', 'aria-label': `総距離 ${m(dist)}(押すと直せます)`,
            onclick: () => openValuePad({
              title: '総距離', unit: 'm', value: dist, start: dist, steps: [25, 100, 500], min: 0,
              onChange: async (v) => { await save({ distanceManual: v }); draw(true); },
            }),
          }, h('span', { class: 'k' }, manual ? '総距離(手入力)' : '総距離'),
          h('span', { class: 'num big' }, m(dist), h('span', { class: 'edit-mark', 'aria-hidden': 'true' }, icon('edit', 14))),
          manual ? h('span', { class: 'k' }, `自動 ${m(totals.distance)}`) : null),
          h('div', { class: 'cb' }, h('span', { class: 'k' }, 'AO の距離'), h('span', { class: 'num big' }, m(totals.aoDistance))),
          h('div', { class: 'cb' }, h('span', { class: 'k' }, 'AO の秒数'),
            h('span', { class: 'num big' }, totals.aoUnknown && !totals.aoSeconds ? '—' : `${totals.aoEstimated ? '≈' : ''}${Math.round(totals.aoSeconds)}秒`))),
        totals.aoEstimated || totals.aoUnknown || manual ? h('p', { class: 'hint sum-note' },
          totals.aoUnknown ? '全力泳の目安秒数のない AO は、秒数に入っていません。' : totals.aoEstimated ? '≈ は目安の秒数を含む見積もり。' : '',
          manual ? h('button', { type: 'button', class: 'link-btn', onclick: async () => { await save({ distanceManual: null }); draw(true); } }, '総距離を自動に戻す') : null) : null),

      // ブロック(練習メニュー)
      h('div', { class: 'section-head' }, h('h2', {}, '練習メニュー'),
        h('div', { class: 'row', style: { gap: '16px' } },
          h('span', { class: 'label' }, `${session.blocks.length}ブロック`),
          session.blocks.length > 1 ? h('button', { class: 'link-btn', type: 'button', onclick: () => reorderBlocks(session.blocks, async (next) => { await save({ blocks: next }); draw(true); }) }, icon('sort', 16), ' 並べ替え') : null)),
      h('div', { class: 'stack' },
        swimPartCard({ part: 'pre', info: parts.pre, mode: 'session', target: { type: 'session', id: session.id }, onChanged: refreshParts }),
        session.blocks.length ? session.blocks.map((b, i) => blockCard(b, i)) : h('p', { class: 'empty', style: { padding: '8px 4px' } }, '「+ ブロックを追加」から、練習メニューを1行ずつ入れてください。'),
        h('button', { class: 'btn btn-dashed btn-block', type: 'button', onclick: addBlock }, '+ ブロックを追加'),
        swimPartCard({ part: 'post', info: parts.post, mode: 'session', target: { type: 'session', id: session.id }, onChanged: refreshParts })),

      // ブロックに入っていないタイム(今までの記録など)
      free.length ? h('section', { class: 'card', style: { margin: '12px var(--gutter) 0' }, 'aria-label': 'ブロックに入っていないタイム' },
        h('h2', { style: { fontSize: '15px', marginBottom: '6px' } }, 'ブロックに入っていないタイム'),
        h('div', { class: 'trial-past' }, [...new Set(free.map((t) => t.seriesId))].map((id) => {
          const list = free.filter((t) => t.seriesId === id);
          const inf = timesSummary(list);
          return h('a', { href: `#/pool/${session.id}/time?series=${encodeURIComponent(id)}` },
            h('span', {}, seriesMap.get(id)?.name ?? seriesAutoName(list[0].conditions)),
            h('span', { class: 'num' }, `${list.length}本 · 最高 ${formatSeconds(inf.best)}`));
        }))) : null,

      h('div', { class: 'form-actions' },
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'プール'),
          h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'プール' },
            CONDITIONS.find((c) => c.key === 'pool').options.map(([v, l]) => h('button', {
              type: 'button', role: 'radio', 'aria-checked': String(session.pool === v), onclick: async () => { await save({ pool: v }); draw(true); },
            }, l)))),
        h('div', { class: 'row2' },
          h('div', { class: 'field' },
            h('label', { for: 'pool-date' }, '泳いだ日'),
            h('input', {
              id: 'pool-date', class: 'input', type: 'date', value: session.date, max: localDate(),
              onchange: async (e) => {
                if (!e.target.value) return;
                session = { ...session, ...(await setPoolSessionDate(session.id, e.target.value)) };
                times = await listSwimTimes(session.id);
                toast(`日付を ${formatDateJa(session.date)} にしました`);
                draw(true);
              },
            })),
          h('div', { class: 'field' }, h('span', { class: 'label' }, '練習時間(分)'), durBtn)),
        h('div', { class: 'field' }, h('span', { class: 'label' }, '感触'),
          h('div', { class: 'faces', role: 'radiogroup', 'aria-label': '感触' },
            FACES.map((name, i) => h('button', {
              type: 'button', role: 'radio', 'aria-checked': String(session.face === i + 1), 'aria-label': name, style: { '--fc': FACE_COLORS[i] },
              onclick: async () => { await save({ face: session.face === i + 1 ? null : i + 1 }); draw(true); },
            }, faceIcon(i + 1, 28))))),
        h('div', { class: 'field' },
          h('label', { for: 'pool-memo' }, 'この練習のメモ'),
          h('textarea', { id: 'pool-memo', class: 'input textarea', rows: 3, onchange: async (e) => { await save({ memo: e.target.value }); } }, session.memo || '')),
        session.blocks.length ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: saveAsRoutine }, 'このメニューをルーティンとして保存') : null,
        h('button', { class: 'btn btn-danger btn-block', onclick: onDelete }, live ? 'この練習を破棄' : 'この練習を削除')),
    ), { showNav: false, keepScroll: keepScroll && !first, redraw: !first });
    first = false;
  }

  function blockCard(b, i) {
    const mine = timesOf(b.key);
    const inf = timesSummary(mine);
    const secs = b.intensity === 'AO' ? blockSeconds(b, mine) : null;
    return h('article', { class: `block-card${b.intensity === 'AO' ? ' ao' : ''}`, 'data-key': b.key },
      // 上段:区分と本数×距離(左)・タイムを記録と︙(右)。下段:強度などの詳しい内容を横いっぱいに
      h('div', { class: 'block-head' },
        h('button', { type: 'button', class: 'info', onclick: () => editBlock(b), 'aria-label': `${categoryLabel(b.category)} ${blockMain(b)} を編集` },
          h('span', { class: 'tag-mini' }, categoryLabel(b.category)),
          h('span', { class: 'block-main num' }, blockMain(b))),
        h('div', { class: 'block-actions' },
          h('a', { class: 'btn btn-ghost time-btn', href: `#/pool/${session.id}/time?block=${encodeURIComponent(b.key)}` }, 'タイムを記録'),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'ブロックのメニュー', onclick: () => blockMenu(b, i) }, icon('more')))),
      h('button', { type: 'button', class: 'block-detail', onclick: () => editBlock(b), tabindex: '-1', 'aria-hidden': 'true' }, blockDetail(b)),
      b.memo ? h('p', { class: 'detail-memo' }, b.memo) : null,
      mine.length ? h('p', { class: 'block-times' },
        h('span', { class: 'num' }, mine.map((t) => (t.valid === false ? `(${formatSeconds(t.seconds)})` : formatSeconds(t.seconds))).join(' · ')),
        h('span', { class: 'hint' }, ` ${mine.length}本 · 最高 ${formatSeconds(inf.best)}${secs?.seconds != null ? ` · AO ${secs.estimated ? '≈' : ''}${Math.round(secs.seconds)}秒` : ''}`)) : null);
  }

  draw();
}

/* ======================= #/swim-routine/:id(スイムのルーティンの編集) ======================= */

export async function renderSwimRoutineEdit({ params }) {
  let r = await getRoutine(params.id);
  if (!r || r.kind !== 'swim') { toast('ルーティンが見つかりません'); navigate('/swim', { replace: true }); return; }
  r = { blocks: [], ...r };
  const save = async (patch) => { r = await saveSwimRoutine({ ...r, ...patch }); };
  let parts = await loadSwimParts(r, false);
  const refreshParts = async () => { r = { blocks: [], ...(await getRoutine(r.id)) }; parts = await loadSwimParts(r, false); draw(true); };

  function blockMenu(b, i) {
    const list = r.blocks;
    actionSheet({
      title: `${categoryLabel(b.category)} ${blockMain(b)}`,
      actions: [
        { label: '編集', onSelect: () => edit(b) },
        { label: '複製(すぐ下に同じブロック)', onSelect: async () => { const next = list.slice(); next.splice(i + 1, 0, { ...b, key: newBlockKey() }); await save({ blocks: next }); draw(true); } },
        { label: 'このブロックを削除', danger: true, onSelect: async () => { await save({ blocks: list.filter((x) => x.key !== b.key) }); draw(true); } },
      ].filter(Boolean),
    });
  }
  function edit(b) {
    openBlockEditor({
      block: b, isNew: false,
      onSave: async (nb) => { await save({ blocks: r.blocks.map((x) => (x.key === b.key ? nb : x)) }); draw(true); },
      onDelete: async () => { if (!confirm('このブロックを削除しますか?')) return false; await save({ blocks: r.blocks.filter((x) => x.key !== b.key) }); draw(true); return true; },
    });
  }
  function add() {
    openBlockEditor({
      block: newBlock(newBlockKey(), r.blocks[r.blocks.length - 1] || null), isNew: true,
      onSave: async (b) => { await save({ blocks: [...r.blocks, b] }); draw(true); },
    });
  }

  let first = true;
  function draw(keepScroll = false) {
    const t = practiceTotals(r.blocks, () => []);
    mount(h('div', {},
      h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => back('/swim') }, icon('back')),
        h('div', { class: 'topbar-title' }, h('span', { class: 'topbar-sub' }, 'スイムのルーティン'), h('span', { class: 'topbar-h' }, r.name)),
        h('button', { class: 'btn btn-primary', onclick: () => startPool({ routineId: r.id }) }, '始める')),
      h('div', { class: 'form-actions', style: { paddingTop: '4px' } },
        h('div', { class: 'field' }, h('label', { for: 'sr-name' }, '名前'),
          h('input', { id: 'sr-name', class: 'input', value: r.name, onchange: async (e) => { const v = e.target.value.trim(); if (!v) { toast('名前を入れてください'); return; } await save({ name: v }); draw(true); } })),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'プール'),
          h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'プール' },
            Object.entries(POOL_LABEL).map(([v, l]) => h('button', {
              type: 'button', role: 'radio', 'aria-checked': String(r.pool === v), onclick: async () => { await save({ pool: v }); draw(true); },
            }, l))),
          h('span', { class: 'hint' }, r.pool ? '▶ で始めると、このプールで記録します(練習の画面で変えられます)。' : 'プールを選んでおくと、▶ で始めたときにそのプールで記録します。'))),
      h('section', { class: 'card practice-sum', 'aria-label': 'メニューの集計' },
        h('div', { class: 'calc-box' },
          h('div', { class: 'cb grow' }, h('span', { class: 'k' }, '総距離'), h('span', { class: 'num big' }, m(t.distance))),
          h('div', { class: 'cb' }, h('span', { class: 'k' }, 'AO の距離'), h('span', { class: 'num big' }, m(t.aoDistance))),
          h('div', { class: 'cb' }, h('span', { class: 'k' }, 'AO の秒数'), h('span', { class: 'num big' }, `${t.aoUnknown && !t.aoSeconds ? '—' : `${Math.round(t.aoSeconds)}秒`}`)))),
      h('div', { class: 'section-head' }, h('h2', {}, 'メニュー'),
        h('div', { class: 'row', style: { gap: '16px' } },
          h('span', { class: 'label' }, `${r.blocks.length}ブロック`),
          r.blocks.length > 1 ? h('button', { class: 'link-btn', type: 'button', onclick: () => reorderBlocks(r.blocks, async (next) => { await save({ blocks: next }); draw(true); }) }, icon('sort', 16), ' 並べ替え') : null)),
      h('div', { class: 'stack' },
        swimPartCard({ part: 'pre', info: parts.pre, mode: 'routine', target: { type: 'routine', id: r.id }, onChanged: refreshParts }),
        r.blocks.length ? r.blocks.map((b, i) => h('article', { class: `block-card${b.intensity === 'AO' ? ' ao' : ''}` },
          h('div', { class: 'block-head' },
            h('button', { type: 'button', class: 'info', onclick: () => edit(b), 'aria-label': `${categoryLabel(b.category)} ${blockMain(b)} を編集` },
              h('span', { class: 'tag-mini' }, categoryLabel(b.category)),
              h('span', { class: 'block-main num' }, blockMain(b))),
            h('div', { class: 'block-actions' },
              h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'ブロックのメニュー', onclick: () => blockMenu(b, i) }, icon('more')))),
          h('button', { type: 'button', class: 'block-detail', onclick: () => edit(b), tabindex: '-1', 'aria-hidden': 'true' }, blockDetail(b)),
          b.memo ? h('p', { class: 'detail-memo' }, b.memo) : null))
          : h('p', { class: 'empty', style: { padding: '8px 4px' } }, '「+ ブロックを追加」から、メニューを1行ずつ入れてください。'),
        h('button', { class: 'btn btn-dashed btn-block', type: 'button', onclick: add }, '+ ブロックを追加'),
        swimPartCard({ part: 'post', info: parts.post, mode: 'routine', target: { type: 'routine', id: r.id }, onChanged: refreshParts })),
      h('div', { class: 'form-actions' },
        h('button', {
          class: 'btn btn-danger btn-block', type: 'button',
          onclick: async () => { if (!confirm(`ルーティン「${r.name}」を削除しますか?(これまでの練習の記録は残ります)`)) return; await deleteRoutine(r.id); toast('削除しました'); navigate('/swim', { replace: true }); },
        }, 'このルーティンを削除')),
    ), { showNav: false, keepScroll: keepScroll && !first, redraw: !first });
    first = false;
  }
  draw();
}

/**
 * テンポトレーナーの欄:使わない/使う と、使うときの設定(片側1ストロークの秒数。既定 0.50)。
 * onChange(null | 秒) で知らせる。系統は分けない(参考の記録)
 */
function tempoField(tempo, onChange) {
  const on = tempo != null;
  return h('div', { class: 'field' }, h('span', { class: 'label' }, 'テンポトレーナー'),
    h('div', { class: 'tempo-row' },
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'テンポトレーナー' },
        [[false, '使わない'], [true, '使う']].map(([v, l]) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(on === v), onclick: () => onChange(v ? (tempo ?? TEMPO_DEFAULT) : null),
        }, l))),
      on ? h('button', {
        type: 'button', class: 'cell-btn tempo-val num', 'aria-label': `テンポ ${Number(tempo).toFixed(2)}秒(押して変える)`,
        onclick: () => openValuePad({
          title: 'テンポ(片側1ストロークの秒数)', unit: '秒', value: tempo, start: TEMPO_DEFAULT, steps: [0.01, 0.05, 0.1], min: 0.1,
          onChange: (v) => { if (v != null) onChange(v); },
        }),
      }, Number(tempo).toFixed(2)) : null),
    on ? h('span', { class: 'hint' }, '片側1ストロークの秒数') : null);
}

/* ---------- ブロックの編集(下から出るパネルの代わりに全画面) ---------- */
function openBlockEditor({ block, isNew, onSave, onDelete = null }) {
  const b = { ...block, interval: { ...(block.interval || { type: 'none', sec: null }) } };
  openOverlay({
    title: isNew ? 'ブロックを追加' : 'ブロックを編集',
    render(api) {
      const wrap = h('div', { class: 'form block-form' });
      const chips = (label, list, cur, onPick) => h('div', { class: 'field' },
        h('span', { class: 'label' }, label),
        h('div', { class: 'cond-opts', role: 'radiogroup', 'aria-label': label },
          list.map(([v, l, sub]) => h('button', {
            type: 'button', role: 'radio', class: 'cond-opt', 'aria-checked': String(cur === v), title: sub || null,
            onclick: () => { onPick(v); draw(); },
          }, l))));
      const numField = (label, key, { unit, steps, start, clearable = false, hint = null }) => {
        const btn = cellButton({
          value: b[key], placeholder: clearable ? 'なし' : '—', label,
          onOpen: (el) => openValuePad({
            title: label, unit, value: b[key], start, steps, min: 0,
            onChange: (v) => { b[key] = v; el.setValue(v); },
          }),
        });
        return h('div', { class: 'field' }, h('span', { class: 'label' }, label), btn, hint ? h('span', { class: 'hint' }, hint) : null);
      };
      // メモは区分のすぐ下(書いた内容が消えないよう、描き直しても同じ要素を使う)
      const memoField = h('div', { class: 'field' }, h('label', { for: 'blk-memo' }, 'メモ'),
        h('textarea', { id: 'blk-memo', class: 'input textarea', rows: 2, oninput: (e) => { b.memo = e.target.value; } }, b.memo || ''));
      const draw = () => {
        // 「本数 × 秒数」は 0.25.0 で作れなくした。前に作ったブロックだけ、その形のまま直せる
        const isTime = b.unit === 'time';
        const opt = (key) => CONDITIONS.find((c) => c.key === key).options;
        wrap.replaceChildren(...[
          chips('区分', CATEGORIES, b.category, (v) => { b.category = v; }),
          memoField,
          // 「1本の量 × 本数」の順(表示の「15m × 6」と同じ並び)
          h('div', { class: 'row2' },
            isTime
              ? numField('1本の秒数', 'seconds', { unit: '秒', steps: [1, 5, 10], start: 10 })
              // 距離はキーボードで入れる(150・250・300 など)。下のボタンでもすぐ選べる
              : h('div', { class: 'field' }, h('label', { for: 'blk-dist' }, '1本の距離(m)'),
                h('input', {
                  id: 'blk-dist', class: 'input num-input', inputmode: 'decimal', autocomplete: 'off', value: b.distance ?? '', placeholder: '例 150',
                  oninput: (e) => {
                    const n = Number(String(e.target.value).normalize('NFKC').replace(/[^0-9.]/g, ''));
                    b.distance = n > 0 ? Math.round(n * 10) / 10 : null;
                    for (const c of wrap.querySelectorAll('[aria-label="距離をすぐ選ぶ"] .cond-opt')) c.setAttribute('aria-checked', String(Number(c.dataset.d) === b.distance));
                  },
                })),
            numField('本数', 'count', { unit: '本', steps: [1, 2, 5], start: 1 })),
          !isTime ? h('div', { class: 'cond-opts', 'aria-label': '距離をすぐ選ぶ' },
            [12.5, 15, 20, 25, 50].map((d) => h('button', {
              type: 'button', class: 'cond-opt', 'data-d': String(d), 'aria-checked': String(Number(b.distance) === d), onclick: () => { b.distance = d; draw(); },
            }, `${d}m`))) : null,
          isTime
            ? numField('1本の目安の距離(なくてもよい)', 'distance', { unit: 'm', steps: [1, 5, 25], start: 15, clearable: true, hint: '入れると総距離と AO の距離に数えます(例:10秒ダッシュ ≈ 15m)' })
            : null,
          chips('強度', INTENSITIES.map(([v, l, sub]) => [v, l, sub]), b.intensity, (v) => { b.intensity = v; }),
          // 全力泳の目安秒数:AO のときだけ。AO の秒数の集計に使う大事な項目なので枠で目立たせる
          !isTime && b.intensity === 'AO' ? h('div', { class: 'ao-sec-box' },
            numField('全力泳の目安秒数', 'seconds', { unit: '秒', steps: [1, 5, 10], start: 10, clearable: true, hint: 'AO の秒数に使います。タイムを測った本数は、測ったタイムを使います' })) : null,
          h('button', { type: 'button', class: 'link-btn', style: { marginTop: '-8px' }, onclick: () => openGuide('intensity') }, 'E・M・H・AO、サイクルとレストの決まり'),
          b.intensity === 'build' || b.intensity === 'descend'
            ? chips('どこまで上げるか', LEVELS, b.intensityTo || 'H', (v) => { b.intensityTo = v; }) : null,
          h('div', { class: 'field' }, h('span', { class: 'label' }, '間隔'),
            h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': '間隔' },
              INTERVALS.map(([v, l]) => h('button', {
                type: 'button', role: 'radio', 'aria-checked': String(b.interval.type === v),
                onclick: () => { b.interval = { type: v, sec: v === 'none' ? null : (b.interval.sec || 60) }; draw(); },
              }, l))),
            b.interval.type !== 'none' ? h('button', {
              type: 'button', class: 'cell-btn', 'aria-label': b.interval.type === 'cycle' ? 'サイクルの時間' : 'レストの時間',
              onclick: () => openRestPicker({
                title: b.interval.type === 'cycle' ? 'サイクル(1本ごとの出発間隔)' : 'レスト(1本ごとの休み)', value: b.interval.sec || 60,
                onDone: (s) => { b.interval.sec = s; draw(); },
              }),
            }, clockText(b.interval.sec)) : null),
          chips('泳法', opt('stroke'), b.stroke, (v) => { b.stroke = v; }),
          b.stroke === 'other' ? h('div', { class: 'field' }, h('label', { for: 'blk-stroke' }, '泳法の名前'),
            h('input', { id: 'blk-stroke', class: 'input', value: b.strokeOther || '', placeholder: '例:平バタ、IMスライド', oninput: (e) => { b.strokeOther = e.target.value; } })) : null,
          chips('スタート', opt('start'), b.start, (v) => { b.start = v; }),
          chips('器具', opt('gear'), b.gear, (v) => { b.gear = v; }),
          b.gear === 'other' ? h('div', { class: 'field' }, h('label', { for: 'blk-gear' }, '器具名'),
            h('input', { id: 'blk-gear', class: 'input', value: b.gearOther || '', placeholder: '例:シュノーケル', oninput: (e) => { b.gearOther = e.target.value; } })) : null,
          chips('水着', opt('suit'), b.suit || 'practice', (v) => { b.suit = v; }),
          tempoField(b.tempo, (v) => { b.tempo = v; draw(); }),
          h('button', {
            class: 'btn btn-primary btn-block', type: 'button',
            onclick: async () => {
              // 本数・距離は空でもよい(アップ・ダウンなどを後で決める)
              if (b.stroke === 'other' && !String(b.strokeOther || '').trim()) { toast('泳法の名前を入れてください'); return; }
              api.close();
              await onSave({ ...b });
            },
          }, isNew ? '追加する' : '保存'),
          onDelete ? h('button', { class: 'btn btn-danger btn-block', type: 'button', onclick: async () => { if (await onDelete()) api.close(); } }, 'このブロックを削除') : null,
        ].filter(Boolean));
      };
      draw();
      return wrap;
    },
  });
}

/* ======================= #/pool/:id/time(タイムを測る) ======================= */
//  ?block=KEY … そのブロックのタイム(条件はブロックとプールから)/?series=ID … ブロックに入っていないその系統/なし … ブロックに入れない

export async function renderPoolTime({ params, query = {} }) {
  let session = await getPoolSession(params.id);
  if (!session) { toast('スイム練習が見つかりません'); navigate('/swim', { replace: true }); return; }
  const block = (session.blocks || []).find((b) => b.key === query.block) || null;
  // タイム記録(練習の外:大会など)。練習の画面は持たず、この画面で日付・メモ・削除を扱う
  const isRecord = session.kind === 'times';
  const blockKey = block ? block.key : null;
  let times = await listSwimTimes(session.id);
  let seriesMap = new Map((await listSeries()).map((s) => [s.id, s]));
  const keys = new Set((session.blocks || []).map((b) => b.key));
  // この画面で扱うタイム:ブロックのタイム/ブロックに入っていないタイム
  const scope = () => times.filter((t) => (blockKey ? t.blockKey === blockKey : (!t.blockKey || !keys.has(t.blockKey))));

  // 最初の条件:ブロックなら ブロック+プール+最後に使った計測方法。ほかは この画面の最後のタイム → 前回の条件
  const lastAll = await getLastConditions();
  let cond;
  if (block) {
    const mine = scope();
    cond = blockConditions(block, session.pool || lastAll.pool, mine.length ? mine[mine.length - 1].conditions.timing : lastAll.timing);
  } else if (query.series) {
    const list = scope().filter((t) => t.seriesId === query.series);
    cond = normalizeConditions(list.length ? list[list.length - 1].conditions : lastAll);
  } else {
    const mine = scope();
    // タイム記録(大会など)の最初は 大会公式・飛び込み
    cond = normalizeConditions(mine.length ? mine[mine.length - 1].conditions
      : (isRecord ? { ...lastAll, timing: 'official', start: 'dive', gear: 'none' } : lastAll));
  }
  // テンポトレーナー:この画面の最後のタイム → ブロックの設定。1本ずつ保存する(系統は分けない)
  const lastHere = scope()[scope().length - 1];
  let tempo = lastHere ? (lastHere.tempo ?? null) : (block?.tempo ?? null);
  let digits = '';
  let condOpen = !scope().length && !block;

  const curSeriesId = () => seriesIdOf(cond);
  const seriesTimes = (id) => scope().filter((t) => t.seriesId === id);

  async function record() {
    const sec = digitsToSeconds(digits);
    if (sec == null) { toast('タイムを入れてください'); return; }
    if (cond.gear === 'other' && !cond.gearOther) { toast('器具の名前を入れてください'); return; }
    if (cond.stroke === 'other' && !cond.strokeOther) { toast('泳法の名前を入れてください'); return; }
    await addSwimTime(session, cond, sec, { blockKey, tempo });
    condOpen = false;
    times = await listSwimTimes(session.id);
    seriesMap = new Map((await listSeries()).map((s) => [s.id, s]));
    digits = '';
    if (block && scope().length === Number(block.count)) toast(`${block.count}本 そろいました`);
    draw(true);
  }

  /** 入れたあとで、計測方法やプールを直す(選び間違い。直すと系統も付け替わる) */
  function fixMenu(t, n) {
    const c = normalizeConditions(t.conditions);
    const fix = async (patch, msg) => {
      await changeSwimTimeConditions(t, { ...c, ...patch });
      times = await listSwimTimes(session.id);
      toast(msg); draw(true);
    };
    actionSheet({
      title: `${n}本目 ${formatSeconds(t.seconds)}:いまは ${optionLabel('pool', c.pool)}・${optionLabel('timing', c.timing)}・${optionLabel('suit', c.suit)}`,
      actions: [
        ...CONDITIONS.find((x) => x.key === 'suit').options.filter(([v]) => v !== c.suit)
          .map(([v, l]) => ({ label: `水着を「${l}」に直す`, onSelect: () => fix({ suit: v }, `水着を${l}に直しました`) })),
        ...CONDITIONS.find((x) => x.key === 'timing').options.filter(([v]) => v !== c.timing)
          .map(([v, l]) => ({ label: `計測を「${l}」に直す`, onSelect: () => fix({ timing: v }, `計測を${l}に直しました`) })),
        ...CONDITIONS.find((x) => x.key === 'pool').options.filter(([v]) => v !== c.pool)
          .map(([v, l]) => ({ label: `プールを「${l}」に直す`, onSelect: () => fix({ pool: v }, `プールを${l}に直しました`) })),
      ],
    });
  }

  function timeMenu(t, n) {
    actionSheet({
      title: `${n}本目 ${formatSeconds(t.seconds)}`,
      actions: [
        { label: t.valid === false ? '有効に戻す' : '無効にする(フライングなど。最高と平均から外す)', onSelect: async () => { await saveSwimTime({ ...t, valid: t.valid === false }); times = await listSwimTimes(session.id); draw(true); } },
        { label: '計測方法・プール・水着を直す', onSelect: () => fixMenu(t, n) },
        { label: t.tempo != null ? `テンポを直す(いまは ${Number(t.tempo).toFixed(2)})` : 'テンポを入れる', onSelect: () => openValuePad({
          title: `${n}本目のテンポ(片側1ストロークの秒数)`, unit: '秒', value: t.tempo, start: tempo ?? TEMPO_DEFAULT, steps: [0.01, 0.05, 0.1], min: 0.1,
          onChange: async (v) => { t = await saveSwimTime({ ...t, tempo: v }); times = await listSwimTimes(session.id); draw(true); },
        }) },
        { label: 'この記録を削除', danger: true, onSelect: async () => { await deleteSwimTime(t.id); times = await listSwimTimes(session.id); draw(true); } },
      ],
    });
  }

  /* ---------- 部品 ---------- */
  function conditionRows() {
    return CONDITIONS.map((c) => h('div', { class: 'cond-row', role: 'radiogroup', 'aria-label': c.label },
      h('span', { class: 'cond-label' }, c.label),
      h('div', { class: 'cond-opts' },
        c.options.map(([v, label]) => h('button', {
          type: 'button', role: 'radio', class: 'cond-opt', 'aria-checked': String(String(cond[c.key]) === String(v)),
          onclick: () => { cond = normalizeConditions({ ...cond, [c.key]: v }); draw(true); },
        }, label)),
        // 距離は任意の値も入れられる
        c.key === 'distance' ? h('button', {
          type: 'button', role: 'radio', class: 'cond-opt',
          'aria-checked': String(!c.options.some(([v]) => Number(v) === Number(cond.distance))),
          onclick: () => {
            const v = prompt('距離(m)', c.options.some(([x]) => Number(x) === Number(cond.distance)) ? '' : String(cond.distance));
            const n = Math.round(Number(String(v ?? '').normalize('NFKC')));
            if (!v) return;
            if (!(n > 0 && n <= 1500)) { toast('距離は 1〜1500 の数字で入れてください'); return; }
            cond = normalizeConditions({ ...cond, distance: n }); draw(true);
          },
        }, c.options.some(([v]) => Number(v) === Number(cond.distance)) ? '任意' : `${cond.distance}m(任意)`) : null)));
  }

  function keypad(display, note) {
    const press = (k) => {
      if (k === 'del') digits = digits.slice(0, -1);
      else if (k === '.') { if (!digits.includes('.')) digits = (digits || '0') + '.'; }
      else if (digits.replace('.', '').length < 6) digits += k;
      const sec = digitsToSeconds(digits);
      display.textContent = digits ? (sec != null ? formatSeconds(sec) : digits) : '--.--';
      display.classList.toggle('empty', !digits);
      note.textContent = digits && !digits.includes('.') && digits.length >= 3
        ? (sec != null ? `「${digits}」→ ${formatSeconds(sec)}` : '秒の部分は 59 までです') : ' ';
    };
    return h('div', { class: 'keypad' },
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => h('button', {
        type: 'button', class: 'key', 'aria-label': k === 'del' ? '1文字消す' : k === '.' ? '小数点' : k, onclick: () => press(k),
      }, k === 'del' ? '⌫' : k)));
  }

  /* ---------- 画面 ---------- */
  let first = true;
  function draw(keepScroll = false) {
    const sid = curSeriesId();
    const known = seriesMap.get(sid);
    const mine = seriesTimes(sid);
    const info = timesSummary(mine);
    const all = scope();
    const display = h('span', { class: `time-display num${digits ? '' : ' empty'}` }, digits ? formatSeconds(digitsToSeconds(digits)) : '--.--');
    const note = h('span', { class: 'hint key-note' }, ' ');
    const others = [...new Set(all.map((t) => t.seriesId))].filter((id) => id !== sid);
    const goBack = async () => {
      if (isRecord) {
        // 1本も入れずに戻ったタイム記録は残さない
        if (!times.length) await deletePoolSession(session.id);
        back('/swim');
        return;
      }
      back(`/pool/${session.id}`);
    };
    const backLabel = isRecord ? '完了' : '練習に戻る';

    mount(h('div', {},
      h('header', { class: 'topbar workout-top' },
        h('button', { class: 'icon-btn', 'aria-label': backLabel, onclick: goBack }, icon('back')),
        h('div', { class: 'topbar-title' },
          h('span', { class: 'topbar-sub' }, block ? `${categoryLabel(block.category)} ${blockMain(block)} · ${blockDetail(block)}`
            : isRecord ? [formatDateJa(session.date), session.memo].filter(Boolean).join(' · ') : `${formatDateJa(session.date)} · ブロックに入れないタイム`),
          h('span', { class: 'topbar-h' }, isRecord ? 'タイム記録' : 'タイムを測る')),
        h('button', { class: 'btn btn-light', onclick: goBack }, backLabel)),

      h('section', { class: 'card cond-card', 'aria-label': '計測の条件' },
        h('div', { class: 'series-head' },
          h('div', { class: 'info' },
            h('span', { class: 'label' }, '記録先の系統'),
            h('span', { class: `series-name${known ? '' : ' new'}` }, known ? known.name : '新しい系統(この記録で作成)')),
          block && first ? h('span', { class: 'tag-mini' }, 'ブロックの条件') : null),
        condOpen ? conditionRows() : h('div', { class: 'cond-summary' },
          h('span', { class: 'hint' }, conditionsText(cond)),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { condOpen = true; draw(true); } }, '条件を変える')),
        condOpen && (all.length || block) ? h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => { condOpen = false; draw(true); } }, '条件をたたむ') : null,
        condOpen && cond.gear === 'other' ? h('div', { class: 'field' },
          h('label', { for: 'gear-other' }, '器具名'),
          h('input', { id: 'gear-other', class: 'input', value: cond.gearOther, placeholder: '例:シュノーケル', onchange: (e) => { cond = normalizeConditions({ ...cond, gearOther: e.target.value }); draw(true); } })) : null,
        condOpen && cond.stroke === 'other' ? h('div', { class: 'field' },
          h('label', { for: 'stroke-other' }, '泳法の名前'),
          h('input', { id: 'stroke-other', class: 'input', value: cond.strokeOther, placeholder: '例:平バタ、IMスライド', onchange: (e) => { cond = normalizeConditions({ ...cond, strokeOther: e.target.value }); draw(true); } })) : null,
        // テンポは系統を分けない参考の記録。条件をたたんでいても変えられるようにする
        tempoField(tempo, (v) => { tempo = v; draw(true); })),

      h('section', { class: 'time-entry', 'aria-label': 'タイム' },
        h('span', { class: 'label' }, block ? `${mine.length + 1}本目 / ${block.count}本` : `${mine.length + 1}本目`),
        h('div', { class: 'time-read' }, display, h('span', { class: 'muted' }, '秒')),
        note,
        keypad(display, note),
        h('button', { class: 'btn btn-primary btn-block record-btn', type: 'button', onclick: record }, '記録する')),

      h('section', { class: 'card', 'aria-label': '今日の記録', style: { margin: '12px var(--gutter) 0' } },
        h('div', { class: 'trial-head' },
          h('h2', { style: { fontSize: '16px' } }, block ? 'このブロックの記録' : '今日の記録')),
        mine.length ? h('div', { class: 'swim-list' },
          mine.map((t, i) => {
            const flag = [t.valid === false ? '無効' : '', tempoText(t.tempo)].filter(Boolean).join(' · ');
            return h('button', { type: 'button', class: `swim-row${t.valid === false ? ' invalid' : ''}`, onclick: () => timeMenu(t, i + 1) },
              h('span', { class: 'n' }, `${i + 1}`),
              h('span', { class: 'num t' }, formatSeconds(t.seconds)),
              h('span', { class: 'f' }, flag));
          })) : h('p', { class: 'hint' }, 'この条件のタイムはまだありません。'),
        h('div', { class: 'calc-box' },
          h('div', { class: 'cb' }, h('span', { class: 'k' }, '最高'), h('span', { class: 'num big' }, info.best != null ? formatSeconds(info.best) : '—')),
          h('div', { class: 'cb' }, h('span', { class: 'k' }, `平均(有効 ${info.validCount}/${info.total})`), h('span', { class: 'num big' }, info.average != null ? formatSeconds(info.average) : '—')))),

      others.length ? h('section', { class: 'card', style: { margin: '12px var(--gutter) 0' }, 'aria-label': 'ほかの系統' },
        h('h2', { style: { fontSize: '15px', marginBottom: '6px' } }, block ? 'このブロックのほかの系統' : 'この練習のほかの系統'),
        h('div', { class: 'trial-past' }, others.map((id) => {
          const list = seriesTimes(id);
          const inf = timesSummary(list);
          const s = seriesMap.get(id);
          return h('button', {
            type: 'button', class: 'target-row', onclick: () => { cond = normalizeConditions(list[list.length - 1].conditions); condOpen = false; draw(); },
            'aria-label': `${s?.name ?? ''} に切り替える`,
          },
          h('span', {}, s?.name ?? seriesAutoName(list[0].conditions)),
          h('span', { class: 'num' }, `${list.length}本 · 最高 ${formatSeconds(inf.best)}`),
          h('span', {}));
        }))) : null,
      // タイム記録:日付・大会名・削除
      isRecord ? h('div', { class: 'form-actions' },
        h('div', { class: 'field' }, h('label', { for: 'rec-date' }, '日付'),
          h('input', {
            id: 'rec-date', class: 'input', type: 'date', value: session.date, max: localDate(),
            onchange: async (e) => {
              if (!e.target.value) return;
              session = { ...session, ...(await setPoolSessionDate(session.id, e.target.value)) };
              times = await listSwimTimes(session.id);
              toast(`日付を ${formatDateJa(session.date)} にしました`); draw(true);
            },
          })),
        h('div', { class: 'field' }, h('label', { for: 'rec-memo' }, '大会名・メモ'),
          h('input', { id: 'rec-memo', class: 'input', value: session.memo || '', placeholder: '例:県選手権', onchange: async (e) => { session = await savePoolSession({ ...session, memo: e.target.value.trim() }); draw(true); } })),
        h('button', {
          class: 'btn btn-danger btn-block', type: 'button',
          onclick: async () => { if (!confirm('このタイム記録を削除しますか?タイムも消えます。')) return; await deletePoolSession(session.id); toast('削除しました'); navigate('/swim', { replace: true }); },
        }, 'このタイム記録を削除')) : null,
    ), { showNav: false, keepScroll: keepScroll && !first, redraw: !first });
    first = false;
  }

  draw();
}
