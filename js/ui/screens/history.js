// 履歴:日付ごとの一覧と、練習の詳細
import { h, icon, mount, toast, faceIcon, formatDateJa, formatDateShort, FACE_COLORS, saveJsonFile } from '../dom.js';
import {
  listHistory, listSwimTimes, getWorkout, listSets, getExerciseMap, getWorkoutTrial, deleteWorkout, deletePoolSession, createRoutineFromWorkout,
  exportSelected, localDate, listDeletedTimeRecords, restoreTimeRecord,
} from '../../db/repo.js';
import { openOverlay } from '../components/overlay.js';
import { formatSeconds } from '../../domain/calc.js';
import { eventName, shortTimeParts } from '../../domain/swim.js';
import { trialStats, fmt, workoutTotals, fmtTrial } from '../../domain/calc.js';
import { practiceTotals, practiceDistance } from '../../domain/swimPractice.js';
import { FACES } from '../../domain/recordTypes.js';
import { formatSet } from '../setFormat.js';
import { navigate, back } from '../../router.js';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

function minutesBetween(a, b) {
  if (!a || !b) return null;
  return Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
}
function hhmm(iso) {
  const d = new Date(iso);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 選んで書き出す・選んで削除:選択中かどうか(mode: export / delete)と、選んだ記録(画面を描き直しても残す) */
const pick = { on: false, mode: 'export', ids: new Set(), extras: true };
/** 一覧の絞り込み(すべて / ジム / スイム)。アプリを開いている間は覚えておく */
let kindFilter = 'all';
const KIND_FILTERS = [['all', 'すべて'], ['gym', 'ジム'], ['pool', 'スイム']];

/** タイム記録の行の中身:1本ずつ「長50 Fly  15.20  壁・仲間手動」(既定と違うところだけ) */
const TIME_LINES_MAX = 8;
function timeLines(times) {
  if (!times.length) return h('span', { class: 'meta' }, 'タイムなし');
  const shown = times.length > TIME_LINES_MAX ? times.slice(0, TIME_LINES_MAX - 1) : times;
  return h('div', { class: 'hist-times' },
    shown.map((t) => {
      const p = shortTimeParts(t.conditions, t.tempo);
      const bad = t.valid === false;
      return [
        h('span', { class: 'ev' }, p.event),
        h('span', { class: `num t${bad ? ' invalid' : ''}` }, formatSeconds(t.seconds)),
        // 語の途中で折り返さない(「ゼロポ/ジ」にしない)
        h('span', { class: 'ex' }, [bad ? '無効' : '', ...(p.extras ? p.extras.split('・') : [])].filter(Boolean)
          .map((x, i, arr) => h('span', { class: 'nb' }, i < arr.length - 1 ? `${x}・` : x))),
      ];
    }),
    times.length > shown.length ? h('span', { class: 'more' }, `ほか${times.length - shown.length}本`) : null);
}

/** 削除したタイム記録を選んで戻す(タイムも一緒に戻る) */
function openRestore(list) {
  openOverlay({
    title: '削除したタイム記録を戻す',
    render(api) {
      return h('div', { class: 'form' },
        h('p', { class: 'hint' }, '「この日のタイム記録をまとめて削除」などで消したタイム記録です。「戻す」を押すと、入っていたタイムと一緒に履歴に戻ります。'),
        ...list.map(({ session: s, times }) => h('div', { class: 'card restore-item' },
          h('div', { class: 'tr-head' },
            h('h2', {}, [`${s.date.slice(0, 4)}年${formatDateJa(s.date)}`, s.memo].filter(Boolean).join(' · ')),
            h('span', { class: 'hint' }, `${times.length}本`)),
          h('p', { class: 'hint' }, times.map((t) => `${eventName(t.conditions)} ${formatSeconds(t.seconds)}`).join('、')),
          h('p', { class: 'hint' }, `削除した日 ${formatDateShort(localDate(new Date(s.updatedAt)))}`),
          h('button', {
            class: 'btn btn-light btn-block restore-btn', type: 'button',
            onclick: async () => {
              await restoreTimeRecord(s.id);
              api.close();
              toast(`${s.date.slice(0, 4)}年${formatDateJa(s.date)} のタイム記録(${times.length}本)を戻しました`);
              renderHistory();
            },
          }, '戻す'))));
    },
  });
}

export async function renderHistory() {
  const allRows = await listHistory();
  const deletedTimes = pick.on ? [] : await listDeletedTimeRecords();
  const rows = kindFilter === 'all' ? allRows : allRows.filter((r) => r.kind === kindFilter);
  const exMap = await getExerciseMap();
  const recordTypeOf = (id) => exMap.get(id)?.recordType;
  const metas = await Promise.all(rows.map(async (r) => {
    if (r.kind === 'gym') {
      const t = workoutTotals(await listSets(r.item.id), recordTypeOf, r.item.bodyweight);
      const mins = r.item.backfill ? null : minutesBetween(r.item.startedAt, r.item.endedAt);
      return [`${fmt(t.volume, 0)}kg`, `${t.exercises}種目`, `${t.sets}セット`, `${t.reps}回`, mins != null ? `${mins}分` : null].filter(Boolean).join(' · ');
    }
    const times = await listSwimTimes(r.item.id);
    const s = r.item;
    // タイム記録(大会など):タイムを1本ずつ簡略表記で(8本を超えたら7本と「ほか○本」)
    if (s.kind === 'times') return { times };
    // ブロックのある練習:総距離・AO・タイムの本数/ブロックのない練習(今までの記録):タイムの本数と系統の数
    if ((s.blocks || []).length || s.distanceManual != null) {
      const t = practiceTotals(s.blocks || [], (k) => times.filter((x) => x.blockKey === k));
      const dist = practiceDistance(s, t);
      return [`総距離 ${dist.toLocaleString('ja-JP')}m`, t.aoDistance || t.aoSeconds ? `AO ${t.aoDistance}m/${t.aoEstimated ? '≈' : ''}${Math.round(t.aoSeconds)}秒` : null,
        times.length ? `タイム ${times.length}本` : null].filter(Boolean).join(' · ');
    }
    const series = new Set(times.map((t) => t.seriesId));
    return `${times.length}本 · ${series.size}系統`;
  }));

  const groups = [];
  rows.forEach((r, i) => {
    const [y, m] = r.date.split('-');
    const key = `${y}年${Number(m)}月`;
    if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, rows: [] });
    groups[groups.length - 1].rows.push([r, metas[i]]);
  });

  // 消えた記録は選択から外す
  const keyOf = (r) => `${r.kind}:${r.item.id}`;
  const exists = new Set(allRows.map(keyOf));
  for (const k of [...pick.ids]) if (!exists.has(k)) pick.ids.delete(k);

  async function doExport() {
    const ids = [...pick.ids];
    const workoutIds = ids.filter((k) => k.startsWith('gym:')).map((k) => k.slice(4));
    const poolSessionIds = ids.filter((k) => k.startsWith('pool:')).map((k) => k.slice(5));
    const data = await exportSelected({ workoutIds, poolSessionIds, withDayExtras: pick.extras });
    const ds = data.summary.dates;
    const span = ds.length ? (ds[0] === ds[ds.length - 1] ? ds[0] : `${ds[0]}_${ds[ds.length - 1]}`).replace(/-/g, '') : localDate().replace(/-/g, '');
    const ok = await saveJsonFile(data, `velocity-quest-records-${span}.json`);
    if (ok) { pick.on = false; pick.ids.clear(); renderHistory(); }
  }

  async function doDelete() {
    const keys = [...pick.ids];
    if (!keys.length) return;
    const rowsSel = allRows.filter((r) => pick.ids.has(keyOf(r)));
    const names = rowsSel.map((r) => `・${formatDateShort(r.date)} ${r.kind === 'gym' ? (r.item.title || 'ジム') : r.item.kind === 'times' ? 'タイム記録' : 'スイム練習'}`);
    if (!confirm(`選んだ${keys.length}件の記録を削除しますか?\nセット・試技・タイムも一緒に消え、元に戻せません。\n\n${names.join('\n')}`)) return;
    for (const r of rowsSel) {
      if (r.kind === 'gym') await deleteWorkout(r.item.id); else await deletePoolSession(r.item.id);
    }
    pick.on = false; pick.ids.clear();
    toast(`${keys.length}件を削除しました`);
    renderHistory();
  }
  const startPick = (mode) => { pick.on = true; pick.mode = mode; pick.ids.clear(); renderHistory(); };
  const del = pick.mode === 'delete';

  const row = ([r, meta]) => {
    const [y, m, d] = r.date.split('-').map(Number);
    const wd = WEEK[new Date(y, m - 1, d).getDay()];
    const gym = r.kind === 'gym';
    const key = keyOf(r);
    const body = [
      h('div', { class: 'hist-date' }, h('span', { class: 'd' }, String(d)), h('span', { class: 'w' }, `${m}月 ${wd}`)),
      h('div', { class: 'info' },
        h('span', { class: 'name' }, h('span', { class: `kind ${r.kind}` }, gym ? 'ジム' : 'スイム'), gym ? (r.item.title || 'ジム') : r.item.kind === 'times' ? `タイム記録${r.item.memo ? ` · ${r.item.memo}` : ''}` : 'スイム練習'),
        meta && meta.times ? timeLines(meta.times) : h('span', { class: 'meta' }, meta)),
    ];
    if (pick.on) {
      const on = pick.ids.has(key);
      return h('button', {
        type: 'button', class: `hist-row pick${on ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(on),
        onclick: () => { if (on) pick.ids.delete(key); else pick.ids.add(key); renderHistory(); },
      }, ...body, h('span', { class: 'pick-box', 'aria-hidden': 'true' }, on ? icon('check', 16) : null));
    }
    return h('a', { class: 'hist-row', href: gym ? `#/history/${r.item.id}` : r.item.kind === 'times' ? `#/pool/${r.item.id}/record` : `#/pool/${r.item.id}` },
      ...body, h('span', { style: { color: 'var(--faint)', display: 'inline-flex', flexShrink: '0' } }, icon('forward', 18)));
  };

  mount(h('div', { class: pick.on ? 'picking' : '' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-title' }, h('h1', { class: 'topbar-h' }, pick.on ? (del ? '削除する記録を選ぶ' : '書き出す記録を選ぶ') : '履歴')),
      pick.on ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { pick.on = false; pick.ids.clear(); renderHistory(); } }, 'やめる')
        : allRows.length ? h('div', { style: { display: 'flex', gap: '4px' } },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => startPick('delete') }, '選んで削除'),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => startPick('export') }, '選んで書き出す')) : null),
    pick.on && del ? h('p', { class: 'hint', style: { padding: '0 var(--gutter) 8px' } },
      '削除する記録の右のチェックを入れ、下の「削除」を押します。') : null,
    pick.on && !del ? h('p', { class: 'hint', style: { padding: '0 var(--gutter) 8px' } },
      '別のスマホで記録した日の分を、いつものスマホに足すための書き出しです。読み込む側では、設定の「読み込む」でこのファイルを選ぶと、その端末の記録は消さずに足されます。') : null,
    allRows.length ? h('div', { class: 'segmented hist-filter', role: 'radiogroup', 'aria-label': '表示する記録' },
      KIND_FILTERS.map(([k, label]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(kindFilter === k),
        onclick: () => { kindFilter = k; renderHistory(); },
      }, label))) : null,
    rows.length ? groups.map((g) => [
      h('h2', { class: 'month-head' }, g.key),
      h('div', { class: 'stack' }, g.rows.map(row)),
    ]) : h('p', { class: 'empty' }, allRows.length ? `${kindFilter === 'gym' ? 'ジム' : 'スイム'}の記録はまだありません。`
      : 'まだ記録がありません。ジムやスイムの記録を終えると、ここに日付ごとに並びます。'),
    deletedTimes.length && kindFilter !== 'gym' ? h('div', { class: 'stack' },
      h('button', { class: 'btn btn-ghost btn-block restore-open', type: 'button', onclick: () => openRestore(deletedTimes) },
        `削除したタイム記録を戻す(${deletedTimes.length}件)`)) : null,
    pick.on && del ? h('div', { class: 'pick-bar' },
      h('button', { class: 'btn btn-danger btn-block', type: 'button', disabled: !pick.ids.size, onclick: doDelete },
        pick.ids.size ? `選んだ${pick.ids.size}件を削除` : '記録を選んでください')) : null,
    pick.on && !del ? h('div', { class: 'pick-bar' },
      h('label', { class: 'pick-extra' },
        h('input', { type: 'checkbox', checked: pick.extras, onchange: (e) => { pick.extras = e.target.checked; } }),
        h('span', {}, '同じ日の体重と試技も入れる')),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: !pick.ids.size, onclick: doExport },
        pick.ids.size ? `${pick.ids.size}件を書き出す` : '記録を選んでください')) : null,
  ), { showNav: !pick.on, navKey: 'history' });
}

