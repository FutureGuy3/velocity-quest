// 指標と目標:目標の一覧、選んだ種目の推移(ベスト・挙上重量)、総挙上重量、試技(飛び込み水平速度・立ち幅跳び・垂直跳び)
import { openGuide } from './guide.js';
import { h, icon, mount, toast } from '../dom.js';
import {
  listGoals, getGoalBest, localDate, GOAL_METRICS, listExercises, listTrials, listSeries,
  getSettings, saveSettings, getExerciseMap, getExerciseProgress, reorderGoals, listBodyweights, listExerciseIdsWithRecords, listAllIntakes, listGymVolumes,
} from '../../db/repo.js';
import { openOverlay } from '../components/overlay.js';
import { openReorder } from '../components/reorder.js';
import { compareSection, seriesSection } from './compare.js';
import { openPicker } from '../components/picker.js';
import { actionSheet } from '../components/overlay.js';
import { formatSet } from '../setFormat.js';
import { trialStats, fmt, fmtTrial } from '../../domain/calc.js';
import { formatDateShort, formatDateAuto } from '../dom.js';
import { nutritionTrend } from '../components/nutritionTrend.js';
import { volumeTrend } from '../components/volumeTrend.js';
import { weeklyVolume } from '../../domain/gymVolume.js';
import { dailyIntakes, nutritionStats } from '../../domain/nutrition.js';
import { shiftDate } from '../../domain/calc.js';
import { goalTexts } from '../goalFormat.js';

/*
 * 指標の画面の欄(0.60.0、2026-12-22 依頼者):欄ごとにたためる(見出しと件数だけになる)、欄の順番を変えられる。
 * たたんだ欄と順番は設定(metricsLayout)に保存し、アプリを開き直しても保つ(ほかの端末にも届く)。
 * たたんだ欄の中身は作らない(画面が軽くなる)
 */
const SECTIONS = [
  ['goals', '目標'], ['compare', '推移を重ねて見る'], ['series', 'タイム系統の管理'],
  ['progress', '種目の推移'], ['volume', '総挙上重量'], ['bodyweight', '体重'], ['nutrition', '栄養'], ['trials', '試技'],
];
const DEFAULT_FOLDED = ['series']; // タイム系統の管理はふだん使わないので、最初はたたんでおく(前の版と同じ)

export function metricsLayout(settings) {
  const l = settings.metricsLayout || {};
  const keys = SECTIONS.map(([k]) => k);
  const saved = (l.order || []).filter((k) => keys.includes(k));
  // あとから増えた欄(0.78.0 の栄養)は、最初の並びで1つ前にある欄のすぐ下に入れる
  const order = [...saved];
  keys.forEach((k, i) => { if (!order.includes(k)) order.splice(i ? order.indexOf(keys[i - 1]) + 1 : 0, 0, k); });
  return { order, folded: new Set(Array.isArray(l.folded) ? l.folded : DEFAULT_FOLDED) };
}

/** 欄の見出し:左(名前・件数・∨)を押すとたたむ/開く。右は開いているときだけ出す操作 */
function sectionHead(title, summary, open, onToggle, actions = null) {
  return h('div', { class: 'section-head metrics-head' },
    h('button', { type: 'button', class: 'fold-head', 'aria-expanded': String(open), 'aria-label': `${title}を${open ? 'たたむ' : '開く'}`, onclick: onToggle },
      h('h2', {}, title),
      summary ? h('span', { class: 'fold-sum' }, summary) : null,
      h('span', { class: 'fold-icon', 'aria-hidden': 'true' }, icon(open ? 'up' : 'down', 20))),
    open && actions ? actions : null);
}

