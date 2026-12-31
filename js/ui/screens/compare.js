// 指標:推移を重ねて見る(系統A・Bの2つまで)と、練習タイムの系統の一覧
import { h, icon, toast, formatDateAuto } from '../dom.js';
import { openOverlay, actionSheet } from '../components/overlay.js';
import { overlayChart, lineSwatch } from '../components/overlayChart.js';
import {
  getSettings, saveSettings, listSeries, getSeriesProgress, getSeriesSummary, saveSeries, getExerciseMap,
  seriesUsage, mergeSeries, deleteSeriesWithTimes, listSeriesSessions,
  listExerciseIdsWithRecords, getExerciseProgress, listTrials, listBodyweights, listGoals, localDate, getSwimWeekly, listAllIntakes, listGymVolumes,
} from '../../db/repo.js';
import { fmt, formatSeconds, trialStats, daysBetween } from '../../domain/calc.js';
import { toShape, toRate, changeOf, conditionsText, SERIES_COLORS, eventKey, eventName, seriesShortName, seriesAutoName, normalizeConditions } from '../../domain/swim.js';
import { dailyIntakes, weeklyProtein, MIN_WEEK_DAYS } from '../../domain/nutrition.js';
import { weeklyVolume } from '../../domain/gymVolume.js';
import { viewOf, sameView, viewName } from '../../domain/overlayViews.js';
import { openReorder } from '../components/reorder.js';
import { fmtGoalValue } from '../goalFormat.js';

export const MAX_LINES = 2;
const OTHER_COLORS = ['#FF8A4C', '#3DDC97', '#E58BF0', '#F5C542', '#5AB4FF', '#A3E635'];
const MODES = [
  { key: 'shape', label: '推移の形', note: '各系統の最初の値を0、期間内の最も良い値を100として並べます。どれが先に伸びたかを見る表示です。伸び幅は下の一覧で確かめます。' },
  { key: 'rate', label: '改善率', note: '期間の最初の値からの改善率(%)です。タイムは縮むほど、重さは増えるほどプラス。伸び幅の大小を比べる表示です。' },
  { key: 'real', label: '実数', note: '系統A は左の目盛り、系統B は右の目盛りで、記録の値のまま表示します。どちらも上ほど良い値です(タイムは上ほど速い)。' },
];
const RANGES = [[90, '3か月'], [180, '6か月'], [365, '1年'], [0, 'すべて']];
const keyOf = (it) => `${it.type}:${it.id ?? ''}`;
/** スイム練習の量:[id, 名前, 説明, 単位] */
const SWIM_WEEK = [
  ['distance', '総距離(週ごと)', 'スイム練習の総距離の週の合計', 'm'],
  ['ao', 'AO の距離(週ごと)', 'AO(全力)で泳いだ距離の週の合計', 'm(AO)'],
  ['aosec', 'AO の秒数(週ごと)', 'AO(全力)で泳いだ秒数の週の合計', '秒(AO)'],
];

/** ジムの総挙上重量(0.85.0)。途中の今週は、急に減ったように見えるので入れない */
const GYM_NAME = '総挙上重量(週ごと)';
const GYM_SUB = 'ジムの全種目の「重さ×回数」の週の合計。今週は終わってから出す。練習量なので、多いほど良いとは限らない';
const gymWeeks = async () => weeklyVolume(await listGymVolumes(), localDate()).filter((w) => !w.current).map(({ date, value }) => ({ date, value }));

const PROTEIN_NAME = 'たんぱく質(週の平均)';
const PROTEIN_SUB = `1日の量。記録が${MIN_WEEK_DAYS}日以上ある週だけ`;

/* ---------- 候補と、その値の読み込み ---------- */

const G_EVENT = '練習タイム:距離・泳法でまとめる';
const G_SERIES = '練習タイム:条件ごと';
const G_EX = '種目';

