// トレーニング記録(記録中/過去の練習の編集)
import { h, icon, foldToggle, autoGrow, mount, toast, onUnmount, faceIcon, formatDateJa, formatDateShort, formatDateAuto, FACE_COLORS } from '../dom.js';
import { openReorder } from '../components/reorder.js';
import { openPicker } from '../components/picker.js';
import { actionSheet, openOverlay } from '../components/overlay.js';
import { createRestTimer } from '../components/restTimer.js';
import { startHoldTimer } from '../components/countdown.js';
import { openExerciseVideo } from '../components/exerciseVideo.js';
import { openExerciseForm } from '../components/exerciseForm.js';
import { openGuide } from './guide.js';
import { baarPanel } from '../components/baarPanel.js';

/** 秒数で行う記録の型(各セットに ▶ を出して秒数を数える) */
const HOLD_TYPES = ['time', 'weight_time'];
const HOLD_DEFAULT_SEC = 30;
/** 秒数の種目の入れ方:'timer'(▶ で数える)/ 'quick'(すぐ完了にする。練習のあとにまとめて入れるとき)。種目ごとにこの端末で覚える */
const HOLD_MODE_KEY = (exerciseId) => `vq.holdMode.${exerciseId}`;
function savedHoldMode(exerciseId) {
  try { return localStorage.getItem(HOLD_MODE_KEY(exerciseId)) === 'quick' ? 'quick' : 'timer'; } catch { return 'timer'; }
}
/** 秒数の種目で、休憩が終わったら次のセットの秒数タイマーを自動で始めるか。種目ごとにこの端末で覚える(既定はオフ) */
const HOLD_AUTO_KEY = (exerciseId) => `vq.holdAuto.${exerciseId}`;
function savedHoldAuto(exerciseId) {
  try { return localStorage.getItem(HOLD_AUTO_KEY(exerciseId)) === 'on'; } catch { return false; }
}
import { keepScreenOn, allowScreenOff } from '../components/wakeLock.js';
import { openValuePad, openRestPicker, cellButton, stepsFor, restText } from '../components/pads.js';
import {
  getWorkout, saveWorkout, listSets, saveSet, deleteSet, addSet, getExerciseMap, getGear,
  getBestSet, getRecentItemSessions, addWorkoutItems, addWorkoutItemsFromRoutine, removeWorkoutItem, finishWorkout, deleteWorkout,
  workoutRoutineChanges, applyWorkoutToRoutine, getWorkoutTrial, saveTrial,
  saveBodyweight, getActiveWorkout, listRoutines, startWorkout, normalizeLinks, LINK_TYPES,
  changeWorkoutItemExercise, getRoutineLastDates, localDate, setWorkoutDate, getRecentExerciseMemos, getLastBaarDoneAt,
  applyRoutineListEdit, listBaarExerciseIds, createRoutineFromWorkout,
} from '../../db/repo.js';
import {
  totalWeight, effectiveLoad, bodyweightRatio, formatElapsed, parseNumber, fmt, trialStats, round,
} from '../../domain/calc.js';
import { recordTypeLabel, SIDE_MODES, FACES, PAP_REST_SEC, DEFAULT_REST_SEC, BAAR, BAAR_PARTS, BAAR_MODES } from '../../domain/recordTypes.js';
import { FIELD_META, TYPE_FIELDS, formatSet, summarizeSets } from '../setFormat.js';
import { navigate, back } from '../../router.js';
import { choosePreset } from './home.js';

/* ======================= #/workout(開始画面) ======================= */

/** 前回の Baar からの時間(ルーティンの一覧に出す短い文) */
function baarSinceShort(at) {
  if (!at) return 'Baar はまだ記録なし';
  const mins = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
  if (mins >= 60 * 48) return `前回の Baar から${Math.floor(mins / 1440)}日`;
  return `前回の Baar から${Math.floor(mins / 60)}時間${mins >= 360 ? '' : '(6時間未満)'}`;
}

/** ジムタブの「ルーティンなしで開始」「日付を選んで記録」を出すか(既定は隠す。アプリを開いている間は覚えておく) */
let gymExtrasOpen = false;

export async function renderWorkoutStart() {
  const [active, routines, lastDates, baarIds, lastBaarAt] = await Promise.all([getActiveWorkout(), listRoutines(), getRoutineLastDates(), listBaarExerciseIds(), getLastBaarDoneAt()]);
  const baarSet = new Set(baarIds);
  // Baar を含むルーティンには、前回の Baar からの時間を出す(6時間あけると効果的。0.35.0 でホームから移した)
  const baarNote = (r) => (r.items.some((i) => baarSet.has(i.exerciseId)) ? ` · ${baarSinceShort(lastBaarAt)}` : '');
  const start = async (routineId, date = null) => {
    if (active && !date) {
      if (confirm('記録中のトレーニングがあります。そちらを開きますか?')) navigate(`/workout/${active.id}`);
      return;
    }
    const w = await startWorkout({ routineId, date });
    navigate(`/workout/${w.id}`);
  };
  // 過去の日付で記録(スマホを忘れた日など):日付を選んでから、ルーティンを選ぶ
  const startPast = () => openOverlay({
    title: '日付を選んで記録',
    render(api) {
      const dIn = h('input', { id: 'past-date', class: 'input', type: 'date', max: localDate(), value: localDate() });
      const go = (routineId) => { const d = dIn.value || localDate(); api.close(); start(routineId, d); };
      return h('div', { class: 'form' },
        h('div', { class: 'field' }, h('label', { for: 'past-date' }, '練習した日'), dIn),
        h('p', { class: 'hint' }, '過去の日付の記録では、経過時間と休憩タイマーは出しません。'),
        routines.map((r) => h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => go(r.id) }, `「${r.name}」で記録`)),
        h('button', { class: 'btn btn-dashed btn-block', type: 'button', onclick: () => go(null) }, 'ルーティンなしで記録'));
    },
  });
  // ルーティンの並べ替えと削除
  const reorderList = () => openReorder({
    title: 'ルーティンの並べ替え・削除',
    rows: routines.map((r) => ({ key: r.id, label: r.name, sub: `${r.items.length}種目` })),
    deletable: true, deleteWhat: 'ルーティン',
    onDone: async (ids, removed) => {
      await applyRoutineListEdit(ids, removed);
      toast(removed.length ? `${removed.length}件を削除し、並び順を保存しました` : '並び順を保存しました');
      renderWorkoutStart();
    },
  });
  const discard = async () => {
    if (!confirm('記録中のトレーニングを破棄しますか?入力したセットも消えます。')) return;
    await deleteWorkout(active.id); toast('破棄しました'); renderWorkoutStart();
  };
  mount(h('div', {},
    h('header', { class: 'topbar' }, h('div', { class: 'topbar-title' }, h('div', { class: 'topbar-title-row' }, h('h1', { class: 'topbar-h' }, 'ジム'),
      foldToggle({ open: gymExtrasOpen, label: '「ルーティンなしで開始」と「日付を選んで記録」', onToggle: () => { gymExtrasOpen = !gymExtrasOpen; renderWorkoutStart(); } }))),
      h('button', { type: 'button', class: 'link-btn series-help', 'aria-label': 'ジムの記録とルーティンの使い方', onclick: () => openGuide('gym-use') }, '使い方'),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '種目の管理', onclick: () => openPicker({ mode: 'manage', context: '登録・編集・非表示' }) }, icon('listEdit'))),
    active ? h('section', { class: 'active-card', 'aria-label': '記録中のトレーニング' },
      h('div', {},
        h('p', { class: 'label', style: { color: 'var(--accent)', fontWeight: 700 } }, '記録中'),
        h('p', { style: { fontSize: '15px', fontWeight: 700 } }, active.title || 'トレーニング'),
        h('p', { class: 'label' }, `${formatDateJa(active.date)} · ${active.items.length}種目`)),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onclick: () => navigate(`/workout/${active.id}`) }, '再開'),
        h('button', { class: 'btn btn-ghost', onclick: discard }, '破棄'))) : null,
    // ルーティンを使わない始め方(普段は使わないので、見出しの右のボタンで出す)
    gymExtrasOpen ? h('div', { class: 'stack', style: { paddingTop: '8px' } },
      h('button', { class: 'btn btn-dashed btn-block', onclick: () => start(null) }, 'ルーティンなしで開始'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: startPast }, '日付を選んで記録(過去の分)')) : null,
    h('div', { class: 'section-head' }, h('h2', {}, 'ルーティン'),
      h('div', { style: { display: 'flex', gap: '16px' } },
        routines.length ? h('button', { class: 'link-btn sort-btn', type: 'button', 'aria-label': 'ルーティンの並べ替え・削除', onclick: reorderList }, icon('grip', 20)) : null,
        h('button', { class: 'link-btn', type: 'button', onclick: choosePreset }, 'プリセット'),
        h('a', { href: '#/routine/new' }, '+ 新規作成'))),
    h('div', { class: 'stack' },
      routines.length ? routines.map((r) => h('div', { class: 'routine-row' },
        h('a', { class: 'info', href: `#/routine/${r.id}`, 'aria-label': `${r.name}を編集` },
          h('span', { class: 'name' }, r.name),
          h('span', { class: 'meta' }, `${r.items.length}種目 · ${lastDates.get(r.id) ? `前回 ${formatDateShort(lastDates.get(r.id))}` : '未実施'}${baarNote(r)} · 押して編集`)),
        h('button', { class: 'play-btn', 'aria-label': `${r.name}を開始`, onclick: () => start(r.id) }, icon('play'))))
        : h('p', { class: 'empty', style: { padding: '8px 4px' } }, 'ルーティンはまだありません。「+ 新規作成」か「プリセット」から作れます。')),
  ), { showNav: true, navKey: 'workout' });
}