export async function renderMetrics() {
  const today = localDate();
  const settings = await getSettings();
  const layout = metricsLayout(settings);
  const isOpen = (k) => !layout.folded.has(k);
  const toggle = (k) => async () => {
    const folded = new Set(layout.folded);
    if (folded.has(k)) folded.delete(k); else folded.add(k);
    await saveSettings({ metricsLayout: { order: layout.order, folded: [...folded] } });
    renderMetrics();
  };
  const exMap = await getExerciseMap();
  // 栄養の欄は、栄養カードを使っている人か、記録がある人だけに出す(使わない人の画面を変えない)
  const intakes = await listAllIntakes();
  const shown = layout.order.filter((k) => k !== 'nutrition' || settings.nutritionShow || intakes.length);

  const volumes = isOpen('progress') || isOpen('volume') ? await listGymVolumes() : [];

  const build = {
    async goals() {
      const goals = await listGoals();
      const pinned = goals.filter((g) => g.pinned).length;
      const open = isOpen('goals');
      const bests = open ? await Promise.all(goals.map((g) => getGoalBest(g))) : [];
      return [
        sectionHead('目標', goals.length ? `${goals.length}件${pinned ? `(ホームに${pinned})` : ''}` : 'なし', open, toggle('goals'),
          h('div', { style: { display: 'flex', gap: '16px' } },
            goals.length > 1 ? h('button', { class: 'link-btn', type: 'button', onclick: () => openReorder({
              title: '目標の並べ替え',
              rows: goals.map((g) => ({ key: g.id, label: g.title, sub: g.pinned ? 'ホームに表示中' : 'ホームには出さない' })),
              onDone: async (ids) => { await reorderGoals(ids); toast('並び順を保存しました(ホームの表示順も同じです)'); renderMetrics(); },
            }) }, icon('sort', 16), ' 並べ替え') : null,
            h('a', { class: 'link-btn', href: '#/goal/new' }, '+ 目標を作る'))),
        open ? h('div', { class: 'stack' },
          goals.length
            ? goals.map((g, i) => goalRow(g, bests[i], today))
            : h('p', { class: 'empty', style: { padding: '8px 4px' } }, '目標はまだありません。「+ 目標を作る」から作れます。')) : null,
      ];
    },
    async compare() {
      const n = Math.min((settings.overlay?.items || []).length, 2);
      const open = isOpen('compare');
      return [
        sectionHead('推移を重ねて見る', `${n} / 2 系統`, open, toggle('compare'),
          h('button', { class: 'link-btn', type: 'button', 'aria-label': '推移を重ねて見るの使い方', onclick: () => openGuide('metrics-use') }, '使い方')),
        open ? h('div', { class: 'stack' }, await compareSection(renderMetrics, { title: false })) : null,
      ];
    },
    async series() {
      const n = (await listSeries()).length;
      const open = isOpen('series');
      let body = open ? await seriesSection(renderMetrics) : null;
      // 系統があれば一覧(.stack)、なければ説明の文。説明の文だけ、ほかの欄と同じ余白の中に入れる
      if (body && !body.classList.contains('stack')) body = h('div', { class: 'stack' }, body);
      return [sectionHead('タイム系統の管理', `${n}系統`, open, toggle('series'),
        h('button', { class: 'link-btn', type: 'button', 'aria-label': 'タイム系統の使い方', onclick: () => openGuide('series') }, '使い方')), body];
    },
    async progress() {
      const tracked = (settings.trackedExercises || []).map((id) => exMap.get(id)).filter(Boolean);
      const open = isOpen('progress');
      const progress = open ? await Promise.all(tracked.map((ex) => getExerciseProgress(ex.id))) : [];
      const addTracked = () => openTrackedPicker(settings.trackedExercises || [], exMap);
      async function untrack(id) {
        await saveSettings({ trackedExercises: (settings.trackedExercises || []).filter((x) => x !== id) });
        renderMetrics();
      }
      return [
        sectionHead('種目の推移', open ? null : `${tracked.length}種目`, open, toggle('progress'),
          h('div', { class: 'head-actions' },
            h('button', { class: 'link-btn', type: 'button', onclick: addTracked }, '+ 種目を追加'),
            h('button', { class: 'link-btn', type: 'button', 'aria-label': '種目の推移の使い方', onclick: () => openGuide('metrics-use') }, '使い方'))),
        open ? h('div', { class: 'stack' },
          // 並べ替え(0.74.0)。見出しは幅が足りないので、一覧の上に置く。推移を重ねて見るの候補も同じ順になる
          tracked.length > 1 ? h('button', { class: 'link-btn', type: 'button', style: { alignSelf: 'flex-end', marginTop: '-10px' }, 'aria-label': '種目の並べ替え', onclick: () => openReorder({
            title: '種目の並べ替え',
            rows: tracked.map((ex) => ({ key: ex.id, label: ex.name, sub: ex.equipment })),
            onDone: async (ids) => {
              // 開いている間に変わった分(同期など)は落とさず、後ろに残す
              const now = (await getSettings()).trackedExercises || [];
              await saveSettings({ trackedExercises: [...ids.filter((id) => now.includes(id)), ...now.filter((id) => !ids.includes(id))] });
              toast('種目の順番を保存しました');
              renderMetrics();
            },
          }) }, icon('sort', 16), ' 並べ替え') : null,
          tracked.length
            ? tracked.map((ex, i) => progressCard(ex, progress[i], volumeRows(volumes, ex.id), () => actionSheet({
              title: ex.name, actions: [{ label: '推移の一覧から外す', danger: true, onSelect: () => untrack(ex.id) }],
            })))
            : h('p', { class: 'empty', style: { padding: '8px 4px' } }, '加重懸垂やルーマニアンデッドリフトなど、推移を見たい種目を「+ 種目を追加」で選んでください。')) : null,
      ];
    },
    async volume() {
      const open = isOpen('volume');
      const weeks = open ? weeklyVolume(volumes, today) : [];
      return [
        sectionHead('総挙上重量', open ? null : '週ごと', open, toggle('volume'),
          h('button', { class: 'link-btn', type: 'button', 'aria-label': '総挙上重量の使い方', onclick: () => openGuide('metrics-use') }, '使い方')),
        open ? h('div', { class: 'stack' }, weeks.length ? volumeTrend({ weeks, today })
          : h('p', { class: 'empty', style: { padding: '8px 4px' } }, 'まだ記録がありません。ジムのトレーニングを終えると、週ごとの合計が出ます。')) : null,
      ];
    },
    async bodyweight() {
      const bws = await listBodyweights();
      const lastBw = bws[bws.length - 1];
      const open = isOpen('bodyweight');
      return [
        sectionHead('体重', lastBw ? `${lastBw.kg.toFixed(1)}kg` : '記録なし', open, toggle('bodyweight'), h('a', { class: 'link-btn', href: '#/bodyweight' }, '推移・一覧')),
        open ? h('div', { class: 'stack' }, h('a', { class: 'goal-row', href: '#/bodyweight' },
          h('div', { class: 'info' },
            h('span', { class: 'title' }, lastBw ? `${lastBw.kg.toFixed(1)}kg` : '記録なし'),
            h('span', { class: 'sub' }, lastBw ? `${formatDateShort(lastBw.date)} · 記録 ${bws.length}日分` : 'ホームか、ここから記録できます')),
          h('span', { style: { color: 'var(--faint)', display: 'inline-flex' } }, icon('forward', 18)))) : null,
      ];
    },
    async nutrition() {
      const open = isOpen('nutrition');
      const wk = nutritionStats(dailyIntakes(intakes), { from: shiftDate(today, -7), today, targetOf: () => null });
      return [
        sectionHead('栄養', wk.average == null ? null : `7日平均 ${wk.average}g`, open, toggle('nutrition'),
          h('button', { class: 'link-btn', type: 'button', 'aria-label': '栄養の使い方', onclick: () => openGuide('nutrition') }, '使い方')),
        open ? h('div', { class: 'stack' }, nutritionTrend({ rows: intakes, weights: await listBodyweights(), perKg: settings.proteinPerKg, today })) : null,
      ];
    },
    async trials() {
      // 試技は 飛び込み水平速度 を最上段に(初期データの order の順)
      const trialExercises = (await listExercises()).filter((e) => e.recordType === 'trials').sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
      const open = isOpen('trials');
      return [
        sectionHead('試技', `${trialExercises.length}種目`, open, toggle('trials')),
        open ? await Promise.all(trialExercises.map(async (ex) => trialSection(ex, await listTrials(ex.id)))) : null,
      ];
    },
  };

  const parts = await Promise.all(shown.map((k) => build[k]()));
  const reorderSections = () => openReorder({
    title: '欄の並べ替え',
    rows: shown.map((k) => ({ key: k, label: SECTIONS.find(([x]) => x === k)[1], sub: layout.folded.has(k) ? 'たたんでいる' : '開いている' })),
    onDone: async (keys) => { await saveSettings({ metricsLayout: { order: [...keys, ...layout.order.filter((k) => !keys.includes(k))], folded: [...layout.folded] } }); toast('欄の順番を保存しました'); renderMetrics(); },
  });

  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-title' }, h('h1', { class: 'topbar-h' }, '指標と目標')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: reorderSections }, icon('sort', 16), ' 欄の並べ替え')),
    parts.map((p, i) => h('div', { class: 'metrics-sec', 'data-sec': shown[i] }, p)),
  ), { showNav: true, navKey: 'metrics' });
}