/** 選べるものの一覧。種目は、指標の「種目の推移」に入れたものだけ(0.65.0 依頼者)。今選んでいる種目は、外したあとも出す */
async function candidates(ov) {
  const exMap = await getExerciseMap();
  const out = [];
  const series = await listSeries();
  // 距離+泳法でまとめた候補(プール・計測などの違う系統を色分けしてまとめて出す)
  const events = new Map();
  for (const s of series) {
    const k = eventKey(s.conditions);
    if (!events.has(k)) events.set(k, { conditions: s.conditions, n: 0 });
    events.get(k).n++;
  }
  const evOrder = [...events].sort(([, a], [, b]) => {
    const x = normalizeConditions(a.conditions), y = normalizeConditions(b.conditions);
    return x.distance - y.distance || x.stroke.localeCompare(y.stroke);
  });
  for (const [k, e] of evOrder) out.push({ type: 'event', id: k, name: eventName(e.conditions), sub: `${e.n}つの条件をまとめて(プール・計測などの違いは色分け)`, group: G_EVENT });
  const evIndex = new Map(evOrder.map(([k], i) => [k, i])); // 条件ごとの系統も、上のまとまりと同じ順に
  for (const s of [...series].sort((a, b) => evIndex.get(eventKey(a.conditions)) - evIndex.get(eventKey(b.conditions)))) out.push({ type: 'series', id: s.id, name: s.name, sub: conditionsText(s.conditions), group: G_SERIES });
  const recorded = new Set(await listExerciseIdsWithRecords());
  const tracked = (await getSettings()).trackedExercises || [];
  const chosen = ov.items.filter((it) => it.type === 'exercise').map((it) => it.id);
  for (const id of new Set([...tracked, ...chosen])) {
    if (!recorded.has(id)) continue;
    const ex = exMap.get(id);
    if (ex && ex.recordType !== 'trials') out.push({ type: 'exercise', id, name: ex.name, sub: scoreLabel(ex.recordType), group: G_EX });
  }
  for (const ex of [...exMap.values()].filter((e) => e.recordType === 'trials')) {
    if ((await listTrials(ex.id)).length) out.push({ type: 'trial', id: ex.id, name: ex.name, sub: '試技の最高', group: '試技' });
  }
  // スイム練習の量(週ごとの合計)
  for (const [id, name, sub] of SWIM_WEEK) {
    if ((await getSwimWeekly(id)).length) out.push({ type: 'swimweek', id, name, sub, group: 'スイム練習の量(週ごと)' });
  }
  if ((await gymWeeks()).length) out.push({ type: 'gymweek', id: 'volume', name: GYM_NAME, sub: GYM_SUB, group: 'ジムの練習量(週ごと)' });
  if ((await listBodyweights()).length) out.push({ type: 'bodyweight', id: null, name: '体重', sub: '', group: '体重' });
  // たんぱく質(0.78.0)。1日ごとは上下が大きいので週の平均で。クレアチンは毎日飲むと横ばいの線になるだけなので出さない
  if ((await listAllIntakes()).some((r) => r.kind !== 'creatine')) out.push({ type: 'nutrition', id: 'protein', name: PROTEIN_NAME, sub: PROTEIN_SUB, group: '栄養' });
  for (const g of await listGoals()) out.push({ type: 'goal', id: g.id, name: `目標:${g.title}`, sub: '目標値の履歴(実数の表示で出します)', group: '目標' });
  return out;
}

function scoreLabel(rt) {
  return { weight_reps: '推定1RM', bw_plus: '推定1RM(体重+加重)', bw_minus: '推定1RM(体重−アシスト)', reps: '最多回数', time: '最長(秒)', weight_time: '最大の重さ', height_reps: '最高の台', contacts: '最多の接地回数', distance_band: '最長(m)' }[rt] || 'ベスト';
}
function scoreUnit(rt) {
  return { reps: '回', time: '秒(時間)', height_reps: 'cm', contacts: '回', distance_band: 'm' }[rt] || 'kg';
}

/** 1つの項目の値を読む → { name, sub, unit, better, color, points:[{date,value}], step }
 * color は練習タイムの系統なら系統の色、それ以外は呼び出し側が渡す(重ねた系統と色がかぶらないように) */
async function load(item, rep, color, exMap, seriesMap, goals) {
  if (item.type === 'event') {
    // 同じ距離・泳法のすべての系統。長水路は実線、短水路は破線、色は系統ごと
    const list = [...seriesMap.values()].filter((s) => eventKey(s.conditions) === item.id);
    if (!list.length) return null;
    const title = eventName(list[0].conditions);
    return Promise.all(list.map(async (s) => ({
      name: seriesShortName(s.conditions), group: title, sub: '', unit: '秒', better: 'lower', color: s.color,
      dash: normalizeConditions(s.conditions).pool === 'long' ? 'solid' : 'dash',
      points: await getSeriesProgress(s.id, rep), subKey: s.id,
    })));
  }
  if (item.type === 'series') {
    const s = seriesMap.get(item.id);
    if (!s) return null;
    return { name: s.name, sub: conditionsText(s.conditions), unit: '秒', better: 'lower', color: s.color, dash: 'solid', points: await getSeriesProgress(s.id, rep) };
  }
  if (item.type === 'exercise') {
    const ex = exMap.get(item.id);
    if (!ex) return null;
    const pts = (await getExerciseProgress(ex.id)).map((p) => ({ date: p.date, value: p.score }));
    return { name: ex.name, sub: scoreLabel(ex.recordType), unit: scoreUnit(ex.recordType), better: 'higher', color, dash: 'dash', points: pts };
  }
  if (item.type === 'trial') {
    const ex = exMap.get(item.id);
    if (!ex) return null;
    const pts = (await listTrials(ex.id)).map((t) => ({ date: t.date, value: trialStats(t.attempts).best })).filter((p) => p.value != null).reverse();
    return { name: ex.name, sub: '試技の最高', unit: ex.unit || 'cm', better: 'higher', color, dash: 'dot', points: pts };
  }
  if (item.type === 'swimweek') {
    const def = SWIM_WEEK.find(([id]) => id === item.id);
    if (!def) return null;
    return { name: def[1], sub: def[2], unit: def[3], better: 'higher', color, dash: 'dash', points: await getSwimWeekly(item.id) };
  }
  if (item.type === 'gymweek') {
    return { name: GYM_NAME, sub: GYM_SUB, unit: 'kg', better: 'higher', color, dash: 'dash', points: await gymWeeks() };
  }
  if (item.type === 'bodyweight') {
    return { name: '体重', sub: '', unit: 'kg', better: 'higher', color, dash: 'dot', points: (await listBodyweights()).map((b) => ({ date: b.date, value: b.kg })) };
  }
  if (item.type === 'nutrition') {
    return { name: PROTEIN_NAME, sub: PROTEIN_SUB, unit: 'g', better: 'higher', color, dash: 'dash', points: weeklyProtein(dailyIntakes(await listAllIntakes()), localDate(), MIN_WEEK_DAYS) };
  }
  if (item.type === 'goal') {
    const g = goals.find((x) => x.id === item.id);
    if (!g) return null;
    const pts = (g.targets || [{ value: g.target, setOn: localDate() }]).filter((t) => t.value != null && t.setOn).map((t) => ({ date: t.setOn, value: t.value }));
    return { name: `目標:${g.title}`, sub: '目標値の履歴', unit: g.unit || '', better: g.direction === 'lower' ? 'lower' : 'higher', color: 'var(--text-2)', step: true, points: pts };
  }
  return null;
}

