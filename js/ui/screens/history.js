// 履歴:日付ごとの一覧と、練習の詳細
import { h, icon, mount, toast, faceIcon, formatDateJa, formatDateShort, FACE_COLORS, saveJsonFile } from '../dom.js';
import {
  listHistory, listSwimTimes, getWorkout, listSets, getExerciseMap, getWorkoutTrial, deleteWorkout, deletePoolSession, createRoutineFromWorkout,
  exportSelected, localDate, listDeletedTimeRecords, restoreTimeRecord, purgeDeletedTimeRecords,
} from '../../db/repo.js';
import { openOverlay } from '../components/overlay.js';
import { practiceTimeLines } from '../components/timeLine.js';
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

/** タイム記録の行の中身:1本ずつ「長50 Fly  15.20  壁・手動(SW)」(既定と違うところだけ) */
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

/** 削除したタイム記録を選んで戻す/完全に消す(ゴミ箱を空にする)。タイムも一緒に戻る */
function openRestore(initial) {
  let list = initial;
  const title = (x) => [`${x.date.slice(0, 4)}年${formatDateJa(x.date)}`, x.memo].filter(Boolean).join(' · ');
  openOverlay({
    title: '削除したタイム記録',
    render(api) {
      const purge = async (items) => {
        await purgeDeletedTimeRecords(items.map((x) => x.session.id));
        list = list.filter((x) => !items.includes(x));
        toast(items.length > 1 ? `${items.length}件を完全に消しました` : '完全に消しました');
        if (!list.length) { api.close(); renderHistory(); return; }
        api.setBody(build());
      };
      const build = () => h('div', { class: 'form' },
        h('p', { class: 'hint' }, '「この日のタイム記録をまとめて削除」などで消したタイム記録です。「戻す」で、入っていたタイムと一緒に履歴に戻ります。「完全に消す」と、ここに出なくなり、戻せなくなります。'),
        list.length > 1 ? h('button', {
          class: 'btn btn-danger btn-block purge-all', type: 'button',
          onclick: () => { if (confirm(`削除したタイム記録 ${list.length}件をすべて完全に消しますか?戻せなくなります。`)) purge([...list]); },
        }, `すべて完全に消す(${list.length}件)`) : null,
        ...list.map((x) => {
          const { session: s, times } = x;
          return h('div', { class: 'card restore-item' },
            h('div', { class: 'tr-head' },
              h('h2', {}, title(s)),
              h('span', { class: 'hint' }, `${times.length}本`)),
            h('p', { class: 'hint' }, times.map((t) => `${eventName(t.conditions)} ${formatSeconds(t.seconds)}`).join('、')),
            h('p', { class: 'hint' }, `削除した日 ${formatDateShort(localDate(new Date(s.updatedAt)))}`),
            h('div', { class: 'restore-actions' },
              h('button', {
                class: 'btn btn-danger purge-btn', type: 'button',
                onclick: () => { if (confirm(`${title(s)} のタイム記録(${times.length}本)を完全に消しますか?戻せなくなります。`)) purge([x]); },
              }, '完全に消す'),
              h('button', {
                class: 'btn btn-light restore-btn', type: 'button',
                onclick: async () => {
                  await restoreTimeRecord(s.id);
                  api.close();
                  toast(`${title(s)} のタイム記録(${times.length}本)を戻しました`);
                  renderHistory();
                },
              }, '戻す')));
        }));
      return build();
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
      const text = [`総距離 ${dist.toLocaleString('ja-JP')}m`, t.aoDistance || t.aoSeconds ? `AO ${t.aoDistance}m/${t.aoEstimated ? '≈' : ''}${Math.round(t.aoSeconds)}秒` : null,
        times.length ? `タイム ${times.length}本` : null].filter(Boolean).join(' · ');
      // 測ったタイムを1本ずつ簡略表記で(条件はすべて。0.54.0)。並びはブロックの順 → ブロックに入れないタイム
      const order = new Map((s.blocks || []).map((b, i) => [b.key, i]));
      const sorted = times.slice().sort((a, b) => (order.get(a.blockKey) ?? 1e9) - (order.get(b.blockKey) ?? 1e9) || a.order - b.order);
      return { text, practiceTimes: sorted };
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
    const hasTimes = rowsSel.some((r) => r.kind === 'pool' && r.item.kind === 'times');
    const hasOther = rowsSel.some((r) => !(r.kind === 'pool' && r.item.kind === 'times'));
    const note = [hasOther ? 'セット・試技・タイムも一緒に消え、ジムとスイム練習の記録は元に戻せません。' : null,
      hasTimes ? 'タイム記録は、履歴のいちばん下の「削除したタイム記録」から戻せます。' : null].filter(Boolean).join('\n');
    if (!confirm(`選んだ${keys.length}件の記録を削除しますか?\n${note}\n\n${names.join('\n')}`)) return;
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
        meta && meta.times ? timeLines(meta.times)
          : meta && meta.practiceTimes ? [h('span', { class: 'meta' }, meta.text), meta.practiceTimes.length ? practiceTimeLines(meta.practiceTimes, TIME_LINES_MAX) : null]
          : h('span', { class: 'meta' }, meta)),
    ];
    if (pick.on) {
      // 選ぶたびに画面を描き直さない(描き直すと一番上に戻り、どこまで選んだか分からなくなる)。この行と下のボタンだけ変える
      const box = h('span', { class: 'pick-box', 'aria-hidden': 'true' });
      // チェックは左に(ルーティンや種目の削除の一覧と同じ)。削除で選ぶときは赤(同じく削除の一覧に合わせる)
      const btn = h('button', { type: 'button', class: `hist-row pick${del ? ' del' : ''}`, role: 'checkbox' }, box, ...body);
      const paint = () => {
        const on = pick.ids.has(key);
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-checked', String(on));
        box.replaceChildren(...(on ? [icon('check', 16)] : []));
      };
      btn.onclick = () => { if (pick.ids.has(key)) pick.ids.delete(key); else pick.ids.add(key); paint(); paintBar(); };
      paint();
      return btn;
    }
    return h('a', { class: 'hist-row', href: gym ? `#/history/${r.item.id}` : r.item.kind === 'times' ? `#/pool/${r.item.id}/record` : `#/pool/${r.item.id}` },
      ...body, h('span', { style: { color: 'var(--faint)', display: 'inline-flex', flexShrink: '0' } }, icon('forward', 18)));
  };

  // 選んで削除・選んで書き出すの、下のボタン(選んだ数で文字が変わる)
  const delBtn = h('button', { class: 'btn btn-danger btn-block', type: 'button', onclick: doDelete });
  const expBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: doExport });
  function paintBar() {
    const n = pick.ids.size;
    delBtn.disabled = !n; delBtn.textContent = n ? `選んだ${n}件を削除` : '記録を選んでください';
    expBtn.disabled = !n; expBtn.textContent = n ? `${n}件を書き出す` : '記録を選んでください';
  }
  paintBar();

  mount(h('div', { class: pick.on ? 'picking' : '' },
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-title' }, h('h1', { class: 'topbar-h' }, pick.on ? (del ? '削除する記録を選ぶ' : '書き出す記録を選ぶ') : '履歴')),
      pick.on ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { pick.on = false; pick.ids.clear(); renderHistory(); } }, 'やめる')
        : allRows.length ? h('div', { style: { display: 'flex', gap: '4px' } },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => startPick('delete') }, '選んで削除'),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => startPick('export') }, '選んで書き出す')) : null),
    pick.on && del ? h('p', { class: 'hint', style: { padding: '0 var(--gutter) 8px' } },
      '削除する記録の左のチェックを入れ、下の「削除」を押します。') : null,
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
        `削除したタイム記録(${deletedTimes.length}件):戻す・完全に消す`)) : null,
    pick.on && del ? h('div', { class: 'pick-bar' }, delBtn) : null,
    pick.on && !del ? h('div', { class: 'pick-bar' },
      h('label', { class: 'pick-extra' },
        h('input', { type: 'checkbox', checked: pick.extras, onchange: (e) => { pick.extras = e.target.checked; } }),
        h('span', {}, '同じ日の体重・栄養と試技も入れる')),
      expBtn) : null,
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