/*
 * 推移を見る種目を選ぶ(0.61.0、2026-12-22 依頼者の案):上にプリセットのチェックの一覧、下に「ほかの種目から選ぶ」(今までの一覧。記録のある種目が上)。
 * チェックを外すと推移から外れる。「完了」で保存する(並びは今の順を保ち、増えた種目を後ろに足す)
 */
const TRACK_PRESETS = [
  { title: 'プル', ids: ['back-pullup-weighted', 'back-pullup-bw', 'back-pullup-assist', 'back-machine-pulldown'] },
  { title: 'スタート', ids: ['leg-trapbar-deadlift', 'leg-db-deadlift', 'leg-press'] },
];

async function openTrackedPicker(current, exMap) {
  const recorded = new Set(await listExerciseIdsWithRecords());
  const sel = new Set(current);
  const extra = current.filter((id) => !TRACK_PRESETS.some((g) => g.ids.includes(id))); // プリセットにない、今出している種目
  openOverlay({
    title: '推移を見る種目',
    render(api) {
      const body = h('div', { class: 'form' });
      const row = (id) => {
        const ex = exMap.get(id);
        if (!ex) return null;
        const on = sel.has(id);
        const flip = () => { if (on) sel.delete(id); else sel.add(id); draw(); };
        return h('li', { class: `ex-item${on ? ' selected' : ''}` },
          h('button', { class: 'info', type: 'button', onclick: flip },
            h('span', { class: 'name' }, ex.name),
            h('span', { class: 'meta' }, `${ex.equipment}`, recorded.has(id) ? h('span', { class: 'tag-mini accent' }, '記録あり') : h('span', { class: 'tag-mini' }, '記録なし'))),
          h('button', { class: 'check-btn', type: 'button', 'aria-pressed': String(on), 'aria-label': on ? `${ex.name}を外す` : `${ex.name}を選ぶ`, onclick: flip },
            icon(on ? 'check' : 'plus', 18, 2.8)));
      };
      const group = (title, ids) => (ids.length ? [h('h2', { class: 'month-head', style: { padding: '4px 0 0' } }, title), h('ul', { class: 'ex-list', style: { padding: '0' } }, ids.map(row))] : null);
      const done = h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
        const next = [...current.filter((id) => sel.has(id)), ...[...sel].filter((id) => !current.includes(id))];
        await saveSettings({ trackedExercises: next });
        api.close();
        renderMetrics();
      } }, '完了');
      function draw() {
        body.replaceChildren(...[
          h('p', { class: 'hint' }, 'チェックを入れた種目の推移を出します。チェックを外すと推移から外れます(記録は消えません)。'),
          TRACK_PRESETS.map((g) => group(g.title, g.ids.filter((id) => exMap.has(id)))),
          group('そのほか', extra),
          h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => openPicker({
            context: '推移を見る種目', recordedIds: recorded,
            onDone: (ids) => {
              const skipped = ids.filter((id) => exMap.get(id)?.recordType === 'trials');
              for (const id of ids) {
                if (skipped.includes(id)) continue;
                sel.add(id);
                if (!TRACK_PRESETS.some((g) => g.ids.includes(id)) && !extra.includes(id)) extra.push(id);
              }
              if (skipped.length) toast('試技の種目は「試技」の欄に出ています');
              draw();
            },
          }) }, '+ ほかの種目から選ぶ'),
          done].flat(Infinity).filter(Boolean));
      }
      draw();
      return body;
    },
  });
}