/** タップで出す本当の値(タイムは 1:02.34秒、ほかは 72.5kg など) */
function valueText(v, unit) {
  if (v == null) return '—';
  if (unit === '秒') return `${formatSeconds(v)}秒`;
  return `${fmt(v, 2)}${unit || ''}`;
}

/* ---------- 重ねるグラフの欄 ---------- */

/** 重ねる枠:A と B の2つ。実数の表示では A=左の目盛り、B=右の目盛り */
const SLOTS = [
  { name: 'A', side: 'left', sideLabel: '左の目盛り' },
  { name: 'B', side: 'right', sideLabel: '右の目盛り' },
];

/**
 * パターン(0.77.0、依頼者の依頼):系統A・Bと表示のしかたの組み合わせを名前を付けて保存し、ボタンで切り替える。
 * 切り替えたあとに表示を変えても、保存した形は変わらない(「上書き」「新しく保存」「元に戻す」を出す。依頼者が案Aを選んだ)
 */
function viewsBar({ settings, ov, autoName, rerender }) {
  const views = settings.overlayViews || [];
  const active = views.find((v) => v.id === settings.overlayViewId) || null;
  const changed = active && !sameView(active.view, ov);
  if (!views.length && !ov.items.length) return null;
  const write = async (patch) => { await saveSettings(patch); rerender(); };
  // 一覧は押したときに読み直す(同期で届いたパターンを消さないように)
  const fresh = async () => (await getSettings()).overlayViews || [];
  const show = (v) => write({ overlay: { ...ov, ...viewOf(v.view) }, overlayViewId: v.id });
  const askName = (cur) => (prompt('パターンの名前', cur) || '').trim();

  async function saveNew() {
    const list = await fresh();
    const twin = list.find((v) => sameView(v.view, ov));
    if (twin) {
      toast(`今の表示は「${twin.name}」と同じです。系統や表示方法を変えてから保存してください`);
      if (twin !== active) await write({ overlayViewId: twin.id });
      return;
    }
    const name = askName(autoName);
    if (!name) return;
    const v = { id: crypto.randomUUID(), name, view: viewOf(ov) };
    await write({ overlayViews: [...list, v], overlayViewId: v.id });
    toast(`「${name}」を保存しました`);
  }
  async function update(patch, done) {
    await write({ overlayViews: (await fresh()).map((v) => (v.id === active.id ? { ...v, ...patch } : v)) });
    toast(done);
  }
  async function rename() {
    const name = askName(active.name);
    if (name && name !== active.name) await update({ name }, '名前を変えました');
  }
  const manage = () => openReorder({
    title: 'パターンの並べ替え・削除',
    rows: views.map((v) => ({ key: v.id, label: v.name, sub: MODES.find((x) => x.key === v.view.mode)?.label })),
    deletable: true, deleteWhat: 'パターン', deleteNote: '記録は消えません。',
    onDone: async (ids, removed) => {
      const list = await fresh();
      const keep = [...ids.map((id) => list.find((v) => v.id === id)).filter(Boolean), ...list.filter((v) => !ids.includes(v.id) && !removed.includes(v.id))];
      await write({ overlayViews: keep, ...(removed.includes(settings.overlayViewId) ? { overlayViewId: null } : {}) });
      toast(removed.length ? `${removed.length}件を削除し、並び順を保存しました` : '並び順を保存しました');
    },
  });

  const chips = h('div', { class: 'chips view-chips', role: 'group', 'aria-label': '保存したパターン' },
    views.map((v) => {
      const on = v === active;
      return h('button', {
        type: 'button', class: 'chip', 'aria-pressed': String(on), 'aria-label': on ? `${v.name}(押すと名前を変える)` : v.name,
        onclick: () => (on ? rename() : show(v)),
      }, h('span', { class: 'view-name' }, v.name), on ? icon('edit', 14) : null);
    }),
    ov.items.length ? h('button', { type: 'button', class: 'chip view-add', onclick: saveNew }, views.length ? '+ 保存' : '+ 今の表示をパターンとして保存') : null);
  // 描き直すと左端に戻るので、選んでいるパターンが見える位置に
  requestAnimationFrame(() => {
    const el = chips.querySelector('[aria-pressed="true"]');
    if (el) chips.scrollLeft = el.offsetLeft - chips.offsetLeft - (chips.clientWidth - el.offsetWidth) / 2;
  });
  return h('div', { class: 'views' },
    h('div', { class: 'views-row' }, chips,
      views.length ? h('button', { type: 'button', class: 'link-btn sort-btn', 'aria-label': 'パターンの並べ替え・削除', onclick: manage }, icon('grip', 20)) : null),
    changed ? h('div', { class: 'views-changed', role: 'group', 'aria-label': `「${active.name}」から変更中` },
      h('span', { class: 'hint' }, `「${active.name}」から変更中(保存した形は変わりません)`),
      h('div', { class: 'views-btns' },
        h('button', { type: 'button', class: 'btn btn-ghost', disabled: !ov.items.length, onclick: () => update({ view: viewOf(ov) }, `「${active.name}」を上書きしました`) }, '上書き'),
        h('button', { type: 'button', class: 'btn btn-ghost', disabled: !ov.items.length, onclick: saveNew }, '新しく保存'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => show(active) }, '元に戻す'))) : null);
}