/* ======================= #/workout/:id ======================= */

export async function renderWorkout({ params }) {
  let w = await getWorkout(params.id);
  if (!w) { toast('練習が見つかりません'); navigate('/home', { replace: true }); return; }
  const live = w.status === 'active';
  // スイム前・スイム後の記録:終了・戻るでスイム練習の画面へ
  const poolHome = w.swimPart && w.poolSessionId ? `/pool/${w.poolSessionId}` : null;
  const partLabel = w.swimPart === 'pre' ? 'スイム前' : w.swimPart === 'post' ? 'スイム後' : '';
  // 過去の日付で記録しているときは、経過時間・休憩タイマー・消灯防止を使わない
  const timed = live && !w.backfill;
  let exMap = await getExerciseMap();
  let sets = await listSets(w.id);
  const gearCache = new Map();
  const info = new Map();        // exerciseId → { best, memos }
  const itemInfo = new Map();    // itemKey → { last, recent }(前回までの記録。ルーティンの同じ種目を優先。0.32.0)
  const trials = new Map();      // itemKey → trial
  const activeSet = new Map();   // itemKey → setId
  const cardEls = new Map();     // itemKey → element
  const derivedFns = new Map();  // itemKey → () => void(表示の更新)
  const autoFilled = new Set();  // 片側で反対側から自動で入れた値(手で直すまで追いかける)

  async function loadInfo() {
    for (const it of w.items) {
      const ex = exMap.get(it.exerciseId);
      if (!ex) continue;
      if (!info.has(ex.id)) {
        info.set(ex.id, {
          best: await getBestSet(ex.id, ex.recordType, { excludeWorkoutId: w.id }),
          memos: await getRecentExerciseMemos(ex.id, { excludeWorkoutId: w.id }),
        });
      }
      const ii = itemInfo.get(it.key);
      if (!ii || ii.exerciseId !== it.exerciseId) {
        const recent = await getRecentItemSessions(w, it, { limit: 3 });
        itemInfo.set(it.key, { exerciseId: it.exerciseId, recent, last: recent[0]?.sets || [] });
      }
      if (ex.gearId && !gearCache.has(ex.gearId)) gearCache.set(ex.gearId, await getGear(ex.gearId));
      if (ex.recordType === 'trials' && !trials.has(it.key)) trials.set(it.key, await getWorkoutTrial(w.id, it.key));
    }
  }
  await loadInfo();
  // 前回の Baar(この練習より前)を完了した時刻。6時間あけると効果的、の目安に使う
  const lastBaarAt = await getLastBaarDoneAt({ excludeWorkoutId: w.id });

  /* ---------- 保存(入力のたびに少し待ってまとめて保存) ---------- */
  const timers = new Map();
  function scheduleSave(set) {
    clearTimeout(timers.get(set.id));
    timers.set(set.id, setTimeout(() => { timers.delete(set.id); saveSet(set); }, 400));
  }
  async function flush() {
    const ids = [...timers.keys()];
    for (const id of ids) { clearTimeout(timers.get(id)); timers.delete(id); const s = sets.find((x) => x.id === id); if (s) await saveSet(s); }
    // 書きかけのメモも保存する(終了のあとに古い練習で上書きしないよう、終了の前に済ませる)
    if (memoT) { clearTimeout(memoT); memoT = null; await saveW(); }
  }
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);

  async function saveW() { w = await saveWorkout(w); }

  /* ---------- 体重 ---------- */
  const bodyweight = () => (w.bodyweight != null ? Number(w.bodyweight) : null);

  /* ---------- 休憩タイマー ---------- */
  const timer = timed ? createRestTimer({
    initial: w.timer,
    onChange: (state) => { w.timer = state; saveW(); },
    // 休憩が終わったら、予約してあった秒数の種目のセットを自動で始める
    onFinish: (state) => {
      const it = w.items.find((x) => x.key === state.auto?.itemKey);
      const s = it && sets.find((x) => x.id === state.auto.setId);
      if (!it || !s || s.done || !canAutoHold(it)) return;
      startHold(it, s, setLabel(it, s));
    },
  }) : null;

  let elapsedTick = null;

  /* ---------- 共通 ---------- */
  const itemSets = (key) => sets.filter((x) => x.itemKey === key);
  const restOf = (it) => (it.pap ? PAP_REST_SEC : (it.restSec ?? DEFAULT_REST_SEC));

  function pickActive(it) {
    const mine = itemSets(it.key);
    const cur = mine.find((x) => x.id === activeSet.get(it.key));
    if (cur) return cur;
    const next = mine.find((x) => !x.done) || mine[mine.length - 1] || null;
    if (next) activeSet.set(it.key, next.id);
    return next;
  }

  function redrawCard(it) {
    const old = cardEls.get(it.key);
    const neu = buildCard(it);
    if (old) old.replaceWith(neu);
  }

  /* ---------- セットの完了 ---------- */
  /** スーパーセットでつながった種目のまとまり(it を含む)。つながっていなければ [it] */
  function supersetChain(it) {
    let i = w.items.indexOf(it);
    while (i > 0 && w.items[i - 1].link?.type === 'superset' && w.items[i - 1].link.toKey === w.items[i].key) i--;
    const chain = [w.items[i]];
    while (chain[chain.length - 1].link?.type === 'superset' && w.items[i + chain.length]?.key === chain[chain.length - 1].link.toKey) {
      chain.push(w.items[i + chain.length]);
    }
    return chain;
  }
  const nameOf = (item) => (item ? exMap.get(item.exerciseId)?.name : null);
  /** 時間で行う項目(0.39.0。回数の種目をサーキットなどで秒数で行う。記録は完了だけ) */
  const isTimed = (item) => Number(item?.workSec) > 0 && exMap.get(item.exerciseId)?.recordType !== 'trials';
  /** 秒数のタイマーで行える項目(時間の種目か、時間で行う項目) */
  const holdable = (item) => HOLD_TYPES.includes(exMap.get(item?.exerciseId)?.recordType) || isTimed(item);
  /** 次に行うセットを、休憩のあとに自動で始める予約(できるときだけ) */
  const autoFor = (item) => {
    if (!item || !canAutoHold(item)) return null;
    const nx = itemSets(item.key).find((x) => !x.done);
    return nx ? { itemKey: item.key, setId: nx.id } : null;
  };
  const hasUndone = (item) => itemSets(item.key).some((x) => !x.done);
  function focusNext(item) {
    const s = itemSets(item.key).find((x) => !x.done);
    if (s) activeSet.set(item.key, s.id);
    redrawCard(item);
    setTimeout(() => cardEls.get(item.key)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
  }

  // 休憩が「なし」(0秒)のときはタイマーを動かさず、次の種目だけ知らせる
  const startRest = (sec, opts) => {
    if (sec > 0) timer.start(sec, opts);
    else if (opts.next) timer.cue(`次:${opts.next}`);
  };
  async function toggleDone(it, set, { noRest = false } = {}) {
    set.done = !set.done;
    if (set.done && isTimed(it) && set.workSec == null) set.workSec = Number(it.workSec);
    await saveSet(set);
    if (!set.done || !timer) { redrawCard(it); return; }
    // すぐ完了にする(あとから入れる)ときは休憩タイマーを動かさず、次のセットへ
    if (noRest) {
      const nx = itemSets(it.key).find((x) => !x.done);
      if (nx) activeSet.set(it.key, nx.id);
      redrawCard(it);
      return;
    }

    // ルーティンの最後のセットが終わったら(本番のセットが1つも残っていなければ)休憩のタイマーは出さない
    if (!w.items.some((x) => itemSets(x.key).some((s) => !s.done && !s.warmup))) {
      redrawCard(it);
      timer.cue('すべてのセットが終わりました');
      return;
    }

    const mine = itemSets(it.key);
    const nextSet = mine.find((x) => !x.done);
    if (nextSet) activeSet.set(it.key, nextSet.id);
    const rest = it.pap && !set.warmup ? PAP_REST_SEC : (set.restSec ?? restOf(it));

    // PAP 交互:重い種目と速い種目を1セットずつ交互に(重い → 3分 → 速い → 速い種目の休憩 → 重い …)
    const idx = w.items.indexOf(it);
    const prevIt = w.items[idx - 1];
    const heavy = it.link?.type === 'contrast' && w.items[idx + 1]?.key === it.link.toKey ? it
      : (prevIt?.link?.type === 'contrast' && prevIt.link.toKey === it.key ? prevIt : null);
    if (heavy && !set.warmup) {
      const fast = w.items[w.items.indexOf(heavy) + 1];
      const after = w.items[w.items.indexOf(fast) + 1];
      const workLeft = (x) => itemSets(x.key).some((s) => !s.done && !s.warmup);
      // 次に行う種目:相手に本番のセットが残っていれば相手、なければ自分、どちらも終わりなら次の種目
      const other = it === heavy ? fast : heavy;
      const target = workLeft(other) ? other : workLeft(it) ? it : after;
      startRest(it === heavy ? PAP_REST_SEC : rest, { label: it === heavy ? '休憩 · PAP' : '休憩', pap: it === heavy, next: nameOf(target) });
      redrawCard(it);
      if (target && target !== it) focusNext(target);
      return;
    }

    // スーパーセット:途中の種目は休まず次へ、最後の種目のあとに休憩して最初の種目へ戻る
    const chain = supersetChain(it);
    if (chain.length > 1 && !set.warmup) {
      const pos = chain.indexOf(it);
      const after = w.items[w.items.indexOf(chain[chain.length - 1]) + 1];
      if (pos < chain.length - 1) {
        const nxt = chain.slice(pos + 1).find(hasUndone) || chain[pos + 1];
        // 時間で行うサーキット:種目の間にもセットの休憩をとり、終わったら次の種目のタイマーを自動で始める
        if (isTimed(it) && rest > 0) startRest(rest, { label: '休憩 · サーキット', next: nameOf(nxt), auto: autoFor(nxt), from: it.key });
        else timer.cue(`スーパーセット → 次:${nameOf(nxt)}`);
        redrawCard(it);
        focusNext(nxt);
        return;
      }
      const again = chain.find(hasUndone);
      startRest(rest, { label: isTimed(it) ? '休憩 · サーキット' : '休憩 · スーパーセット', next: nameOf(again || after), auto: isTimed(it) ? autoFor(again) : null, from: it.key });
      redrawCard(it);
      if (again) focusNext(again); else if (after) focusNext(after);
      return;
    }

    const allDone = mine.filter((x) => !x.warmup).every((x) => x.done);
    const nextItem = w.items[w.items.indexOf(it) + 1];
    // 秒数の種目で「自動で始める」なら、休憩のあとに同じ種目の次のセットを始める
    const auto = nextSet && canAutoHold(it) ? { itemKey: it.key, setId: nextSet.id }
      : (allDone && isTimed(it) && isTimed(nextItem) ? autoFor(nextItem) : null);
    if (it.pap && !set.warmup) {
      timer.start(PAP_REST_SEC, { label: '休憩 · PAP', pap: true, next: allDone ? nameOf(nextItem) : null, auto, from: it.key });
    } else {
      startRest(rest, { label: '休憩', next: allDone ? nameOf(nextItem) : null, auto, from: it.key });
    }
    if (allDone && nextItem) { redrawCard(it); focusNext(nextItem); return; }
    redrawCard(it);
  }

  /* ---------- 種目のメニュー ---------- */
  function itemMenu(it, i) {
    const ex = exMap.get(it.exerciseId);
    actionSheet({
      title: ex?.name,
      actions: [
        { label: '種目を変更する(マシンが空いていないときなど)', onSelect: () => changeExercise(it) },
        w.items.length > 1 && { label: '種目を並べ替える', onSelect: reorderItems },
        i < w.items.length - 1 && { label: it.link ? `つなぎを変える(今 ${LINK_TYPES[it.link.type]})` : '次の種目とつなぐ', onSelect: () => linkMenu(it, w.items[i + 1]) },
        { label: it.pap ? 'PAP を外す' : 'PAP にする(休憩3分)', onSelect: async () => { it.pap = !it.pap; await saveW(); redrawCard(it); } },
        !it.pap && { label: `休憩を変える(今 ${restText(restOf(it))})`, onSelect: () => restMenu(it) },
        { label: 'この種目を外す', danger: true, onSelect: async () => {
          if (!confirm(`「${ex?.name}」を外しますか?入力したセットも消えます。`)) return;
          if (i > 0 && w.items[i - 1].link) { w.items[i - 1].link = null; await saveW(); }
          w = await removeWorkoutItem(w, it.key);
          sets = await listSets(w.id);
          draw(true);
        } },
      ],
    });
  }
  function restMenu(it) {
    openRestPicker({ allowZero: true,
      title: `${nameOf(it)} の休憩(まだ完了していないセット)`, value: restOf(it),
      onDone: async (s) => {
        it.restSec = s;
        it.restEdited = true; // ルーティンに反映する休憩は、ここで変えたものだけ(タイマーの +15 などは含めない)
        await saveW();
        for (const x of itemSets(it.key).filter((x) => !x.done)) { x.restSec = s; await saveSet(x); }
        redrawCard(it);
      },
    });
  }
  function changeExercise(it) {
    const doneCount = itemSets(it.key).filter((x) => x.done).length;
    openPicker({
      single: true,
      title: '変更する種目を選ぶ',
      context: `${nameOf(it)} から変更`,
      onDone: async ([id]) => {
        if (!id || id === it.exerciseId) return;
        w = await changeWorkoutItemExercise(w, it.key, id);
        exMap = await getExerciseMap();
        sets = await listSets(w.id);
        await loadInfo();
        const newName = exMap.get(id)?.name;
        toast(doneCount ? `完了した${doneCount}セットは${nameOf(it)}のまま残し、残りを${newName}にしました` : `${newName}に変更しました`);
        draw(true);
      },
    });
  }

  function reorderItems() {
    openReorder({
      title: '種目の並べ替え・削除',
      rows: w.items.map((it) => ({ key: it.key, label: nameOf(it) ?? '(削除された種目)', sub: `${itemSets(it.key).filter((x) => x.done).length}/${itemSets(it.key).length} セット完了` })),
      deletable: true, deleteWhat: '種目', deleteNote: 'その種目のセット(完了したものも)と試技の記録も消えます。',
      onDone: async (keys, removed) => {
        for (const k of removed) w = await removeWorkoutItem(w, k);
        const byKey = new Map(w.items.map((it) => [it.key, it]));
        w.items = normalizeLinks(keys.map((k) => byKey.get(k)).filter(Boolean));
        await saveW();
        if (removed.length) { sets = await listSets(w.id); await loadInfo(); toast(`${removed.length}種目を削除しました`); }
        draw(true);
      },
    });
  }
  function linkMenu(it, next) {
    actionSheet({
      title: `${nameOf(it)} と ${nameOf(next)} のつなぎ方`,
      actions: [
        { label: 'スーパーセット(交互に行い、2つ目のあとに休憩)', onSelect: async () => { it.link = { type: 'superset', toKey: next.key }; await saveW(); draw(true); } },
        { label: 'PAP ペア(重い種目を3分休憩で行い、そのあと次の種目)', onSelect: async () => { it.link = { type: 'pap', toKey: next.key }; it.pap = true; await saveW(); draw(true); } },
        { label: 'PAP 交互(重い1セット → 3分 → 速い1セット → 休憩 → … を交互に。同じ場所でできる組み合わせ向け)', onSelect: async () => { it.link = { type: 'contrast', toKey: next.key }; it.pap = true; await saveW(); draw(true); } },
        it.link && { label: 'つなぎを外す', danger: true, onSelect: async () => { it.link = null; await saveW(); draw(true); } },
      ],
    });
  }


  function setMenu(it, set, label) {
    actionSheet({
      title: `セット ${label}`,
      actions: [
        holdable(it) && timed && !set.done
          ? { label: 'タイマーなしで完了にする', onSelect: () => toggleDone(it, set, { noRest: true }) } : null,
        { label: set.warmup ? '本番のセットにする' : 'ウォームアップにする', onSelect: async () => { set.warmup = !set.warmup; await saveSet(set); redrawCard(it); } },
        { label: 'このセットを削除', danger: true, onSelect: async () => { await deleteSet(set.id); sets = sets.filter((x) => x.id !== set.id); redrawCard(it); } },
      ].filter(Boolean),
    });
  }

  /* ---------- 片側の方式 ---------- */
  async function setSideMode(it, mode) {
    it.sideMode = mode;
    for (const s of itemSets(it.key)) {
      if (mode === 'split' && s.sideMode !== 'split') {
        const base = Object.fromEntries(TYPE_FIELDS[exMap.get(it.exerciseId).recordType].map((f) => [f, s[f] ?? null]));
        s.left = s.left || { ...base };
        s.right = s.right || { ...base };
      }
      s.sideMode = mode;
      await saveSet(s);
    }
    await saveW();
    redrawCard(it);
  }

  /* ---------- 入力欄 ---------- */
  function valueInput(it, set, field, side = null) {
    const meta = FIELD_META[field];
    const target = side ? (set[side] = set[side] || {}) : set;
    const label = `${side === 'left' ? '左 ' : side === 'right' ? '右 ' : ''}${meta.label}`;
    const activate = () => { if (activeSet.get(it.key) !== set.id) { activeSet.set(it.key, set.id); markActive(it); } };
    if (meta.mode === 'text') {
      return h('input', {
        class: 'cell-input text', value: target[field] ?? '', placeholder: '—', 'aria-label': label,
        onfocus: activate,
        oninput: (e) => { target[field] = e.target.value; scheduleSave(set); },
      });
    }
    const ex = exMap.get(it.exerciseId);
    return cellButton({
      value: target[field], label,
      onOpen: (btn) => {
        activate();
        // 空の欄は、このセットの前のセット(なければ前回の記録)の値から始める
        const mine = itemSets(it.key);
        const before = mine.slice(0, mine.indexOf(set)).reverse().find((x) => (side ? x[side]?.[field] : x[field]) != null);
        const lastRec = (itemInfo.get(it.key)?.last || []).find((x) => x[field] != null);
        const start = before ? (side ? before[side][field] : before[field]) : lastRec?.[field] ?? null;
        openValuePad({
          title: `${ex?.name ?? ''} · セット ${setLabel(it, set)} · ${label}`,
          value: target[field], start, steps: stepsFor(field, ex?.increment, ex?.equipment), anchor: btn,
          onChange: (v) => {
            target[field] = v; btn.setValue(v);
            // 片側:反対側が空なら同じ値を入れておく(違う重さにするときは、あとで直せばよい)
            if (side) {
              const other = side === 'left' ? 'right' : 'left';
              set[other] = set[other] || {};
              const otherKey = `${set.id}:${other}:${field}`;
              if (set[other][field] == null || autoFilled.has(otherKey)) {
                set[other][field] = v;
                autoFilled.add(otherKey);
                const ob = btn.closest('.set-row')?.querySelector(`.cell-btn[aria-label="${other === 'left' ? '左 ' : '右 '}${meta.label}"]`);
                ob?.setValue(v);
              }
              autoFilled.delete(`${set.id}:${side}:${field}`);
            }
            scheduleSave(set); derivedFns.get(it.key)?.();
          },
        });
      },
    });
  }

  function markActive(it) {
    const card = cardEls.get(it.key);
    if (!card) return;
    const id = activeSet.get(it.key);
    card.querySelectorAll('.set-row').forEach((r) => r.classList.toggle('active', r.dataset.id === id));
    const panel = card.querySelector('.face-panel');
    if (panel) panel.replaceWith(facePanel(it));
    derivedFns.get(it.key)?.();
  }

  function facePanel(it) {
    const set = pickActive(it);
    if (!set) return h('div', { class: 'face-panel' });
    const label = setLabel(it, set);
    return h('div', { class: 'face-panel' },
      h('span', { class: 'label' }, `セット ${label} の感触`, set.face ? h('span', { class: 'face-name', style: { '--fc': FACE_COLORS[set.face - 1] } }, `:${FACES[set.face - 1]}`) : ''),
      h('div', { class: 'faces', role: 'radiogroup', 'aria-label': '感触' },
        FACES.map((name, i) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(set.face === i + 1), 'aria-label': name, style: { '--fc': FACE_COLORS[i] },
          onclick: async () => {
            set.face = set.face === i + 1 ? null : i + 1;
            await saveSet(set);
            redrawCard(it);
          },
        }, faceIcon(i + 1, 28)))));
  }

  function setLabel(it, set) {
    if (set.warmup) return 'W';
    const work = itemSets(it.key).filter((x) => !x.warmup);
    return String(work.indexOf(set) + 1);
  }

  /* ---------- 種目カード ---------- */
  function buildCard(it) {
    const i = w.items.indexOf(it);
    const ex = exMap.get(it.exerciseId);
    const el = ex?.recordType === 'trials' ? trialCard(it, i, ex) : setCard(it, i, ex);
    cardEls.set(it.key, el);
    return el;
  }

  function cardHead(it, i, ex, extraMeta = '') {
    const meta = ex ? [ex.bodyPart, ex.equipment, recordTypeLabel(ex.recordType)].join(' · ') : '';
    return h('div', { class: 'ex-head' },
      h('div', { class: 'info' },
        h('h3', {}, ex?.name ?? '(削除された種目)'),
        h('span', { class: 'meta' }, meta, extraMeta ? ` · ${extraMeta}` : ''),
        h('span', { class: 'tags' },
          it.pap ? h('span', { class: 'tag-mini accent' }, 'PAP 3分') : h('span', { class: 'tag-mini' }, `休憩 ${restText(restOf(it))}`)),
        linkBanner(it, i)),
      h('div', { class: 'ex-head-actions' },
        ex ? h('button', {
          class: `icon-btn${ex.videoUrl ? ' has-video' : ''}`, type: 'button', 'aria-label': `${ex.name}の動き方の動画`,
          onclick: () => openExerciseVideo(ex, { onEdit: () => openExerciseForm({ exercise: ex, onSaved: async () => { exMap = await getExerciseMap(); redrawCard(it); } }) }),
        }, icon('video')) : null,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${ex?.name ?? ''}のメニュー`, onclick: () => itemMenu(it, i) }, icon('more'))));
  }

  function linkBanner(it, i) {
    const prev = w.items[i - 1];
    const parts = [];
    if (prev?.link && prev.link.toKey === it.key) parts.push(h('span', { class: `link-banner ${prev.link.type}` }, icon('link', 12), `${LINK_TYPES[prev.link.type]} ← ${nameOf(prev)}`));
    if (it.link) parts.push(h('span', { class: `link-banner ${it.link.type}` }, icon('link', 12), `${LINK_TYPES[it.link.type]} → ${nameOf(w.items[i + 1])}`));
    return parts.length ? h('span', { class: 'tags', style: { flexWrap: 'wrap' } }, parts) : null;
  }

  function setCard(it, i, ex) {
    if (!ex) return h('article', { class: 'ex-card' }, cardHead(it, i, ex));
    const rt = ex.recordType;
    const timedItem = isTimed(it);
    // 時間で行う項目は、回数や重さの欄を出さず「時間」の1列だけ
    const fields = timedItem ? ['workSec'] : (TYPE_FIELDS[rt] || ['reps']);
    const mode = timedItem ? 'both' : (it.sideMode || 'both');
    const mine = itemSets(it.key);
    const active = pickActive(it);
    const gear = ex.gearId ? gearCache.get(ex.gearId) : null;
    const inf = { ...(info.get(ex.id) || {}), recent: itemInfo.get(it.key)?.recent || [] };

    // 重さの内訳(バーのある種目)/実負荷(自重系)
    const derived = h('div', {});
    const updateDerived = () => {
      const s = pickActive(it);
      derived.replaceChildren();
      if (!s || timedItem) return;
      const src = mode === 'split' ? (s.left || {}) : s;
      if (rt === 'weight_reps' && gear) {
        const bar = gear.barWeight;
        const plate = src.weight != null ? round((Number(src.weight) - bar) / 2, 2) : null;
        derived.append(breakdownBox(it, s, src, bar, plate, mode === 'split'));
      } else if (rt === 'bw_plus' || rt === 'bw_minus') {
        derived.append(loadBox(rt, src));
      }
    };
    derivedFns.set(it.key, updateDerived);
    updateDerived();

    const bestText = inf.best ? formatSet(rt, inf.best.set) : '';

    const header = h('div', { class: `set-row head cols-${mode === 'split' ? 1 : fields.length}` },
      h('span', {}, 'セット'),
      mode === 'split'
        ? h('span', {}, `左右 ${fields.map((f) => FIELD_META[f].short || FIELD_META[f].label).join(' × ')}`)
        : fields.map((f) => h('span', {}, f === 'workSec' ? '時間' : FIELD_META[f].label)),
      h('span', { class: 'c' }, '感触'), h('span', { class: 'c' }, '完了'));

    const rows = mine.map((s) => {
      const label = setLabel(it, s);
      const cells = mode === 'split'
        ? h('div', { class: 'split-cells' },
          ['left', 'right'].map((side) => h('div', { class: 'split-line' },
            h('span', { class: 'side' }, side === 'left' ? '左' : '右'),
            fields.map((f) => valueInput(it, s, f, side)))))
        : timedItem ? h('span', { class: 'timed-cell num' }, `${fmt(s.workSec ?? it.workSec)}秒`)
          : fields.map((f) => valueInput(it, s, f));
      return h('div', {
        class: `set-row cols-${mode === 'split' ? 1 : fields.length}${s.id === active?.id ? ' active' : ''}${s.warmup ? ' warm' : ''}${s.done ? ' done' : ''}`,
        'data-id': s.id,
      },
      h('button', { class: 'set-label', type: 'button', 'aria-label': `セット ${label} のメニュー`, onclick: () => setMenu(it, s, label) }, label),
      cells,
      h('button', {
        class: `face-btn${s.face ? ' on' : ''}`, type: 'button', 'aria-label': `感触:${s.face ? FACES[s.face - 1] : '未入力'}`,
        style: s.face ? { '--fc': FACE_COLORS[s.face - 1] } : null,
        onclick: () => { activeSet.set(it.key, s.id); markActive(it); cardEls.get(it.key)?.querySelector('.face-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
      }, faceIcon(s.face, 26)),
      // 秒数で行う種目(プランク・Baar プロトコルなど)は、まだのセットに「スタート」(押すと秒数のタイマー。終わると完了にして休憩へ)
      holdable(it) && timed && !s.done && holdMode(it) === 'timer'
        ? h('button', { class: 'done-btn hold-start', type: 'button', 'aria-label': `セット ${label} をスタート`, onclick: () => startHold(it, s, label) }, icon('play', 20, 2.6))
        : h('button', {
          class: 'done-btn', type: 'button', 'aria-pressed': String(!!s.done), 'aria-label': s.done ? '完了を取り消す' : '完了',
          onclick: () => toggleDone(it, s, { noRest: holdable(it) && holdMode(it) === 'quick' }),
        }, icon('check', 20, 3)));
    });

    return h('article', { class: `ex-card${it.pap ? ' pap' : ''}`, 'data-key': it.key },
      cardHead(it, i, ex),
      ex.recordType !== 'trials' && !timedItem ? h('div', { class: 'segmented side-modes', role: 'radiogroup', 'aria-label': '左右の記録方法' },
        Object.entries(SIDE_MODES).map(([k, label]) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(mode === k), onclick: () => setSideMode(it, k),
        }, label))) : null,
      ex.baar ? baarBox(it) : null,
      holdable(it) && timed ? holdModeBox(it) : null,
      derived,
      // 前回までの記録(3回分、日付つき)と自己ベスト。前にどのくらいの強さでやったかの参考に
      (inf.recent || []).length ? h('div', { class: 'past-memos past-sets' },
        h('p', { class: 'label' }, '前回までの記録'),
        inf.recent.map((r) => {
          const warm = r.sets.filter((x) => x.warmup);
          const work = summarizeSets(rt, r.sets);
          return h('p', {}, h('span', { class: 'date' }, formatDateAuto(r.date)),
            work || '—', warm.length ? h('span', { class: 'warm' }, ` (W ${warm.length})`) : null);
        }),
        bestText ? h('p', { class: 'best' }, h('span', { class: 'date' }, '自己ベスト'), bestText) : null)
        : (bestText ? h('p', { class: 'prev-line' }, `自己ベスト ${bestText}`) : null),
      h('div', { class: 'set-table' }, header, rows),
      mine.length ? facePanel(it) : null,
      itemMemo(it, ex),
      h('div', { class: 'card-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
          const s = await addSet(w, it); sets = await listSets(w.id); activeSet.set(it.key, s.id); redrawCard(it);
        } }, '+ セットを追加'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: async () => {
          const s = await addSet(w, it, { warmup: true });
          // ウォームアップは本番のセットの前に置く
          const first = itemSets(it.key)[0];
          if (first) { s.order = first.order - 0.0001; await saveSet(s); }
          sets = await listSets(w.id); activeSet.set(it.key, s.id); redrawCard(it);
        } }, '+ ウォームアップ')));
  }

  /* ---------- 秒数で行う種目・Baar プロトコル ---------- */
  function baarBox(it) {
    const b = it.baar || (it.baar = { part: BAAR.part, purpose: BAAR.purpose, supplement: false });
    const painCell = (key, label) => h('div', { class: 'cb' }, h('span', { class: 'k' }, label), cellButton({
      value: b[key], placeholder: '—', label: `${label}の痛み(0〜10)`,
      onOpen: (btn) => openValuePad({
        title: `${label}の痛み(0=痛みなし、10=最大)`, value: b[key], start: 3, steps: [1], min: 0,
        onChange: async (v) => { b[key] = v == null ? null : Math.min(10, v); btn.setValue(b[key]); await saveW(); },
      }),
    }));
    return baarPanel({
      baar: b, idKey: it.key, lastAt: lastBaarAt,
      onPurpose: (k) => setBaarPurpose(it, k),
      onPart: async (v) => { b.part = v; await saveW(); },
      extra: [
        h('label', { class: 'baar-check' },
          h('input', { type: 'checkbox', checked: !!b.supplement, onchange: async (e) => { b.supplement = e.target.checked; await saveW(); } }),
          h('span', {}, '1時間前にコラーゲンとビタミンCを摂った')),
        b.purpose === 'pain' ? h('div', { class: 'calc-box' }, painCell('painBefore', '始める前'), painCell('painAfter', '終わったあと')) : null,
      ].filter(Boolean),
    });
  }

  /** 目的を切り替え、まだのセットの秒数・休憩・本数を合わせる(完了したセットはそのまま) */
  async function setBaarPurpose(it, purpose) {
    const m = BAAR_MODES[purpose];
    it.baar = { ...(it.baar || {}), purpose };
    const mine = itemSets(it.key).filter((x) => !x.warmup);
    const doneN = mine.filter((x) => x.done).length;
    let undone = mine.filter((x) => !x.done);
    const want = Math.max(0, m.sets - doneN);
    for (const x of undone.slice(want)) { await deleteSet(x.id); sets = sets.filter((y) => y.id !== x.id); }
    undone = undone.slice(0, want);
    while (undone.length < want) { const ns = await addSet(w, it); undone.push(ns); }
    sets = await listSets(w.id);
    for (const x of itemSets(it.key).filter((y) => !y.warmup && !y.done)) {
      if ((it.sideMode || 'both') === 'split') { x.left = { ...(x.left || {}), seconds: m.seconds }; x.right = { ...(x.right || {}), seconds: m.seconds }; } else x.seconds = m.seconds;
      x.restSec = m.restSec;
      await saveSet(x);
    }
    it.restSec = m.restSec;
    await saveW();
    sets = await listSets(w.id);
    redrawCard(it);
  }


  /** 秒数の種目の入れ方(タイマーで数える/すぐ完了にする)。時間で行う項目は、既定でタイマー・自動で始める */
  function holdMode(it) { return it.holdMode || (isTimed(it) ? 'timer' : savedHoldMode(it.exerciseId)); }
  function holdAuto(it) { return it.holdAuto ?? (isTimed(it) ? true : savedHoldAuto(it.exerciseId)); }
  function canAutoHold(it) {
    return holdable(it) && holdMode(it) === 'timer' && holdAuto(it);
  }
  function holdModeBox(it) {
    const mode = holdMode(it);
    return h('div', { class: 'hold-mode' },
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': '秒数の入れ方' },
        [['timer', 'タイマーで数える'], ['quick', 'すぐ完了にする']].map(([k, l]) => h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(mode === k),
          onclick: async () => {
            it.holdMode = k;
            try { localStorage.setItem(HOLD_MODE_KEY(it.exerciseId), k); } catch { /* 何もしない */ }
            await saveW(); redrawCard(it);
          },
        }, l))),
      h('p', { class: 'hint' }, mode === 'timer'
        ? '各セットの ▶ を押すと秒数を数えます。最後の5秒で画面が緑になり、STOP で完了して休憩に入ります。'
        : '練習のあとにまとめて入れるとき用です。✓ ですぐ完了になり、休憩タイマーは動きません。'),
      mode === 'timer' ? h('label', { class: 'switch-row hold-auto' }, h('span', {}, '休憩が終わったら、次のセットを自動で始める'),
        h('span', { class: 'switch' }, h('input', {
          type: 'checkbox', checked: holdAuto(it),
          onchange: async (e) => {
            it.holdAuto = e.target.checked;
            try { localStorage.setItem(HOLD_AUTO_KEY(it.exerciseId), it.holdAuto ? 'on' : 'off'); } catch { /* 何もしない */ }
            // この種目のセットのあとの休憩中に切り替えたら、今の休憩にも反映する
            if (timer && w.timer?.from === it.key && w.timer.endsAt > Date.now()) {
              const nx = itemSets(it.key).find((x) => !x.done);
              timer.setAuto(it.holdAuto && nx ? { itemKey: it.key, setId: nx.id } : null);
            } else {
              await saveW();
            }
          },
        }), h('span', {}))) : null);
  }

  /** 秒数のタイマーを始める(片側のときは左の秒数。秒数が空なら 30秒) */
  function startHold(it, s, label) {
    const ex = exMap.get(it.exerciseId);
    const src = !isTimed(it) && (it.sideMode || 'both') === 'split' ? (s.left || {}) : s;
    const sec = isTimed(it) ? Number(s.workSec ?? it.workSec) : (Number(src.seconds) > 0 ? Number(src.seconds) : HOLD_DEFAULT_SEC);
    if (!isTimed(it) && src.seconds == null) { src.seconds = sec; scheduleSave(s); }
    activeSet.set(it.key, s.id);
    startHoldTimer({
      seconds: sec,
      title: `${ex?.name ?? ''} · セット ${label}`,
      sub: [it.baar?.part, src.weight != null ? `${fmt(src.weight)}kg` : null, `${sec}秒`].filter(Boolean).join(' · '),
      onDone: () => { if (!s.done) toggleDone(it, s); },
    });
  }

  function breakdownBox(it, set, src, bar, plate, split) {
    const ex = exMap.get(it.exerciseId);
    const inc = ex.increment || 2.5;
    let plateVal = plate;
    const plateInput = cellButton({
      value: plate, placeholder: '0', label: 'プレート片側 kg',
      onOpen: (btn) => openValuePad({
        title: `${ex.name} · プレート片側(×2 で合計)`, unit: 'kg', value: plateVal, start: 0,
        steps: stepsFor('platePerSide', inc / 2),
        onChange: (v) => { btn.setValue(v); applyPlate(v); },
      }),
    });
    const totalEl = h('span', { class: 'num big' }, src.weight != null ? `${fmt(src.weight)}kg` : '—');
    function applyPlate(p) {
      plateVal = p;
      const total = p == null ? null : totalWeight({ bar, platePerSide: p });
      src.weight = total;
      src.breakdown = p == null ? null : { bar, platePerSide: p };
      scheduleSave(set);
      totalEl.textContent = total != null ? `${fmt(total)}kg` : '—';
      const row = cardEls.get(it.key)?.querySelector(`.set-row[data-id="${set.id}"]`);
      const cell = row?.querySelector('.cell-btn');
      cell?.setValue(total);
    }
    const step = (d) => {
      const p = Math.max(0, round((plateVal ?? 0) + d * inc / 2, 2));
      plateInput.setValue(p);
      applyPlate(p);
    };
    return h('div', { class: 'calc-box', role: 'group', 'aria-label': '重さの内訳' },
      h('div', { class: 'cb' }, h('span', { class: 'k' }, 'バー'), h('span', { class: 'num' }, fmt(bar))),
      h('div', { class: 'cb grow' }, h('span', { class: 'k' }, `プレート片側 ×2${split ? '(左)' : ''}`),
        h('div', { class: 'mini-stepper' },
          h('button', { type: 'button', 'aria-label': 'プレートを減らす', onclick: () => step(-1) }, '−'),
          plateInput,
          h('button', { type: 'button', 'aria-label': 'プレートを増やす', onclick: () => step(1) }, '+'))),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '合計'), totalEl));
  }

  function loadBox(rt, src) {
    const bw = bodyweight();
    if (bw == null) {
      const inp = h('input', { class: 'cell-input', inputmode: 'decimal', placeholder: '体重', 'aria-label': '体重 kg' });
      return h('div', { class: 'calc-box' },
        h('div', { class: 'cb grow' }, h('span', { class: 'k' }, '体重を入れると実負荷と体重比を出します'),
          h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, inp,
            h('button', { class: 'btn btn-light', type: 'button', onclick: async () => {
              const kg = parseNumber(inp.value);
              if (kg == null || kg < 20 || kg > 300) { toast('体重は 20〜300 の数字で入れてください'); return; }
              w.bodyweight = round(kg, 1);
              await saveW();
              await saveBodyweight(w.date, w.bodyweight);
              draw(true);
            } }, '記録'))));
    }
    const load = effectiveLoad(rt, src, bw);
    const ratio = bodyweightRatio(load, bw);
    const extra = rt === 'bw_plus' ? `+ ${fmt(src.added ?? 0)}` : `− ${fmt(src.assist ?? 0)}`;
    return h('div', { class: 'calc-box' },
      h('div', { class: 'cb grow' }, h('span', { class: 'k' }, rt === 'bw_plus' ? '体重+加重' : '体重−アシスト'), h('span', { class: 'num' }, `${bw.toFixed(1)} ${extra}`)),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '実負荷'), h('span', { class: 'num big' }, load != null ? `${load.toFixed(1)}kg` : '—')),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '体重比'), h('span', { class: 'num' }, ratio != null ? fmt(ratio, 2) : '—')));
  }

  /* ---------- 試技のカード(立ち幅跳び・垂直跳び) ---------- */
  function trialCard(it, i, ex) {
    let t = trials.get(it.key);
    const unit = ex.unit || 'cm';
    const attempts = t?.attempts?.length ? t.attempts.map((a) => ({ ...a })) : [{ value: null, foul: false }, { value: null, foul: false }, { value: null, foul: false }];
    const statsEl = h('div', { class: 'calc-box' });
    let saveTimer = null;
    async function persist() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        t = await saveTrial({ ...(t || {}), exerciseId: ex.id, date: w.date, workoutId: w.id, itemKey: it.key, attempts: attempts.filter((a) => a.value != null || a.foul) });
        trials.set(it.key, t);
      }, 300);
    }
    function updateStats() {
      const st = trialStats(attempts.filter((a) => a.value != null || a.foul));
      statsEl.replaceChildren(
        h('div', { class: 'cb' }, h('span', { class: 'k' }, '最高'), h('span', { class: 'num big' }, st.best != null ? `${fmtTrial(st.best, unit)}${unit}` : '—')),
        h('div', { class: 'cb' }, h('span', { class: 'k' }, `平均(有効${st.validCount}本)`), h('span', { class: 'num big' }, st.average != null ? `${fmtTrial(st.average, unit)}${unit}` : '—')));
    }
    updateStats();
    const grid = h('div', { class: 'attempts' });
    const drawAttempts = () => grid.replaceChildren(...attempts.map((a, k) => h('div', { class: `attempt${a.foul ? ' foul' : ''}` },
      h('span', { class: 'k' }, `${k + 1}本目`),
      h('input', {
        class: 'cell-input', inputmode: 'decimal', value: a.value ?? '', placeholder: '—', 'aria-label': `${k + 1}本目 ${unit}`,
        oninput: (e) => { a.value = parseNumber(e.target.value); persist(); updateStats(); },
      }),
      h('button', { class: 'foul-btn', type: 'button', 'aria-pressed': String(!!a.foul), onclick: () => { a.foul = !a.foul; persist(); updateStats(); drawAttempts(); } }, 'ファウル'))));
    drawAttempts();
    return h('article', { class: 'ex-card', 'data-key': it.key },
      cardHead(it, i, ex, `単位 ${unit}`),
      grid,
      statsEl,
      h('div', { class: 'card-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { attempts.push({ value: null, foul: false }); drawAttempts(); } }, '+ 試技')));
  }

  /* ---------- 終了 ---------- */
  async function onFinish() {
    await flush();
    sets = await listSets(w.id);
    const undone = sets.filter((x) => !x.done).length;
    const doneCount = sets.filter((x) => x.done).length;
    const changes = await workoutRoutineChanges(w);
    const differs = changes.length > 0;
    const note = [
      `完了したセット ${doneCount}`,
      undone ? `未完了のセット ${undone} は記録に残りません` : '',
      differs ? `ルーティンと違うところ:${changes.join('、')}` : '',
    ].filter(Boolean).join('。');
    const left = undone ? `(未完了のセット ${undone} は記録に残りません)` : '';
    const finish = async (apply) => {
      await flush();
      if (apply) await applyWorkoutToRoutine(w);
      await finishWorkout(w.id);
      if (poolHome) { toast(apply ? `${partLabel}を終えました。ルーティンにも反映しました` : `${partLabel}を終えました${left}`); navigate(poolHome, { replace: true }); return; }
      toast(apply ? 'お疲れさまでした。ルーティンにも反映しました' : `お疲れさまでした${left}`);
      navigate(`/history/${w.id}`, { replace: true });
    };
    // ルーティンと違うときだけ、反映するかを選ぶ。それ以外は「終了」一発で終える
    if (!differs) {
      // 1セットも終えていないとき(押し間違い)だけは確かめる
      if (!doneCount && !confirm('完了したセットがありません。終了しますか?')) return;
      await finish(false);
      return;
    }
    actionSheet({
      title: `${poolHome ? partLabel : 'トレーニング'}を終了します。${note}`,
      actions: [
        { label: '終了してルーティンにも反映', onSelect: () => finish(true) },
        { label: '終了(ルーティンは変えない)', onSelect: () => finish(false) },
      ],
    });
  }

  /** この練習の種目・セットを、新しいルーティンとして保存する(履歴の詳しい画面と同じ。記録中は完了していないセットの予定も入る) */
  async function saveAsRoutine() {
    if (!w.items.length) { toast('種目がまだありません'); return; }
    await flush();
    const name = prompt('ルーティンの名前', w.title && w.title !== 'フリー' ? `${w.title}(${formatDateShort(w.date)})` : `${formatDateShort(w.date)} の練習`);
    if (!name || !name.trim()) return;
    const r = await createRoutineFromWorkout(w.id, name.trim());
    toast(`ルーティン「${r.name}」を作りました`);
  }

  async function onDiscard() {
    if (!confirm('この練習を削除しますか?入力したセットも消えます。')) return;
    clearTimeout(memoT); memoT = null; // 消したあとに書きかけのメモの保存で戻らないように
    await deleteWorkout(w.id);
    toast('削除しました');
    navigate(poolHome || '/home', { replace: true });
  }

  /** 種目ごとのメモ。前回までのメモ(新しい順に3つ)を日付つきで出す */
  function itemMemo(it, ex) {
    const past = info.get(it.exerciseId)?.memos || [];
    let t = null;
    return h('div', { class: 'item-memo' },
      past.length ? h('div', { class: 'past-memos' },
        h('span', { class: 'label' }, '前回までのメモ'),
        past.map((m) => h('p', {}, h('span', { class: 'date' }, formatDateShort(m.date)), m.memo))) : null,
      h('textarea', {
        class: 'input textarea memo-input', rows: 2, placeholder: `${ex?.name ?? 'この種目'}のメモ(次回、日付つきで出ます)`,
        'aria-label': `${ex?.name ?? ''}のメモ`,
        oninput: (e) => { it.memo = e.target.value; clearTimeout(t); t = setTimeout(saveW, 500); },
      }, it.memo || ''));
  }

  /**
   * ほかのルーティンの全種目を、セットの予定・PAP・つなぎごと入れる(0.37.0)。after の種目のあとに(省略で一番下)
   * 前回の値は、その種目全体の直近の記録から入る
   */
  async function addFromRoutine(routineId, after = null) {
    const before = new Set(w.items.map((x) => x.key));
    const updated = await addWorkoutItemsFromRoutine(w.id, routineId);
    if (!updated) return;
    w = updated;
    const added = w.items.filter((x) => !before.has(x.key));
    if (after && added.length) {
      const rest = w.items.filter((x) => before.has(x.key));
      const at = after === 'top' ? 0 : rest.findIndex((x) => x.key === after.key) + 1;
      if (at > 0 && at < rest.length && rest[at - 1].link) { rest[at - 1] = { ...rest[at - 1], link: null }; toast('つないでいた種目の間に入れたので、つなぎを外しました'); }
      w.items = normalizeLinks([...rest.slice(0, at), ...added, ...rest.slice(at)]);
      await saveW();
    }
    exMap = await getExerciseMap(); sets = await listSets(w.id); await loadInfo();
    draw(true);
    if (added[0]) setTimeout(() => cardEls.get(added[0].key)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  /** 一番上(最初の種目の上)に種目を足す。Baar はこれまでどおりトレーニングの最初に入る */
  function topAddRow() {
    const add = () => openPicker({
      context: '一番上に追加',
      onRoutine: (rid) => addFromRoutine(rid, 'top'), excludeRoutineId: w.routineId,
      onDone: async (ids) => {
        const before = new Set(w.items.map((x) => x.key));
        w = await addWorkoutItems(w.id, ids);
        exMap = await getExerciseMap();
        const isBaar = (x) => !!exMap.get(x.exerciseId)?.baar;
        const added = w.items.filter((x) => !before.has(x.key) && !isBaar(x));
        const rest = w.items.filter((x) => before.has(x.key) || isBaar(x));
        w.items = normalizeLinks([...added, ...rest]);
        await saveW();
        sets = await listSets(w.id); await loadInfo();
        draw(true);
      },
    });
    return h('div', { class: 'link-row top' }, h('button', { class: 'link-add', type: 'button', onclick: add }, '+ 種目を追加'));
  }

  /** 種目と種目の間:次の種目とつなぐ/この位置に種目を追加 */
  function betweenRow(it, next) {
    const add = () => openPicker({
      context: `${nameOf(it)} のあとに追加`,
      onRoutine: (rid) => addFromRoutine(rid, it), excludeRoutineId: w.routineId,
      onDone: async (ids) => {
        const before = new Set(w.items.map((x) => x.key));
        w = await addWorkoutItems(w.id, ids);
        const isBaar = (x) => !!exMap.get(x.exerciseId)?.baar;
        exMap = await getExerciseMap();
        // Baar はトレーニングの最初に入れる(addWorkoutItems が前に置いた位置のまま)。ほかの種目はこの位置に
        const added = w.items.filter((x) => !before.has(x.key) && !isBaar(x));
        const rest = w.items.filter((x) => before.has(x.key) || isBaar(x));
        const at = rest.findIndex((x) => x.key === it.key) + 1;
        if (added.length && it.link) { it.link = null; toast('つないでいた種目の間に入れたので、つなぎを外しました'); }
        w.items = normalizeLinks([...rest.slice(0, at).map((x) => (x.key === it.key && added.length ? { ...x, link: null } : x)), ...added, ...rest.slice(at)]);
        await saveW();
        exMap = await getExerciseMap(); sets = await listSets(w.id); await loadInfo();
        draw(true);
      },
    });
    return h('div', { class: 'link-row' },
      it.link
        ? h('button', { class: `link-chip ${it.link.type}`, type: 'button', onclick: () => linkMenu(it, next) }, icon('link', 16), LINK_TYPES[it.link.type])
        : h('button', { class: 'link-add', type: 'button', onclick: () => linkMenu(it, next) }, '+ 次の種目とつなぐ'),
      h('button', { class: 'link-add', type: 'button', onclick: add }, '+ 種目を追加'));
  }

  /* ---------- 画面 ---------- */
  let first = true;
  function draw(keepScroll = false) {
    cardEls.clear();
    const sub = h('span', { class: 'topbar-sub' });
    const updateSub = () => {
      const bw = bodyweight() != null ? ` · 体重 ${bodyweight().toFixed(1)}kg` : '';
      sub.textContent = timed
        ? `${formatElapsed(Date.now() - new Date(w.startedAt).getTime())}${bw}`
        : `${formatDateJa(w.date)}${bw}`;
    };
    updateSub();
    clearInterval(elapsedTick);
    if (timed) elapsedTick = setInterval(updateSub, 1000);

    const titleInput = h('input', {
      class: 'title-input', value: w.title || '', 'aria-label': '練習の名前',
      onchange: async (e) => { w.title = e.target.value.trim() || 'フリー'; await saveW(); },
    });

    // 日付とメモは、上(休憩の下)と下(最後)の2か所に置く。中身は同じで、片方を変えるともう片方も変わる(0.50.0)
    const memoEls = [];
    const memoField = (id, top) => {
      const ta = h('textarea', {
        id, class: `input textarea${top ? ' textarea-auto' : ''}`, rows: top ? 1 : 2, placeholder: top ? 'メモ' : null,
        oninput: (e) => {
          w.memo = e.target.value;
          for (const o of memoEls) if (o !== e.target) { o.value = w.memo; o.fit?.(); }
          clearTimeout(memoT); memoT = setTimeout(saveW, 500);
        },
      }, w.memo || '');
      memoEls.push(top ? autoGrow(ta) : ta);
      return ta;
    };
    const dateField = (id) => h('input', {
      id, class: 'input', type: 'date', value: w.date, max: localDate(),
      onchange: async (e) => {
        if (!e.target.value) return;
        w = await setWorkoutDate(w.id, e.target.value);
        sets = await listSets(w.id);
        toast(`日付を ${formatDateJa(w.date)} にしました`);
        draw(true);
      },
    });
    const finishBtn = (cls) => (live
      ? h('button', { class: `btn ${cls}`, onclick: onFinish }, '終了')
      : h('button', { class: `btn ${cls}`, onclick: async () => { await flush(); navigate(poolHome || `/history/${w.id}`, { replace: true }); } }, '完了'));

    mount(h('div', { class: 'workout' },
      h('header', { class: 'topbar workout-top' },
        h('button', {
          class: 'icon-btn', 'aria-label': poolHome ? 'スイム練習に戻る' : live ? 'ホームに戻る' : '戻る',
          onclick: async () => { await flush(); poolHome ? navigate(poolHome) : live ? navigate('/home') : back(`/history/${w.id}`); },
        }, icon('back')),
        h('div', { class: 'topbar-title' }, poolHome ? h('span', { class: 'topbar-sub' }, `スイム練習の${partLabel}`) : null, titleInput, sub),
        finishBtn('btn-light')),
      timer ? timer.el : null,
      // 上の日付とメモ(あとから直すときに、下までスクロールしなくてよいように)。スイム前・スイム後の日付はスイム練習に合わせる
      h('div', { class: 'top-fields' },
        poolHome ? null : h('div', { class: 'field top-date' }, h('label', { for: 'w-date-top' }, '練習した日'), dateField('w-date-top')),
        h('div', { class: 'field top-memo' }, h('label', { for: 'w-memo-top' }, 'この練習のメモ'), memoField('w-memo-top', true))),
      // 種目の見出し:並べ替え・削除はルーティンの編集と同じ位置に(0.38.0)
      w.items.length ? h('div', { class: 'section-head' },
        h('h2', {}, `種目(${w.items.length})`),
        h('div', { class: 'head-actions' },
          h('button', { class: 'link-btn', type: 'button', 'aria-label': 'ジムの記録とルーティンの使い方', onclick: () => openGuide('gym-use') }, '使い方'),
          h('button', { class: 'link-btn', type: 'button', onclick: reorderItems }, icon('sort', 16), ' 並べ替え・削除'))) : null,
      h('div', { class: 'ex-cards' }, w.items.length ? topAddRow() : null, w.items.flatMap((it, i) => (i < w.items.length - 1 ? [buildCard(it), betweenRow(it, w.items[i + 1])] : [buildCard(it)]))),
      !w.items.length ? h('p', { class: 'empty' }, '下の「種目を追加」から種目を足してください。') : null,
      h('div', { class: 'form-actions' },
        h('button', {
          class: 'btn btn-dashed btn-block',
          onclick: () => openPicker({
            context: w.title || 'トレーニング',
            onRoutine: (rid) => addFromRoutine(rid), excludeRoutineId: w.routineId,
            onDone: async (ids) => {
              const before = new Set(w.items.map((x) => x.key));
              w = await addWorkoutItems(w.id, ids);
              exMap = await getExerciseMap();
              sets = await listSets(w.id);
              await loadInfo();
              draw(true);
              // 足した種目(Baar は最初に入る)へ移る
              const firstAdded = w.items.find((x) => !before.has(x.key)) || w.items[w.items.length - 1];
              setTimeout(() => cardEls.get(firstAdded?.key)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
            },
          }),
        }, '+ 種目を追加'),
        // スイム前・スイム後の日付はスイム練習に合わせる(スイム練習の画面で変える)
        poolHome ? null : h('div', { class: 'field' }, h('label', { for: 'w-date' }, '練習した日'), dateField('w-date')),
        h('div', { class: 'field' }, h('label', { for: 'w-memo' }, 'この練習のメモ'), memoField('w-memo', false)),
        // スイム前・スイム後は、スイムのルーティンの「つなぐ」で作るので、ここからは保存しない
        poolHome ? null : h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: saveAsRoutine }, '以上を新しいルーティンとして保存'),
        finishBtn('btn-primary btn-block'),
        h('button', { class: 'btn btn-danger btn-block discard-btn', onclick: onDiscard }, live ? 'この練習を破棄' : 'この練習を削除')),
    ), { showNav: false, keepScroll: keepScroll && !first, redraw: !first });
    first = false;
  }
  let memoT = null;

  draw();
  /* ---------- 画面の後片付け ---------- */
  onUnmount(() => {
    flush();
    timer?.destroy();
    clearInterval(elapsedTick);
    document.removeEventListener('visibilitychange', onHide);
    allowScreenOff();
  });
  if (timed) keepScreenOn();
}