function goalRow(g, best, today) {
  const t = goalTexts(g, best, today);
  const type = g.metric?.type || 'manual';
  // 手入力の秒の目標は、スイムのタイムを数えないことが分かるように
  const how = type === 'manual' && g.unit === '秒' ? '手入力(スイムのタイムは数えません)' : (GOAL_METRICS[type] || '');
  return h('a', { class: `goal-row${g.pinned ? ' pinned' : ''}`, href: `#/goal/${g.id}`, 'aria-label': `${g.title}を編集` },
    h('div', { class: 'info' },
      g.pinned || t.achieved ? h('span', { class: 'tag' }, [g.pinned ? 'ホームに表示中' : '', t.achieved ? '達成 · 次の目標を立てられます' : ''].filter(Boolean).join(' · ')) : null,
      h('span', { class: 'title' }, `${g.title} ${t.target}${t.suffix}`),
      h('span', { class: 'sub' }, `${how ? `${how} · ` : ''}${t.bestLabel} ${t.best}${t.bestDate ? `(${t.bestDate})` : ''} · あと ${t.remain}`)),
    h('div', { class: 'right' },
      h('span', { class: 'k' }, '期限まで'),
      h('span', { class: 'num' }, t.days)));
}

const PAST_SHOWN = 5;              // 過去の記録の一覧は、ふだんはこの回数まで出す
const pastOpen = new Set();        // 「すべて見る」を開いている一覧(画面を描き直しても開いたまま)