export async function compareSection(rerender, { title = true } = {}) {
  const settings = await getSettings();
  const ov = { items: [], mode: 'shape', range: 180, rep: 'best', hidden: [], connect: true, ...(settings.overlay || {}) };
  // 前の版(最大5つ)で選んでいた分は、最初の2つを A・B に
  ov.items = (ov.items || []).slice(0, MAX_LINES);
  const save = async (patch) => { await saveSettings({ overlay: { ...ov, ...patch } }); rerender(); };
  const exMap = await getExerciseMap();
  const seriesMap = new Map((await listSeries()).map((s) => [s.id, s]));
  const goals = await listGoals();
  const today = localDate();

  // 練習タイムの系統は自分の色。ほかの項目は、選んだ系統の色と重ならない色を順に使う
  const used = new Set(ov.items.filter((it) => it.type === 'series').map((it) => seriesMap.get(it.id)?.color).filter(Boolean));
  const free = [...OTHER_COLORS, ...SERIES_COLORS].filter((c, i, a) => !used.has(c) && a.indexOf(c) === i);
  let fi = 0;
  const colors = ov.items.map((it) => (it.type === 'series' ? null : free[fi++ % free.length]));
  const loaded = (await Promise.all(ov.items.map((it, i) => load(it, ov.rep, colors[i], exMap, seriesMap, goals))))
    .flatMap((d, i) => {
      if (!d) return [];
      const base = keyOf(ov.items[i]);
      return (Array.isArray(d) ? d : [d]).map((x) => ({ ...x, key: x.subKey ? `${base}/${x.subKey}` : base, item: ov.items[i], slot: i }));
    });
  // 同じ色の線が2本にならないように(系統の色がかぶったら、空いている色に替える)
  const seen = new Set();
  const palette = [...SERIES_COLORS, ...OTHER_COLORS];
  for (const d of loaded) {
    if (!d.color || d.color.startsWith('var(')) continue;
    if (seen.has(d.color)) d.color = palette.find((c) => !seen.has(c)) || d.color;
    seen.add(d.color);
  }

  // パターンの名前の案(例「25m 自由形 × 懸垂(加重)」)
  const autoName = viewName(ov.items.map((it, i) => {
    const d = loaded.find((x) => x.slot === i);
    const long = d ? d.group || d.name : '記録なし';
    const short = it.type === 'series' && seriesMap.has(it.id) ? eventName(seriesMap.get(it.id).conditions) : long.replace(/\((週ごと|週の平均)\)$/, '');
    return { short, long };
  }));

  // 期間で絞り、表示方法に合わせて値を直す
  const inRange = (p) => !ov.range || daysBetween(p.date, today) <= ov.range;
  const notes = [];
  const lines = [];
  const legend = loaded.map((d) => {
    const pts = d.points.filter(inRange);
    const visible = !ov.hidden.includes(d.key);
    const change = d.step ? null : changeOf(pts, d.better);
    let chartPts = null, axis = 'left', invert = false;
    if (ov.mode === 'real') {
      // A は左、B は右の目盛り。単位が同じでも分ける(25m と 100m のように値の大きさが違うと、片方が上か下に寄って読めないため)
      // どちらの目盛りも「上ほど良い」(タイムなど、低いほど良いものは上下を逆に)
      axis = SLOTS[d.slot].side;
      invert = d.better === 'lower';
      chartPts = pts.map((p) => ({ date: p.date, y: p.value, text: valueText(p.value, d.unit) }));
    } else if (d.step) {
      if (visible) notes.push(`${d.name} は「実数」の表示で出します。`);
    } else {
      // タップしたときは本当の値(改善率の表示では、改善率も)
      chartPts = (ov.mode === 'shape' ? toShape(pts, d.better) : toRate(pts, d.better)).map((p) => ({
        date: p.date, y: p.y, text: valueText(p.value, d.unit) + (ov.mode === 'rate' ? `(${p.y > 0 ? '+' : p.y < 0 ? '−' : '±'}${fmt(Math.abs(p.y), 1)}%)` : ''),
      }));
    }
    if (visible && chartPts) lines.push({ ...d, points: chartPts, axis, invert, pointsOnly: !d.step && !ov.connect });
    return { d, pts, visible, change };
  });

  if (loaded.some((d) => d.item.type === 'nutrition')) {
    notes.push(`たんぱく質は「多いほど良い」ではなく、足りているかを見る値です。${ov.mode === 'real' ? '' : '「実数」で見てください。'}効果は数週間から数か月遅れて出ます。`);
  }

  // 実数の目盛り:単位と、線の色(線が1色ならその色。まとめた系統など何色もあれば白)
  const realAxis = (slot) => {
    const ls = lines.filter((l) => l.slot === slot);
    if (!ls.length) return null;
    const unit = ls[0].unit || '';
    const cs = [...new Set(ls.map((l) => l.color))];
    return {
      label: `${SLOTS[slot].name} ${unit}`.trim(),
      color: cs.length === 1 && !cs[0].startsWith('var(') ? cs[0] : 'var(--text)',
      format: (v) => (unit === '秒' ? formatSeconds(v) : fmt(v, 1)),
    };
  };
  const axes = ov.mode === 'real'
    ? { left: realAxis(0) || { label: '', format: (v) => fmt(v, 1) }, right: realAxis(1) }
    : { left: { label: ov.mode === 'shape' ? '' : '%', format: (v) => (ov.mode === 'shape' ? fmt(v, 0) : `${fmt(v, 1)}`) }, right: null };

  const changeText = (c, d) => {
    if (!c) return '—';
    if (d.unit === '秒') return `${c.diff > 0 ? '+' : c.diff < 0 ? '−' : '±'}${formatSeconds(Math.abs(c.diff))}秒`;
    return c.rate == null ? '—' : `${c.rate > 0 ? '+' : c.rate < 0 ? '−' : '±'}${fmt(Math.abs(c.rate), 1)}%`;
  };

  const seg = (opts, cur, onPick, label) => h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    opts.map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === k), onclick: () => onPick(k) }, l)));

  // 凡例の1行(押すと表示・非表示)
  const legendRow = ({ d, visible, change, pts }) => h('li', {},
    h('button', {
      type: 'button', class: 'legend-row', 'aria-pressed': String(visible),
      onclick: () => save({ hidden: visible ? [...ov.hidden, d.key] : ov.hidden.filter((k) => k !== d.key) }),
    },
    h('span', { class: 'legend-check', 'aria-hidden': 'true' }, visible ? icon('check', 14, 3) : null),
    lineSwatch({ color: d.color, dash: d.dash, step: d.step, pointsOnly: !d.step && (!ov.connect || pts.length < 2) }),
    h('span', { class: 'info' }, h('span', { class: 'name' }, d.name), h('span', { class: 'sub' }, [d.sub, d.step ? '' : `${pts.length}${['swimweek', 'gymweek', 'nutrition'].includes(d.item.type) ? '週分' : '回分'}`].filter(Boolean).join(' · '))),
    h('span', { class: 'num delta' }, d.step ? '' : changeText(change, d))));

  // 枠(A・B)ごとに:見出し(枠の名前・目盛りの側・選ぶ/外す)と、その線の凡例
  const remove = (slot) => save({ items: ov.items.filter((_, i) => i !== slot), hidden: [] });
  const slotBlock = (slot) => {
    const S = SLOTS[slot];
    const item = ov.items[slot];
    const rows = legend.filter((x) => x.d.slot === slot);
    const head = h('li', { class: 'slot-head' },
      h('span', { class: 'slot-badge', 'aria-hidden': 'true' }, S.name),
      h('span', { class: 'slot-title' },
        h('span', {}, `系統${S.name}`),
        h('span', { class: 'label' }, [
          ov.mode === 'real' ? S.sideLabel : '',
          rows.some((x) => x.d.group) ? `押すと表示・非表示${ov.connect ? '(実線=長水路、破線=短水路)' : ''}` : '',
        ].filter(Boolean).join(' · ') || null)),
      item ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => remove(slot), 'aria-label': `系統${S.name}を外す` }, '外す') : null,
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => chooseItem(ov, slot, save) }, item ? '変える' : '選ぶ'));
    if (item && !rows.length) return [head, h('li', { class: 'hint' }, '選んだ記録が見つかりません。「変える」で選び直してください。')];
    if (!item && slot === 1 && ov.items.length) return [head, h('li', { class: 'hint' }, '2つ目を選ぶと、重ねて見られます。')];
    return [head, ...(rows[0]?.d.group ? [h('li', { class: 'legend-group' }, h('span', {}, rows[0].d.group))] : []), ...rows.map(legendRow)];
  };

  return h('section', { class: 'card compare-card', 'aria-label': '推移を重ねて見る' },
    h('div', { class: 'trial-head' },
      title ? h('h2', {}, '推移を重ねて見る') : null,
      title ? h('span', { class: 'label' }, `${ov.items.length} / ${MAX_LINES} 系統`) : null),
    viewsBar({ settings, ov, autoName, rerender }),
    seg(MODES.map((m) => [m.key, m.label]), ov.mode, (k) => save({ mode: k }), '表示方法'),
    h('p', { class: 'hint' }, MODES.find((m) => m.key === ov.mode).note, loaded.length ? ' グラフを押すと、近い点の日付と値が出ます(指でなぞると点が移ります)。' : ''),
    loaded.length ? overlayChart({ lines, axes, zeroLine: ov.mode === 'rate', label: `${loaded.map((d) => d.name).join('、')}の推移` })
      : h('p', { class: 'empty', style: { padding: '24px 8px' } }, '下の「系統A」「系統B」で、練習タイムの系統・種目・試技・体重・栄養・目標を2つまで選んでください。'),
    notes.length ? h('p', { class: 'hint' }, notes.join(' ')) : null,
    seg(RANGES, ov.range, (k) => save({ range: k }), '期間'),
    loaded.some((d) => d.item.type === 'series' || d.item.type === 'event')
      ? h('div', { class: 'rep-row' }, h('span', { class: 'label' }, '1回の練習の代表値'),
        seg([['best', '最高'], ['average', '有効な本数の平均']], ov.rep, (k) => save({ rep: k }), '代表値'))
      : null,
    // 線の有無は選べる(0.73.0 依頼者。前は記録の間隔が平均20日以上だと、自動で点だけにしていて、線が出ない理由が分からなかった)
    loaded.length ? h('label', { class: 'switch-row' },
      h('span', {}, '点を線でつなぐ'),
      h('span', { class: 'switch' },
        h('input', { type: 'checkbox', checked: ov.connect, onchange: (e) => save({ connect: e.target.checked }) }),
        h('span', {}))) : null,
    h('ul', { class: 'legend' }, [...slotBlock(0), ...slotBlock(1)]),
    ov.items.length === 2
      ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => save({ items: [ov.items[1], ov.items[0]], hidden: [] }) },
        icon('sort', 18, 2.4), ov.mode === 'real' ? 'A と B(左右の目盛り)を入れ替える' : 'A と B を入れ替える')
      : null,
    h('p', { class: 'caution' }, '同時に伸びていても因果とは限りません。期分けや技術練習の記録と合わせて判断してください。',
      ov.mode === 'real' && ov.items.length === 2 ? ' 左右の目盛りはそれぞれの値に合わせて決まるので、線の傾きや交わる点は比べられません。' : '',
      ov.mode === 'real' && ov.items.length === 2 && !ov.items.some((it) => it.type === 'nutrition') ? '伸びの大きさは「改善率」で比べてください。' : ''));
}