export async function renderHistoryDetail({ params }) {
  const w = await getWorkout(params.id);
  if (!w) { toast('練習が見つかりません'); navigate('/history', { replace: true }); return; }
  const exMap = await getExerciseMap();
  const sets = (await listSets(w.id)).filter((x) => x.done || w.status === 'active');
  const mins = w.backfill ? null : minutesBetween(w.startedAt, w.endedAt);
  const totals = workoutTotals(sets, (id) => exMap.get(id)?.recordType, w.bodyweight);

  const blocks = [];
  for (const it of w.items) {
    const ex = exMap.get(it.exerciseId);
    if (!ex) continue;
    if (ex.recordType === 'trials') {
      const t = await getWorkoutTrial(w.id, it.key);
      if (!t || !t.attempts.length) continue;
      const st = trialStats(t.attempts);
      const unit = ex.unit || '';
      blocks.push(h('div', { class: 'card detail-ex' },
        h('h3', {}, ex.name),
        h('p', { class: 'val num', style: { fontSize: '16px' } }, t.attempts.map((a) => (a.foul ? 'F' : fmtTrial(a.value, unit))).join(' / ')),
        h('p', { class: 'hint' }, `最高 ${fmtTrial(st.best, unit)}${unit} · 平均 ${fmtTrial(st.average, unit)}${unit}(有効${st.validCount}本)`)));
      continue;
    }
    const mine = sets.filter((x) => x.itemKey === it.key);
    if (!mine.length) continue;
    let n = 0;
    blocks.push(h('div', { class: 'card detail-ex' },
      h('h3', {}, ex.name, it.pap ? h('span', { class: 'tag-mini accent' }, 'PAP') : null),
      it.baar ? h('p', { class: 'hint' }, `部位 ${it.baar.part || '—'} · コラーゲンとビタミンC ${it.baar.supplement ? '摂った' : '摂っていない'}`) : null,
      mine.map((s) => {
        const lbl = s.warmup ? 'W' : String(++n);
        return h('div', { class: 'detail-set' },
          h('span', { class: `lbl${s.warmup ? ' w' : ''}` }, lbl),
          h('span', { class: 'val' }, formatSet(ex.recordType, s) || '—'),
          s.face ? h('span', { class: 'face', role: 'img', 'aria-label': `感触:${FACES[s.face - 1]}`, style: { '--fc': FACE_COLORS[s.face - 1] } }, faceIcon(s.face, 22)) : h('span', {}));
      }),
      it.memo ? h('p', { class: 'detail-memo' }, it.memo) : null));
  }

  /** この練習の種目・セット(重さ・回数・休憩)を、新しいルーティンとして保存する */
  async function saveAsRoutine() {
    const name = prompt('ルーティンの名前', w.title && w.title !== 'フリー' ? `${w.title}(${formatDateShort(w.date)})` : `${formatDateShort(w.date)} の練習`);
    if (!name || !name.trim()) return;
    const r = await createRoutineFromWorkout(w.id, name.trim());
    toast(`ルーティン「${r.name}」を作りました`);
    navigate(`/routine/${r.id}`);
  }

  async function onDelete() {
    if (!confirm('この練習を削除しますか?')) return;
    await deleteWorkout(w.id);
    toast('削除しました');
    navigate('/history', { replace: true });
  }

  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => back('/history') }, icon('back')),
      h('div', { class: 'topbar-title' },
        h('span', { class: 'topbar-h' }, w.title || 'トレーニング'),
        h('span', { class: 'topbar-sub' }, formatDateJa(w.date))),
      h('button', { class: 'btn btn-ghost', onclick: () => navigate(`/workout/${w.id}`) }, '編集')),
    h('div', { class: 'stack' },
      h('div', { class: 'card detail-stats' },
        h('div', {}, h('span', { class: 'k' }, '総挙上重量'), h('span', { class: 'num' }, `${fmt(totals.volume, 0)}kg`)),
        h('div', {}, h('span', { class: 'k' }, '総種目数'), h('span', { class: 'num' }, String(totals.exercises))),
        h('div', {}, h('span', { class: 'k' }, '総セット数'), h('span', { class: 'num' }, String(totals.sets))),
        h('div', {}, h('span', { class: 'k' }, '総レップ数'), h('span', { class: 'num' }, String(totals.reps))),
        h('div', {}, h('span', { class: 'k' }, '時間'), h('span', { class: 'num' }, mins != null ? `${mins}分` : '—'),
          !w.backfill && w.endedAt ? h('span', { class: 'k' }, `${hhmm(w.startedAt)}–${hhmm(w.endedAt)}`) : null),
        h('div', {}, h('span', { class: 'k' }, '体重'), h('span', { class: 'num' }, w.bodyweight != null ? `${Number(w.bodyweight).toFixed(1)}kg` : '—'))),
      h('p', { class: 'hint', style: { padding: '0 4px' } }, '総挙上重量は、完了したセット(ウォームアップを含む)の「重さ×回数」の合計(片側は左右を足す。自重の種目は、懸垂の仲間だけ体重の92%を数え、ほかは持った重りだけ)。総セット数・総レップ数もウォームアップを含みます。'),
      w.memo ? h('div', { class: 'card' }, h('p', { class: 'label' }, 'メモ'), h('p', {}, w.memo)) : null,
      blocks.length ? blocks : h('p', { class: 'empty' }, '完了したセットはありません。'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: saveAsRoutine }, 'このトレーニングをルーティンとして保存'),
      h('button', { class: 'btn btn-danger btn-block', onclick: onDelete }, 'この練習を削除')),
  ), { showNav: false });
}