/**
 * 過去の記録の一覧(行は新しい順)。PAST_SHOWN 回を超える分は「すべて見る(あと○回)」で開く。
 * 一部だけ見せる一覧には、必ず全部を見る道を付ける(2026-12-22 依頼者)
 */
function pastList(key, rows) {
  const isOpen = () => pastOpen.has(key);
  rows.forEach((a, i) => { if (i >= PAST_SHOWN) a.hidden = !isOpen(); });
  const more = rows.length - PAST_SHOWN;
  if (more <= 0) return h('div', { class: 'trial-past' }, rows);
  const label = () => (isOpen() ? `${PAST_SHOWN}回までに戻す` : `すべて見る(あと${more}回)`);
  const btn = h('button', { class: 'link-btn trial-more', type: 'button', 'aria-expanded': String(isOpen()) }, label());
  btn.onclick = () => {
    if (isOpen()) pastOpen.delete(key); else pastOpen.add(key);
    rows.forEach((a, i) => { if (i >= PAST_SHOWN) a.hidden = !isOpen(); });
    btn.textContent = label();
    btn.setAttribute('aria-expanded', String(isOpen()));
  };
  return h('div', { class: 'trial-past' }, rows, btn);
}

/** 試技の過去の記録 */
function trialPast(ex, past, d) {
  return pastList(`trial:${ex.id}`, past.map((r) => {
    const s = trialStats(r.attempts);
    return h('a', { href: `#/trial/${r.id}` }, h('span', {}, formatDateAuto(r.date)), h('span', { class: 'num' }, `最高 ${d(s.best)} · 平均 ${d(s.average)}`));
  }));
}