/** 枠(A・B)に入れる系統を1つ選ぶ。もう一方の枠のものを選ぶと、A と B を入れ替える */
async function chooseItem(ov, slot, save) {
  const list = await candidates(ov);
  let seriesOpen = (await getSettings()).overlaySeriesOpen === true; // 「条件ごと」は数が多いので、ふだんはたたむ(開いた状態は覚える)
  const S = SLOTS[slot];
  const other = 1 - slot;
  const cur = ov.items[slot] ? keyOf(ov.items[slot]) : null;
  const otherKey = ov.items[other] ? keyOf(ov.items[other]) : null;
  openOverlay({
    title: `系統${S.name}を選ぶ`,
    subtitle: `実数の表示では${S.sideLabel}で読みます`,
    render(api) {
      const pick = (c) => {
        const k = keyOf(c);
        const it = { type: c.type, id: c.id };
        let items = [...ov.items];
        if (k === otherKey) items = [ov.items[1], ov.items[0]].filter(Boolean);
        else if (slot < items.length) items[slot] = it;
        else items.push(it); // B が空のときの A、または B
        api.close();
        save({ items: items.slice(0, MAX_LINES), hidden: [] });
      };
      const groups = [...new Set(list.map((c) => c.group))];
      if (!groups.includes(G_EX)) groups.splice(groups.filter((g) => g === G_EVENT || g === G_SERIES).length, 0, G_EX); // 種目が1つもなくても、出し方の案内を出す
      const head = (g, rows, ul) => {
        if (g !== G_SERIES) {
          return [h('h3', { class: 'month-head' }, g),
            g === G_EX ? h('p', { class: 'hint pick-hint' }, '指標の「種目の推移」に入れた種目のうち、記録のあるものが出ます。') : null];
        }
        const inside = rows.some((c) => keyOf(c) === cur);
        const ic = h('span', { class: 'fold-icon', 'aria-hidden': 'true' });
        const btn = h('button', { type: 'button', class: 'fold-head pick-fold', onclick: () => {
          seriesOpen = !seriesOpen;
          show();
          saveSettings({ overlaySeriesOpen: seriesOpen });
        } }, h('h3', {}, g), h('span', { class: 'fold-sum' }, `${rows.length}系統${inside ? ' · 選択中あり' : ''}`), ic);
        const show = () => {
          ul.hidden = !seriesOpen;
          ic.replaceChildren(icon(seriesOpen ? 'up' : 'down', 20));
          btn.setAttribute('aria-expanded', String(seriesOpen));
        };
        show();
        return [btn];
      };
      return h('div', {},
        ...groups.flatMap((g) => {
          const rows = list.filter((c) => c.group === g);
          const ul = h('ul', { class: 'ex-list' }, rows.map((c) => {
            const k = keyOf(c);
            const on = k === cur;
            const inOther = k === otherKey;
            const tap = () => (on ? api.close() : pick(c)); // 名前のところも、右の + も同じ動き
            return h('li', { class: `ex-item${on ? ' selected' : ''}` },
              h('button', { class: 'info', type: 'button', onclick: tap },
                h('span', { class: 'name' }, c.name),
                h('span', { class: 'meta' }, [c.sub, inOther ? `系統${SLOTS[other].name}に選んでいます(押すと入れ替え)` : ''].filter(Boolean).join(' · ') || null)),
              h('button', { class: 'check-btn', type: 'button', 'aria-pressed': String(on), 'aria-label': `${c.name}を系統${S.name}に選ぶ`, onclick: tap }, on ? icon('check', 18, 2.8) : inOther ? h('span', { class: 'slot-badge' }, SLOTS[other].name) : icon('plus', 18, 2.8)));
          }));
          return [...head(g, rows, ul), rows.length ? ul : null];
        }),
        list.length ? null : h('p', { class: 'empty' }, 'まだ選べる記録がありません。'));
    },
  });
}

/* ---------- 練習タイムの系統の一覧(名前と色を変える) ---------- */

/*
 * 0.62.0(2026-12-22 依頼者「23もあって何が何だかわからない」):距離+泳法でまとめ、見出しを押すと中の系統が出る。
 * 整理の候補 = 1回しか入れていない、または1年以上入れていない系統。大会公式は回数が少ないのが普通なので候補にしない。
 * 開いた見出しと絞り込みは、アプリを開いている間だけ覚える
 */
const STALE_DAYS = 365;
const openEvents = new Set();
let onlyTidy = false;

function tidyReasons(s, sum, today) {
  if (normalizeConditions(s.conditions).timing === 'official') return [];
  return [
    sum.sessionCount <= 1 ? `${sum.sessionCount}回だけ` : null,
    sum.lastDate && daysBetween(sum.lastDate, today) > STALE_DAYS ? '1年以上なし' : null,
  ].filter(Boolean);
}

export async function seriesSection(rerender) {
  const series = await listSeries();
  if (!series.length) return h('p', { class: 'empty', style: { padding: '8px 4px' } }, 'スイム練習やタイム記録でタイムを入れると、条件ごとに系統ができます。');
  const today = localDate();
  const rows = await Promise.all(series.map(async (s) => {
    const sum = await getSeriesSummary(s.id);
    return { s, sum, tidy: tidyReasons(s, sum, today) };
  }));
  const tidyCount = rows.filter((r) => r.tidy.length).length;
  if (!tidyCount) onlyTidy = false;

  // 距離の短い順、同じ距離は泳法の名前順。中は最後に入れた日の新しい順
  const groups = new Map();
  for (const r of rows) {
    const k = eventKey(r.s.conditions);
    if (!groups.has(k)) groups.set(k, { key: k, name: eventName(r.s.conditions), distance: normalizeConditions(r.s.conditions).distance, rows: [] });
    groups.get(k).rows.push(r);
  }
  const sorted = [...groups.values()].sort((x, y) => x.distance - y.distance || x.name.localeCompare(y.name, 'ja'));
  for (const g of sorted) g.rows.sort((x, y) => y.sum.lastDate.localeCompare(x.sum.lastDate));

  const root = h('div', { class: 'stack' });
  const seriesRow = ({ s, sum, tidy }) => {
    const short = seriesShortName(s.conditions);
    const renamed = s.name !== seriesAutoName(s.conditions); // 自分で付けた名前はそのまま出し、条件を下に添える
    return h('button', {
      type: 'button', class: 'goal-row series-row', onclick: () => editSeries(s, rerender),
      'aria-label': `${s.name} を開く(名前・色・記録の一覧・まとめる・削除)`,
    },
    h('span', { class: 'series-dot', style: { background: s.color } }),
    h('div', { class: 'info' },
      h('span', { class: 'title' }, renamed ? s.name : short),
      renamed ? h('span', { class: 'sub' }, short) : null,
      h('span', { class: 'sub' }, `${sum.timeCount}本(${sum.sessionCount}回)${sum.lastDate ? ` · 最後 ${formatDateAuto(sum.lastDate)}` : ''}`),
      tidy.length ? h('span', { class: 'series-tags' }, tidy.map((t) => h('span', { class: 'tag-mini' }, t))) : null),
    h('div', { class: 'right' },
      h('span', { class: 'k' }, 'ベスト'),
      h('span', { class: 'num' }, sum.best ? formatSeconds(sum.best.value) : '—')));
  };
  function draw() {
    root.replaceChildren(...[
      tidyCount ? h('div', { class: 'chips series-filter', 'aria-label': '系統の絞り込み' },
        [[false, `すべて ${rows.length}`], [true, `整理の候補 ${tidyCount}`]].map(([v, label]) => h('button', {
          type: 'button', class: 'chip', 'aria-pressed': String(onlyTidy === v), onclick: () => { onlyTidy = v; draw(); },
        }, label))) : null,
      onlyTidy ? h('p', { class: 'hint' }, '1回だけ、または1年以上入れていない系統です(大会公式は除く)。押すと中の記録を確かめてから、まとめる・削除ができます。') : null,
      ...sorted.map((g) => {
        const list = onlyTidy ? g.rows.filter((r) => r.tidy.length) : g.rows;
        if (!list.length) return null;
        const open = onlyTidy || openEvents.has(g.key); // 候補だけを見るときは、はじめから開いておく
        return h('div', { class: 'series-group' },
          onlyTidy ? h('div', { class: 'series-event' }, h('span', { class: 'name' }, g.name), h('span', { class: 'fold-sum' }, `${list.length}系統`))
            : h('button', {
              type: 'button', class: 'series-event', 'aria-expanded': String(open),
              onclick: () => { if (open) openEvents.delete(g.key); else openEvents.add(g.key); draw(); },
            }, h('span', { class: 'name' }, g.name), h('span', { class: 'fold-sum' }, `${list.length}系統`), icon(open ? 'up' : 'down', 18)),
          open ? h('div', { class: 'series-list' }, list.map(seriesRow)) : null);
      }),
    ].filter(Boolean));
  }
  draw();
  return root;
}