/** 試技の種目ごとの欄:最新の各試技、最高・平均、前回の平均、過去の記録 */
function trialSection(ex, records) {
  const unit = ex.unit || '';
  const latest = records[0];
  const prev = records[1];
  const st = latest ? trialStats(latest.attempts) : null;
  const prevSt = prev ? trialStats(prev.attempts) : null;
  const d = (v) => (v == null ? '—' : `${fmtTrial(v, unit)}${unit}`);
  return h('section', { class: 'card trial-card', style: { margin: '12px var(--gutter) 0' }, 'aria-label': ex.name },
    h('div', { class: 'trial-head' },
      h('h2', {}, ex.name),
      h('span', { class: 'label' }, latest ? `${formatDateShort(latest.date)} · ${latest.attempts.length}試技` : '記録なし')),
    latest ? h('a', { class: 'trial-chips', href: `#/trial/${latest.id}`, 'aria-label': '最新の記録を編集' },
      latest.attempts.map((a, i) => h('div', { class: `trial-chip${a.foul ? ' foul' : ''}${!a.foul && a.value === st.best ? ' best' : ''}` },
        h('span', { class: 'n' }, `${i + 1}本目`),
        h('span', { class: 'v' }, a.foul ? 'ファウル' : fmtTrial(a.value, unit))))) : null,
    latest ? h('div', { class: 'calc-box' },
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '最高'), h('span', { class: 'num big' }, d(st.best))),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, `平均(有効${st.validCount}本)`), h('span', { class: 'num big' }, d(st.average))),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '前回の平均'), h('span', { class: 'num' }, d(prevSt?.average)))) : null,
    records.length > 1 ? trialPast(ex, records.slice(1), d) : null,
    h('a', { class: 'btn btn-ghost btn-block', href: `#/trial/new?ex=${encodeURIComponent(ex.id)}` }, '+ 記録する'));
}

/* ---------- 種目の推移 ---------- */

const SCORE = {
  weight_reps: { label: '推定1RM', unit: 'kg', digits: 1 },
  bw_plus: { label: '推定1RM(体重+加重)', unit: 'kg', digits: 1 },
  bw_minus: { label: '推定1RM(体重−アシスト)', unit: 'kg', digits: 1 },
  reps: { label: '最多回数', unit: '回', digits: 0 },
  time: { label: '最長', unit: '秒', digits: 0 },
  weight_time: { label: '最大の重さ', unit: 'kg', digits: 1 },
  height_reps: { label: '最高の台', unit: 'cm', digits: 0 },
  contacts: { label: '最多の接地回数', unit: '回', digits: 0 },
  distance_band: { label: '最長', unit: 'm', digits: 1 },
};

/** その種目の1回ごとの挙上重量(古い順)。数えられない種目(秒数の種目など)は空 */
function volumeRows(volumes, id) {
  return volumes.map((v) => ({ date: v.date, workoutId: v.workoutId, ...v.byExercise.get(id) })).filter((r) => r.volume > 0);
}

const volumeView = new Set(); // 「挙上重量」を出している種目(アプリを開いている間だけ覚える)

/** 種目のカード。挙上重量を数えられる種目には「ベスト/挙上重量」の切り替えを付ける(0.85.0) */
function progressCard(ex, rows, vols, onMenu) {
  const box = h('div', { class: 'progress-body' });
  const draw = () => {
    const vol = vols.length > 0 && volumeView.has(ex.id);
    box.replaceChildren(...[
      vols.length ? h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': `${ex.name}の表示` }, [[false, 'ベスト'], [true, '挙上重量']].map(([v, l]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(vol === v), onclick: () => { if (v) volumeView.add(ex.id); else volumeView.delete(ex.id); draw(); },
      }, l))) : null,
      vol ? volumeBody(ex, vols) : bestBody(ex, rows)].flat(Infinity).filter(Boolean));
  };
  draw();
  return h('section', { class: 'card trial-card', 'aria-label': `${ex.name}の推移` },
    h('div', { class: 'trial-head' },
      h('h2', {}, ex.name),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${ex.name}のメニュー`, onclick: onMenu }, icon('more'))),
    box);
}

const VOLUME = { unit: 'kg', digits: 0 };

function volumeBody(ex, rows) {
  const f = (v) => `${fmt(v, 0)}kg`;
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const most = rows.reduce((b, r) => (!b || r.volume > b.volume ? r : b), null);
  return [
    h('div', { class: 'calc-box' },
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '最新(重さ×回数の合計)'), h('span', { class: 'num big' }, f(last.volume)),
        h('span', { class: 'k' }, `${formatDateShort(last.date)} · ${last.sets}セット · ${last.reps}回${prev ? ` · 前回から ${signed(last.volume - prev.volume, VOLUME)}` : ''}`)),
      h('div', { class: 'cb' }, h('span', { class: 'k' }, '最多'), h('span', { class: 'num' }, f(most.volume)),
        h('span', { class: 'k' }, formatDateShort(most.date)))),
    rows.length > 1 ? sparkline(rows.map((r) => ({ score: r.volume })), '挙上重量') : null,
    pastList(`volume:${ex.id}`, rows.slice().reverse().map((r, i) => {
      const p = rows[rows.length - 1 - i - 1];
      return h('a', { href: `#/history/${r.workoutId}` },
        h('span', {}, formatDateAuto(r.date)),
        h('span', { class: 'num' }, `${r.sets}セット · ${r.reps}回 → ${f(r.volume)}${p ? `(${signed(r.volume - p.volume, VOLUME)})` : ''}`));
    })),
    h('p', { class: 'hint' }, '練習量の目安です。ウォームアップも含みます。重い重さに進む時期は、減るのが普通です。'),
  ];
}