async function editSeries(s, rerender) {
  const usage = await seriesUsage(s.id);
  const sessions = await listSeriesSessions(s.id);
  openOverlay({
    title: 'タイム系統の管理',
    subtitle: conditionsText(s.conditions),
    render(api) {
      let color = s.color;
      const nameIn = h('input', { id: 'series-name', class: 'input', value: s.name });
      const sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': '色' });
      const drawSw = () => sw.replaceChildren(...SERIES_COLORS.map((c) => h('button', {
        type: 'button', class: 'swatch', role: 'radio', 'aria-checked': String(c === color), 'aria-label': c, style: { background: c },
        onclick: () => { color = c; drawSw(); },
      })));
      drawSw();
      return h('form', {
        class: 'form', novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          const name = nameIn.value.trim();
          if (!name) { toast('名前を入れてください'); return; }
          await saveSeries({ ...s, name, color });
          toast('保存しました'); api.close(); rerender();
        },
      },
      h('div', { class: 'field' }, h('label', { for: 'series-name' }, '表示名(例:ホーム25m)'), nameIn),
      h('div', { class: 'field' }, h('span', { class: 'label' }, '色'), sw),
      h('p', { class: 'hint' }, '条件は変えられません。条件が違うタイムは別の系統になります。'),
      h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, '保存'),
      h('div', { class: 'series-tools' },
        h('p', { class: 'hint' }, `この系統のタイム:${usage.times}本${sessions.length ? `(${sessions.length}回の記録)` : ''}${usage.goals.length ? ` · 目標「${usage.goals.join('」「')}」で使用中` : ''}`),
        sessions.length ? h('div', { class: 'series-sessions', 'aria-label': 'この系統のタイムが入っている記録' },
          sessions.map((x) => {
            const inner = [
              h('span', { class: 'ss-date' }, x.date ? formatDateAuto(x.date) : '—'),
              h('span', { class: 'ss-name' }, x.name),
              h('span', { class: 'ss-num num' }, `${x.count}本${x.best != null ? ` · ${formatSeconds(x.best)}` : ''}`),
              x.href ? h('span', { class: 'go', 'aria-hidden': 'true' }, icon('forward', 16)) : null,
            ];
            if (!x.href) return h('div', { class: 'ss-row' }, inner);
            return h('button', { type: 'button', class: 'ss-row', 'aria-label': `${x.date} ${x.name} を開く`, onclick: () => goFromOverlay(api, x.href) }, inner);
          })) : null,
        h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => chooseMergeTarget(s, usage, api, rerender) }, 'ほかの系統へまとめる'),
        h('button', { class: 'btn btn-danger btn-block', type: 'button', onclick: () => askDeleteSeries(s, usage, api, rerender) }, '削除')));
    },
  });
}

/** パネルを閉じてから、ほかの画面へ移る(パネルが積んだ履歴を戻し終えてから移らないと、移った先がすぐ戻されるため) */
function goFromOverlay(api, href) {
  let done = false;
  const go = () => { if (done) return; done = true; window.removeEventListener('popstate', go); location.hash = href; };
  window.addEventListener('popstate', go);
  api.close();
  setTimeout(go, 400);
}

/** まとめる先を選ぶ(同じ距離・泳法の系統を上に) */
async function chooseMergeTarget(s, usage, parentApi, rerender) {
  const me = normalizeConditions(s.conditions);
  const near = (x) => { const c = normalizeConditions(x.conditions); return c.distance === me.distance && c.stroke === me.stroke ? 0 : c.distance === me.distance ? 1 : 2; };
  const list = (await listSeries()).filter((x) => x.id !== s.id).sort((a, b) => near(a) - near(b));
  openOverlay({
    title: 'まとめる先の系統',
    subtitle: s.name,
    render(api) {
      if (!list.length) return h('p', { class: 'empty' }, 'まとめる先の系統がありません。');
      return h('div', { class: 'stack' },
        h('p', { class: 'hint' }, `「${s.name}」のタイム ${usage.times}本を、選んだ系統へ移します。タイムの条件も、選んだ系統の条件に直します。`),
        list.map((x) => h('button', {
          type: 'button', class: 'goal-row', style: { textAlign: 'left', width: '100%' },
          onclick: () => actionSheet({
            title: `「${s.name}」のタイム ${usage.times}本を「${x.name}」にまとめます。「${s.name}」の系統はなくなります。`,
            actions: [{ label: 'まとめる', onSelect: async () => {
              const n = await mergeSeries(s.id, x.id);
              toast(`${n}本をまとめました`); api.close(); parentApi.close(); rerender();
            } }],
          }),
        },
        h('span', { class: 'series-dot', style: { background: x.color } }),
        h('div', { class: 'info' }, h('span', { class: 'title' }, x.name), h('span', { class: 'sub' }, conditionsText(x.conditions))))));
    },
  });
}

function askDeleteSeries(s, usage, api, rerender) {
  const parts = [`「${s.name}」を削除します。`];
  if (usage.times) parts.push(`この系統のタイム ${usage.times}本も削除します。`);
  if (usage.goals.length) parts.push(`目標「${usage.goals.join('」「')}」は系統が外れます。`);
  actionSheet({
    title: parts.join(''),
    actions: [{ label: usage.times ? `タイム ${usage.times}本ごと削除する` : '削除する', danger: true, onSelect: async () => {
      await deleteSeriesWithTimes(s.id);
      toast('削除しました'); api.close(); rerender();
    } }],
  });
}