function bestBody(ex, rows) {
  const sc = SCORE[ex.recordType] || { label: 'ベスト', unit: '', digits: 1 };
  const f = (v) => (v == null ? '—' : `${fmt(v, sc.digits)}${sc.unit}`);
  const best = rows.reduce((b, r) => (!b || r.score > b.score ? r : b), null);
  const last = rows[rows.length - 1];
  const first = rows[0];
  const recent = rows.slice().reverse(); // 新しい順にすべて(ふだんは5回まで出し、残りは「すべて見る」)
  return rows.length ? [
      h('div', { class: 'calc-box' },
        h('div', { class: 'cb' }, h('span', { class: 'k' }, `ベスト(${sc.label})`), h('span', { class: 'num big' }, f(best.score)),
          h('span', { class: 'k' }, `${formatDateShort(best.date)} · ${formatSet(ex.recordType, best.set)}`)),
        h('div', { class: 'cb' }, h('span', { class: 'k' }, '最初から'), h('span', { class: 'num' }, rows.length > 1 ? signed(last.score - first.score, sc) : '—'),
          h('span', { class: 'k' }, `${rows.length}回分`))),
      rows.length > 1 ? sparkline(rows) : null,
      pastList(`progress:${ex.id}`, recent.map((r, i) => {
        const prev = rows[rows.length - 1 - i - 1];
        return h('a', { href: `#/history/${r.workoutId}` },
          h('span', {}, formatDateAuto(r.date), r === best ? h('span', { class: 'tag-mini accent', style: { marginLeft: '6px' } }, 'ベスト') : null),
          h('span', { class: 'num' }, `${formatSet(ex.recordType, r.set)} → ${f(r.score)}${prev ? `(${signed(r.score - prev.score, sc)})` : ''}`));
      })),
    ] : h('p', { class: 'hint' }, 'まだ記録がありません。トレーニングで完了したセットから出します。');
}

function signed(d, sc) {
  const v = Number(d.toFixed(sc.digits));
  if (v === 0) return '±0';
  return `${v > 0 ? '+' : '−'}${fmt(Math.abs(v), sc.digits)}${sc.unit}`;
}

/** 練習ごとのベストを結んだ小さな折れ線(複数の指標を重ねるグラフは段階2) */
function sparkline(rows, what = 'ベスト') {
  const W = 320, H = 64, P = 6;
  const pts = rows; // 全期間(0.58.0。前は直近20回だけだった)
  const vals = pts.map((r) => r.score);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const xy = pts.map((r, i) => [P + (i * (W - 2 * P)) / Math.max(1, pts.length - 1), H - P - ((r.score - min) / span) * (H - 2 * P)]);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${pts.length}回分の${what}の推移`);
  svg.innerHTML = `<polyline points="${xy.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`
    + (pts.length <= 40 ? xy.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="var(--accent)"/>`).join('') : ''); // 点が多いと潰れるので線だけ
  return svg;
}
