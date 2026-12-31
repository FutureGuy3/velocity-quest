// データ層。画面のコードはこのファイルの関数だけを使って読み書きする。
// 段階4:同期の対象の表は、書き換えるたびに _dirty: 1 が付く(Dexie の hook。クラウドから受け取った記録の書き込みでは付けない)。
// 同期(js/sync/sync.js)は _dirty の記録を送り、送り終えたら _dirty: 0 にする。
import { openDb, SYNC_TABLES, IS_PREVIEW, migrateItem, migrateGoal, migrateBackupTables } from './schema.js';
import { setEstimate1RM, trialStats, betterBest, bestSet, goalProgress } from '../domain/calc.js';
import { workoutVolume } from '../domain/gymVolume.js';
import { DEFAULT_REST_SEC, BAAR, baarPlans } from '../domain/recordTypes.js';
import {
  normalizeConditions, seriesKey, seriesAutoName, seriesAutoNameV053, SERIES_COLORS, sessionValue, DEFAULT_CONDITIONS, matchesSwimGoal,
} from '../domain/swim.js';
import { practiceTotals, practiceDistance, weeklySums } from '../domain/swimPractice.js';
import { moveSeriesInView } from '../domain/overlayViews.js';
import { timeDupKey } from '../domain/timeImport.js';
import { reflectedItems, reflectChanges, planFromSet } from '../domain/routineReflect.js';

export { IS_PREVIEW };

export const OWNER_LOCAL = 'local';
const SETTINGS_ID = 'user';

let db = null;
let deviceId = null;

export const DEFAULT_SETTINGS = Object.freeze({
  accent: '#FF6A1A',
  trackedExercises: [], // 指標で推移を見る種目の id
  nutritionShow: false, // ホームに栄養カードを出すか
  proteinPerKg: 2.0, // たんぱく質の1日の目標(体重1kgあたり g)
});

/* ===================== 起動 ===================== */

export async function initRepo() {
  db = openDb();
  // 保存場所の形を新しくするとき、ほかのタブやホーム画面から開いたアプリで古い版が開いていると待たされる。
  // そのことを起動の見張りに知らせる(blocked が来ないブラウザもあるので、時間でも知らせる)
  const WAIT_MSG = '記録の保存場所の作り替えが、ほかで開いている古い版に止められています。'
    + 'このアプリの Brave のタブと、ホーム画面から開いたアプリをすべて閉じて(最近使ったアプリの一覧で上にスワイプ)、開き直してください';
  db.on('blocked', () => { window.__vqStage = WAIT_MSG; });
  const slow = setTimeout(() => { window.__vqStage = WAIT_MSG; }, 5000);
  // 新しい版が作り替えを始めたら、この版は保存場所を手放して読み込み直す(新しい版を止めないように)
  db.on('versionchange', () => {
    db.close();
    setTimeout(() => location.reload(), 300);
    return false;
  });
  installDirtyHooks();
  try { await db.open(); } finally { clearTimeout(slow); }
  deviceId = await getMeta('deviceId');
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await setMeta('deviceId', deviceId);
  }
  // 端末の空き容量で消されにくくする(対応端末のみ)
  // 返ってこないブラウザがあるので、待たずに先へ進む
  try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch { /* 何もしない */ }
  return { deviceId };
}

export function getDeviceId() { return deviceId; }

export async function getMeta(key) {
  const row = await db.meta.get(key);
  return row ? row.value : undefined;
}
export async function setMeta(key, value) {
  await db.meta.put({ key, value });
}

/* ===================== 共通 ===================== */

export function nowIso() { return new Date().toISOString(); }

export function newId() { return crypto.randomUUID(); }

/** 端末の現地時間での日付 YYYY-MM-DD */
export function localDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 新しいレコードに共通項目を付ける(既にある値は残す) */
function stamp(obj, { touch = true } = {}) {
  const t = nowIso();
  return {
    ...obj,
    id: obj.id || newId(),
    createdAt: obj.createdAt || t,
    updatedAt: touch ? t : (obj.updatedAt || t),
    deleted: obj.deleted === true,
    deviceId: touch ? deviceId : (obj.deviceId || deviceId),
    ownerId: obj.ownerId || OWNER_LOCAL,
  };
}

/**
 * すべての保存はここを通す。
 * _new: 1 は「この端末で番号(id)を振ったセットで、まだ一度もクラウドに送っていない」印(0.84.0。removeSet で使う)。
 * 付けるのは番号を振るここだけ。画面が持っている古い写しに残った印は信用しない(今の印は、表の中の記録から hook が引き継ぐ)
 */
async function put(table, obj) {
  const { _new, ...rest } = obj;
  const rec = stamp(rest);
  if (table === 'sets' && !obj.id) rec._new = 1;
  await db[table].put(rec);
  return rec;
}

/** 論理削除。レコードは消さずに deleted: true にする */
async function remove(table, id) {
  const rec = await db[table].get(id);
  if (!rec) return null;
  return put(table, { ...rec, deleted: true });
}

/**
 * セットを消す(0.84.0)。✓ を押しておらず、まだ一度もクラウドに送っていないセットは、削除の印を残さずその場で消す
 * (どの端末にも伝わっていないので、復活しない)。それ以外は今までどおり論理削除
 */
async function removeSet(id) {
  const gone = await db.transaction('rw', db.sets, async () => {
    const cur = await db.sets.get(id);
    if (!cur || cur._new !== 1 || cur.done) return false;
    await db.sets.delete(id);
    return true;
  });
  return gone ? null : remove('sets', id);
}

const alive = (r) => r && !r.deleted;

async function getAlive(table, id) {
  const r = await db[table].get(id);
  return alive(r) ? r : null;
}

/* ===================== 種目 ===================== */

/** filter: { bodyPart, equipment, q, includeHidden } */
export async function listExercises(filter = {}) {
  const { bodyPart, equipment, q, swim, favorite, custom = false, includeHidden = false } = filter;
  let rows = await db.exercises.toArray();
  rows = rows.filter(alive);
  if (!includeHidden) rows = rows.filter((r) => !r.hidden);
  if (bodyPart) rows = rows.filter((r) => r.bodyPart === bodyPart);
  if (equipment) rows = rows.filter((r) => r.equipment === equipment);
  if (swim) rows = rows.filter((r) => (r.swim || []).includes(swim));
  if (favorite) rows = rows.filter((r) => r.favorite);
  if (custom) rows = rows.filter((r) => !r.builtin);
  if (q) {
    const needle = normalize(q);
    rows = rows.filter((r) => normalize(r.name).includes(needle));
  }
  rows.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return rows;
}

function normalize(s) {
  // 全角・半角、ひらがな・カタカナの違いを吸収して検索する
  return String(s).normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・\-ー]/g, '');
}

export function getExercise(id) { return getAlive('exercises', id); }

/** 画面表示用に id → 種目 の対応表を返す(非表示の種目も含む。過去の記録を表示するため) */
export async function getExerciseMap() {
  const rows = await db.exercises.toArray();
  return new Map(rows.filter(alive).map((r) => [r.id, r]));
}

export function saveExercise(ex) {
  return put('exercises', { builtin: false, hidden: false, subParts: [], ...ex });
}

/** お気に入りの付け外し */
export async function setExerciseFavorite(id, favorite) {
  const ex = await db.exercises.get(id);
  if (!ex) return null;
  return put('exercises', { ...ex, favorite });
}

export async function setExerciseHidden(id, hidden) {
  const ex = await db.exercises.get(id);
  if (!ex) return null;
  return put('exercises', { ...ex, hidden });
}

/** 自分で登録した種目だけ削除できる。最初から入っている種目は非表示にする */
export async function deleteExercise(id) {
  const ex = await db.exercises.get(id);
  if (!ex) return null;
  if (ex.builtin) return setExerciseHidden(id, true);
  return remove('exercises', id);
}

/* ===================== 器具(バーの重さ) ===================== */

export async function listGear() {
  return (await db.gear.toArray()).filter(alive).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}
export function getGear(id) { return getAlive('gear', id); }
export function saveGear(g) { return put('gear', g); }
export function deleteGear(id) { return remove('gear', id); }

/* ===================== ルーティン ===================== */

/**
 * ルーティンの種類(routines 表の kind)。ジムは kind なし。
 * スイムのルーティンは 'swim'、スイム前・スイム後のルーティン(中身はジムと同じ種目の並び)は 'swimPre' / 'swimPost'
 */
export const SWIM_PART_KINDS = { pre: 'swimPre', post: 'swimPost' };
const NOT_GYM_KINDS = new Set(['swim', 'swimPre', 'swimPost']);

/** ジムのルーティン(スイム・スイム前・スイム後のルーティンは同じ表に入れ、ここには出さない) */
export async function listRoutines() {
  return (await db.routines.toArray()).filter((r) => alive(r) && !NOT_GYM_KINDS.has(r.kind))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}
/** スイム前(part='pre')・スイム後(part='post')のルーティン */
export async function listSwimPartRoutines(part) {
  const kind = SWIM_PART_KINDS[part];
  return (await db.routines.toArray()).filter((r) => alive(r) && r.kind === kind)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}
export function getRoutine(id) { return getAlive('routines', id); }
export function saveRoutine(r) { return put('routines', { items: [], ...r }); }
export function deleteRoutine(id) { return remove('routines', id); }
/** ルーティンの並び順を保存する(ids の順に order を 1, 2, …。ジムとスイムで別々に呼ぶ) */
export async function reorderRoutines(ids) {
  let n = 1;
  for (const id of ids) {
    const r = await db.routines.get(id);
    if (r && alive(r) && r.order !== n) await put('routines', { ...r, order: n });
    n++;
  }
}

/** ルーティンの一覧の編集(並べ替えの画面の「完了」):removedIds を削除(論理削除)し、残りを ids の順に並べる */
export async function applyRoutineListEdit(ids, removedIds = []) {
  for (const id of removedIds) await deleteRoutine(id);
  const gone = new Set(removedIds);
  await reorderRoutines(ids.filter((id) => !gone.has(id)));
}

/** ルーティンの並び要素を作る */
export function newRoutineItem(ex) {
  // Baar プロトコル:30秒 × 4セット、休憩2分(部位はトレーニングの画面で選ぶ)
  if (ex.baar) return { key: newId(), exerciseId: ex.id, restSec: BAAR.restSec, pap: false, link: null, setPlans: baarPlans(), baar: { part: BAAR.part, purpose: BAAR.purpose } };
  const rest = DEFAULT_REST_SEC;
  const field = ex.recordType === 'time' ? 'seconds' : ex.recordType === 'distance_band' ? 'distance' : 'reps';
  const plan = () => (ex.recordType === 'trials' ? { warmup: false, restSec: rest } : { warmup: false, restSec: rest, [field]: field === 'reps' ? 5 : null });
  return {
    key: newId(), exerciseId: ex.id, restSec: rest, pap: false, link: null,
    setPlans: ex.recordType === 'trials' ? [] : [plan(), plan(), plan()],
  };
}

/** プリセットからルーティンを作る(作ったものは普通のルーティンとして直せる) */
export async function createRoutineFromPreset(preset) {
  const exMap = await getExerciseMap();
  const items = preset.items.filter((p) => exMap.has(p.ex)).map((p) => ({
    key: newId(), exerciseId: p.ex, restSec: DEFAULT_REST_SEC, pap: !!p.pap, link: null, linkNext: p.linkNext || null,
    ...(p.workSec ? { workSec: p.workSec } : {}),
    setPlans: p.sets.map((x) => ({ ...x })),
  }));
  items.forEach((it, i) => {
    if (it.linkNext && items[i + 1]) it.link = { type: it.linkNext, toKey: items[i + 1].key };
    delete it.linkNext;
  });
  const order = (await listRoutines()).length + 1;
  return put('routines', { name: preset.name, items, order, presetId: preset.id });
}

/** 種目のつなぎの種類 */
export const LINK_TYPES = { superset: 'スーパーセット', pap: 'PAP ペア', contrast: 'PAP 交互' };

/**
 * 並べ替えなどで隣が変わったつなぎを外す(item.link.toKey が直後の種目でなければ外す)
 * items は配列をそのまま書き換える
 */
export function normalizeLinks(items) {
  items.forEach((it, i) => {
    if (it.link && items[i + 1]?.key !== it.link.toKey) it.link = null;
  });
  return items;
}

/** ルーティンごとの「前回」(そのルーティンから始めて完了した最後の日付) */
export async function getRoutineLastDates() {
  const out = new Map();
  for (const w of await listWorkouts()) {
    if (w.routineId && !out.has(w.routineId)) out.set(w.routineId, w.date);
  }
  return out;
}

/* ===================== 練習(ジム) ===================== */

/**
 * 記録中のジムの練習。スイム前・スイム後の記録(swimPart のある練習)はスイム練習の中で開くので、ふつうは含めない
 * includeSwimParts: true で含める(新しい版への入れ替えを待つかどうかの判定など)
 */
export async function getActiveWorkout({ includeSwimParts = false } = {}) {
  const rows = await db.workouts.where('status').equals('active').toArray();
  return rows.filter((w) => alive(w) && (includeSwimParts || !w.swimPart)).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null;
}

/** セットの値の項目(前回の値を引き継ぐときに使う) */
export const SET_VALUE_FIELDS = ['weight', 'added', 'assist', 'reps', 'seconds', 'heightCm', 'contacts', 'distance', 'band'];

function pickValues(src) {
  const out = {};
  if (!src) return out;
  for (const f of SET_VALUE_FIELDS) if (src[f] != null && src[f] !== '') out[f] = src[f];
  if (src.left) out.left = { ...src.left };
  if (src.right) out.right = { ...src.right };
  return out;
}

/**
 * 新しいセットを作る。plans(セットごとの予定)の値を優先し、予定にない値は前回の同じ順番のセットから引き継ぐ。
 * plans が無いときは count 個、前回の値だけで作る。
 */
async function plannedSets(workout, item, plans, startOrder, count = 1) {
  const lastAll = await getLastItemSets(workout, item);
  const lastWork = lastAll.filter((x) => !x.warmup);
  const lastWarm = lastAll.filter((x) => x.warmup);
  const lastMode = lastAll[0]?.sideMode;
  const list = plans && plans.length ? plans : Array.from({ length: count }, () => ({ warmup: false }));
  // 時間で行う項目(0.39.0。サーキットなど):回数や重さは入れず、決めた秒数だけを持たせる(記録は完了だけ)
  const workSec = Number(item.workSec) > 0 ? Number(item.workSec) : null;
  let wi = 0, ui = 0;
  return list.map((plan, i) => {
    const pool = plan.warmup ? lastWarm : lastWork;
    const idx = plan.warmup ? ui++ : wi++;
    const prev = pool[idx] || pool[pool.length - 1] || null;
    const vals = workSec ? { workSec } : pickValues(prev);
    for (const f of SET_VALUE_FIELDS) {
      if (workSec || plan[f] == null || plan[f] === '') continue;
      vals[f] = plan[f];
      if (vals.left) vals.left[f] = plan[f];
      if (vals.right) vals.right[f] = plan[f];
    }
    return {
      workoutId: workout.id, itemKey: item.key, exerciseId: item.exerciseId, date: workout.date,
      order: startOrder + i, warmup: !!plan.warmup, sideMode: item.sideMode || lastMode || 'both',
      restSec: plan.restSec ?? item.restSec ?? null,
      ...vals, face: null, memo: '', done: false,
    };
  });
}

/**
 * ルーティンから(またはルーティンなしで)開始。ルーティンはコピーして使い、予定のセットを用意する
 * date を渡すと過去の日付で記録する(スマホを忘れた日など。経過時間とタイマーは出さない)
 */
export async function startWorkout({ routineId = null, date = null, swimPart = null, poolSessionId = null } = {}) {
  const today = date || localDate();
  const backfill = !!date && date !== localDate();
  let items = [];
  let title = swimPart === 'pre' ? 'スイム前' : swimPart === 'post' ? 'スイム後' : 'フリー';
  let routine = null;
  if (routineId) {
    routine = await getRoutine(routineId);
    if (routine) {
      title = routine.name;
      // つなぎ(link.toKey)は新しい key に付け替える
      const keyMap = new Map(routine.items.map((it) => [it.key, newId()]));
      items = routine.items.map((it) => ({
        ...it, key: keyMap.get(it.key), fromRoutineKey: it.key, sideMode: null,
        link: it.link && keyMap.has(it.link.toKey) ? { ...it.link, toKey: keyMap.get(it.link.toKey) } : null,
      }));
    }
  }
  const bw = await getLatestBodyweight(today);
  const w = await put('workouts', {
    date: today,
    startedAt: nowIso(),
    endedAt: null,
    status: 'active',
    routineId: routine ? routine.id : null,
    title,
    bodyweight: bw ? bw.kg : null,
    memo: '',
    items,
    timer: null,
    backfill,
    // スイム前・スイム後の記録:どのスイム練習のものか(履歴はスイム練習の中に出し、ジムの一覧には出さない)
    ...(swimPart ? { swimPart, poolSessionId } : {}),
  });
  const exMap = await getExerciseMap();
  let order = 1;
  for (const it of items) {
    const ex = exMap.get(it.exerciseId);
    // Baar プロトコル:部位は前回(なければルーティンの値、既定は肘)。サプリのチェックは毎回はずしておく
    if (ex?.baar) {
      const last = await getLastBaar(ex.id);
      it.baar = { part: it.baar?.part || last.part || BAAR.part, purpose: it.baar?.purpose || last.purpose || BAAR.purpose, supplement: false };
    }
    if (!ex || ex.recordType === 'trials') continue;
    const last = await getLastItemSets(w, it);
    const sideMode = last[0]?.sideMode || 'both';
    it.sideMode = sideMode;
    const sets = await plannedSets(w, { ...it, sideMode }, it.setPlans || [], order, 1);
    order += sets.length;
    // planIdx:ルーティンの何番目の予定から作ったセットか(セット数の反映に使う。0.75.0)
    for (let i = 0; i < sets.length; i++) await put('sets', { ...sets[i], ...(it.setPlans?.length ? { planIdx: i } : {}) });
  }
  return put('workouts', { ...w, items });
}

/**
 * ルーティンの種目を写す(0.37.0。別のルーティン・トレーニングに、ほかのルーティンの全種目をそのまま入れる)
 * セットごとの予定・PAP・写した種目どうしのつなぎはそのまま。key は新しくし、つなぎの相手も付け替える。
 * 写した範囲の外を指すつなぎは外す
 */
export function cloneRoutineItems(items) {
  const keyMap = new Map(items.map((it) => [it.key, newId()]));
  return items.map((it) => {
    const { fromRoutineKey, sideMode, ...rest } = it;
    return {
      ...structuredClone(rest), key: keyMap.get(it.key),
      link: it.link && keyMap.has(it.link.toKey) ? { ...it.link, toKey: keyMap.get(it.link.toKey) } : null,
    };
  });
}

/** 中身を入れる元にできるルーティン(ジム・スイム前・スイム後。種目のあるもの) */
export async function listImportableRoutines() {
  const groups = [
    ['ジム', await listRoutines()],
    ['スイム前', await listSwimPartRoutines('pre')],
    ['スイム後', await listSwimPartRoutines('post')],
  ];
  return groups.map(([label, routines]) => ({ label, routines: routines.filter((r) => (r.items || []).length) })).filter((g) => g.routines.length);
}

/** 記録中(または過去)の練習に、ほかのルーティンの全種目を最後に足す。セットは予定どおりに用意する */
export async function addWorkoutItemsFromRoutine(workoutId, routineId) {
  const w = await getWorkout(workoutId);
  const routine = await getRoutine(routineId);
  if (!w || !routine) return null;
  const exMap = await getExerciseMap();
  const sets = await listSets(workoutId);
  let order = sets.reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
  const added = cloneRoutineItems(routine.items).filter((it) => exMap.has(it.exerciseId));
  // 足す直前の最後の種目からのつなぎは無いので、そのまま後ろに足す
  for (const it of added) {
    const ex = exMap.get(it.exerciseId);
    if (ex.baar) {
      const last = await getLastBaar(ex.id);
      it.baar = { part: it.baar?.part || last.part || BAAR.part, purpose: it.baar?.purpose || last.purpose || BAAR.purpose, supplement: false };
    }
    const last = await getLastSets(it.exerciseId, { excludeWorkoutId: w.id });
    it.sideMode = last[0]?.sideMode || 'both';
    if (ex.recordType === 'trials') continue;
    const made = await plannedSets(w, it, it.setPlans || [], order, 1);
    order += made.length;
    for (const st of made) await put('sets', st);
  }
  return put('workouts', { ...w, items: [...w.items, ...added] });
}

/** 記録中(または過去)の練習に種目を足す。各種目に1セット用意する */
export async function addWorkoutItems(workoutId, exerciseIds) {
  const w = await getWorkout(workoutId);
  if (!w) return null;
  const exMap = await getExerciseMap();
  const sets = await listSets(workoutId);
  let order = sets.reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
  const items = [...w.items];
  for (const id of exerciseIds) {
    const ex = exMap.get(id);
    if (!ex) continue;
    const last = await getLastSets(id, { excludeWorkoutId: w.id });
    const item = { key: newId(), exerciseId: id, restSec: DEFAULT_REST_SEC, pap: false, link: null, sideMode: last[0]?.sideMode || 'both' };
    if (ex.baar) {
      // Baar は前回の部位と目的を引き継ぎ、トレーニングの最初(ほかの Baar のあと)に入れる
      const last = await getLastBaar(id);
      item.restSec = BAAR.restSec;
      item.baar = { part: last.part || BAAR.part, purpose: last.purpose || BAAR.purpose, supplement: false };
      const firstOther = items.findIndex((x) => !exMap.get(x.exerciseId)?.baar);
      items.splice(firstOther < 0 ? items.length : firstOther, 0, item);
    } else {
      items.push(item);
    }
    if (ex.recordType === 'trials') continue;
    for (const st of await plannedSets(w, item, ex.baar ? baarPlans(item.baar.purpose) : null, order, 1)) { await put('sets', st); order++; }
  }
  return put('workouts', { ...w, items });
}

/** 練習の日付を変える(セットと試技の日付も合わせる) */
export async function setWorkoutDate(workoutId, date) {
  const w = await db.workouts.get(workoutId);
  if (!w) return null;
  for (const x of await listSets(workoutId)) await put('sets', { ...x, date });
  for (const t of (await db.trials.where('workoutId').equals(workoutId).toArray()).filter(alive)) await put('trials', { ...t, date });
  const bw = await getLatestBodyweight(date);
  return put('workouts', { ...w, date, bodyweight: w.bodyweight ?? (bw ? bw.kg : null) });
}

/** Baar プロトコルで前回選んだ部位 */
export async function getLastBaar(exerciseId) {
  for (const w of await listWorkouts()) {
    const it = (w.items || []).find((x) => x.exerciseId === exerciseId && x.baar?.part);
    if (it) return { part: it.baar.part, purpose: it.baar.purpose || null };
  }
  return { part: null, purpose: null };
}

/** Baar の種目の id(最初から入っている Baar プロトコルなど、baar の印のある種目) */
export async function listBaarExerciseIds() {
  return (await db.exercises.toArray()).filter((e) => alive(e) && e.baar).map((e) => e.id);
}

/**
 * 最後に Baar のセットを完了した時刻(ISO)。excludeWorkoutId の練習は除く(いま記録中の分を数えないため)
 * 6時間あけると効果的、という目安の表示に使う
 */
export async function getLastBaarDoneAt({ excludeWorkoutId = null } = {}) {
  const ids = new Set(await listBaarExerciseIds());
  if (!ids.size) return null;
  let last = null;
  for (const s of await db.sets.toArray()) {
    if (!alive(s) || !s.done || !ids.has(s.exerciseId) || s.workoutId === excludeWorkoutId) continue;
    if (!last || s.updatedAt > last) last = s.updatedAt;
  }
  return last;
}

/**
 * その種目の過去の記録(終えた練習ごと、新しい順に limit 回分)。今の練習は除く
 * → [{ date, workoutId, sets }](sets は完了したセット。ウォームアップも含む)
 */
export async function getRecentExerciseSessions(exerciseId, { excludeWorkoutId = null, limit = 3 } = {}) {
  const out = [];
  for (const w of await listWorkouts()) {
    if (w.id === excludeWorkoutId || !(w.items || []).some((it) => it.exerciseId === exerciseId)) continue;
    const sets = (await listSets(w.id)).filter((s) => s.exerciseId === exerciseId && s.done).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!sets.length) continue;
    out.push({ date: w.date, workoutId: w.id, sets });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 前回までの記録を、ルーティンの中の同じ種目ごとに探す(0.32.0)。
 * 同じルーティンから始めた練習のうち、ルーティンの同じ種目(fromRoutineKey)で、同じ種目 id のセットを新しい順に返す。
 * 並べ替え・種目の変更をしても、ルーティンのどの種目から始めたかの印でつながる。
 * 見つからなければ(ルーティンなしで始めた・初めてのルーティン・途中で足した種目)、今までどおり種目全体から探す。
 * 同じ種目を別のメニュー(例:加重懸垂を A と B で回数を変えて)で行っても、前回の値が混ざらないようにするため。
 */
export async function getRecentItemSessions(workout, item, { limit = 3 } = {}) {
  const routineId = workout?.routineId;
  const rkey = item?.fromRoutineKey;
  if (routineId && rkey) {
    const out = [];
    for (const w of await listWorkouts()) {
      if (w.id === workout.id || w.routineId !== routineId) continue;
      const src = (w.items || []).find((it) => it.fromRoutineKey === rkey && it.exerciseId === item.exerciseId);
      if (!src) continue;
      const sets = (await listSets(w.id)).filter((s) => s.itemKey === src.key && s.done).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      if (!sets.length) continue;
      out.push({ date: w.date, workoutId: w.id, sets });
      if (out.length >= limit) break;
    }
    if (out.length) return out;
  }
  return getRecentExerciseSessions(item.exerciseId, { excludeWorkoutId: workout?.id ?? null, limit });
}

/** 前回のセット(ルーティンの同じ種目を優先。getRecentItemSessions を参照) */
export async function getLastItemSets(workout, item) {
  return (await getRecentItemSessions(workout, item, { limit: 1 }))[0]?.sets || [];
}

/** その種目の過去のメモ(日付つき、新しい順に limit 件)。今の練習は除く */
export async function getRecentExerciseMemos(exerciseId, { excludeWorkoutId = null, limit = 3 } = {}) {
  const out = [];
  for (const w of await listWorkouts()) {
    if (w.id === excludeWorkoutId) continue;
    for (const it of w.items || []) {
      if (it.exerciseId === exerciseId && it.memo && it.memo.trim()) out.push({ date: w.date, memo: it.memo.trim(), workoutId: w.id });
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

/** 練習を、新しいルーティンとして保存する(セットの回数・休憩を予定にする。重さは空にして、前回の値が入るようにする=0.75.0)
 * 記録中の練習からも保存できるよう、完了していないセット(予定の値)も含める。終えた練習は完了していないセットが消えているので、完了したセットだけになる(0.50.0) */
export async function createRoutineFromWorkout(workoutId, name) {
  const w = await getWorkout(workoutId);
  if (!w) return null;
  const sets = await listSets(workoutId);
  const keyMap = new Map(w.items.map((it) => [it.key, newId()]));
  const items = w.items.map((it) => {
    const mine = sets.filter((x) => x.itemKey === it.key);
    return {
      key: keyMap.get(it.key), exerciseId: it.exerciseId, restSec: it.restSec ?? DEFAULT_REST_SEC, pap: !!it.pap,
      ...(Number(it.workSec) > 0 ? { workSec: Number(it.workSec) } : {}), // 時間で行う項目の秒数(前は落ちていた)
      link: it.link && keyMap.has(it.link.toKey) ? { ...it.link, toKey: keyMap.get(it.link.toKey) } : null,
      setPlans: mine.map((x) => planFromSet(x, it.restSec ?? DEFAULT_REST_SEC)),
    };
  });
  const order = (await listRoutines()).length + 1;
  return put('routines', { name, items: normalizeLinks(items), order });
}

/** セットを1つ足す(直前のセットの値を引き継ぐ) */
export async function addSet(workout, item, { warmup = false } = {}) {
  const sets = (await listSets(workout.id));
  const mine = sets.filter((x) => x.itemKey === item.key);
  const prev = mine[mine.length - 1] || null;
  const order = (prev ? prev.order : sets.reduce((m, x) => Math.max(m, x.order ?? 0), 0)) + 0.001;
  return put('sets', {
    workoutId: workout.id, itemKey: item.key, exerciseId: item.exerciseId, date: workout.date,
    order, warmup, sideMode: item.sideMode || 'both', restSec: prev?.restSec ?? item.restSec ?? null,
    ...(Number(item.workSec) > 0 ? { workSec: Number(item.workSec) } : pickValues(prev)), face: null, memo: '', done: false,
  });
}

/**
 * トレーニング中に種目を別の種目に変える(マシンが空いていないときなど)。
 * まだ完了したセットがなければ、その場で入れ替える(セット数・回数・休憩・ウォームアップは残し、重さなどは新しい種目の前回の値)。
 * 完了したセットがあれば、完了した分は元の種目の記録として残し、残りのセットを新しい種目としてすぐ後ろに入れる。
 */
export async function changeWorkoutItemExercise(workout, itemKey, newExerciseId) {
  const w = await getWorkout(workout.id);
  const idx = w.items.findIndex((x) => x.key === itemKey);
  if (idx < 0) return w;
  const old = w.items[idx];
  const exNew = await getExercise(newExerciseId);
  if (!exNew) return w;
  const mine = (await listSets(w.id)).filter((x) => x.itemKey === itemKey);
  const done = mine.filter((x) => x.done);
  const undone = mine.filter((x) => !x.done);
  const plans = undone.map((x) => {
    const p = { warmup: !!x.warmup, restSec: x.restSec ?? old.restSec ?? DEFAULT_REST_SEC };
    if (exNew.recordType !== 'time' && exNew.recordType !== 'distance_band' && x.reps != null) p.reps = x.reps;
    return p;
  });
  for (const x of undone) await removeSet(x.id);
  const startOrder = undone[0]?.order ?? (mine[mine.length - 1]?.order ?? 0) + 0.001;
  const lastNew = await getLastSets(newExerciseId, { excludeWorkoutId: w.id });
  const items = w.items.slice();
  let item;
  if (!done.length) {
    item = { ...old, exerciseId: newExerciseId, sideMode: lastNew[0]?.sideMode || 'both' };
    items[idx] = item;
  } else {
    item = { key: newId(), exerciseId: newExerciseId, restSec: old.restSec, pap: old.pap, link: old.link || null, sideMode: lastNew[0]?.sideMode || 'both', swappedFrom: old.key, ...(old.restEdited ? { restEdited: true } : {}) };
    items[idx] = { ...old, link: null };
    items.splice(idx + 1, 0, item);
  }
  // 時間で行う項目(0.39.0):変えた先も回数・自重+加重の種目なら時間のまま、ほかの型なら外す
  if (old.workSec && ['reps', 'bw_plus'].includes(exNew.recordType) && !exNew.baar) item.workSec = old.workSec;
  else delete item.workSec;
  if (exNew.recordType !== 'trials') {
    const sets = await plannedSets(w, item, plans.length ? plans : null, startOrder, 1);
    for (let i = 0; i < sets.length; i++) await put('sets', { ...sets[i], order: startOrder + i * 0.0001, ...(undone[i]?.planIdx != null ? { planIdx: undone[i].planIdx } : {}) });
  }
  return put('workouts', { ...w, items: normalizeLinks(items) });
}

/** 種目を練習から外す(その種目のセットと試技も論理削除) */
export async function removeWorkoutItem(workout, itemKey) {
  for (const x of (await listSets(workout.id)).filter((x) => x.itemKey === itemKey)) await removeSet(x.id);
  for (const t of (await db.trials.where('workoutId').equals(workout.id).toArray()).filter((t) => alive(t) && t.itemKey === itemKey)) await remove('trials', t.id);
  return put('workouts', { ...workout, items: workout.items.filter((it) => it.key !== itemKey) });
}

/** 練習の中の試技(種目ごとに1件) */
export async function getWorkoutTrial(workoutId, itemKey) {
  const rows = await db.trials.where('workoutId').equals(workoutId).toArray();
  return rows.find((t) => alive(t) && t.itemKey === itemKey) || null;
}

/** ルーティンに反映したあとの種目の並び(js/domain/routineReflect.js) */
async function reflectWorkout(workout) {
  const r = workout.routineId ? await getRoutine(workout.routineId) : null;
  if (!r) return null;
  const exMap = await getExerciseMap();
  const items = normalizeLinks(reflectedItems({
    routineItems: r.items, workoutItems: workout.items, sets: await listSets(workout.id),
    typeOf: (id) => exMap.get(id)?.recordType, newKey: newId,
  }));
  return { routine: r, items };
}

/** 練習がルーティンと違うところの名前(種目・種目の順序・つなぎ・PAP・セット数・休憩)。違わなければ空。重さ・左右・回数は比べない */
export async function workoutRoutineChanges(workout) {
  const x = await reflectWorkout(workout);
  return x ? reflectChanges(x.routine.items, x.items) : [];
}

/** 練習の変更をルーティンに反映する(重さ・左右・回数は反映しない) */
export async function applyWorkoutToRoutine(workout) {
  const x = await reflectWorkout(workout);
  return x ? put('routines', { ...x.routine, items: x.items }) : null;
}

export function getWorkout(id) { return getAlive('workouts', id); }
export function saveWorkout(w) { return put('workouts', w); }

/** 終了。完了にしていないセットは記録に残さない(removeSet) */
export async function finishWorkout(id) {
  const w = await db.workouts.get(id);
  if (!w) return null;
  for (const x of await listSets(id)) if (!x.done) await removeSet(x.id);
  return put('workouts', { ...w, status: 'done', endedAt: w.endedAt || nowIso(), timer: null });
}

export async function deleteWorkout(id) {
  const sets = await db.sets.where('workoutId').equals(id).toArray();
  for (const s of sets.filter(alive)) await removeSet(s.id);
  const trials = await db.trials.where('workoutId').equals(id).toArray();
  for (const t of trials.filter(alive)) await remove('trials', t.id);
  return remove('workouts', id);
}

/**
 * 完了した練習を新しい順に返す。スイム前・スイム後の記録も含む(前回の値・メモなどに使う)。
 * includeSwimParts: false でジムの練習だけ(履歴の一覧)
 */
export async function listWorkouts({ limit = 200, includeSwimParts = true } = {}) {
  const rows = await db.workouts.orderBy('date').reverse().toArray();
  return rows.filter((w) => alive(w) && w.status === 'done' && (includeSwimParts || !w.swimPart)).slice(0, limit);
}

/* ===================== セット ===================== */

export async function listSets(workoutId) {
  const rows = await db.sets.where('workoutId').equals(workoutId).toArray();
  return rows.filter(alive).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
export function saveSet(s) { return put('sets', s); }
export function deleteSet(id) { return removeSet(id); }

/** ある種目の、ある日付より前の完了済みセット(新しい日付順) */
export async function listSetsForExercise(exerciseId, { beforeDate = '￿' } = {}) {
  const rows = await db.sets
    .where('[exerciseId+date]').between([exerciseId, ''], [exerciseId, beforeDate], true, false)
    .toArray();
  return rows.filter((s) => alive(s) && s.done).sort((a, b) => b.date.localeCompare(a.date) || (a.order ?? 0) - (b.order ?? 0));
}

/** 前回:その種目を行った直近の練習のセット(今の練習は除く) */
export async function getLastSets(exerciseId, { excludeWorkoutId = null } = {}) {
  const rows = (await listSetsForExercise(exerciseId)).filter((s) => s.workoutId !== excludeWorkoutId);
  if (!rows.length) return [];
  const wid = rows[0].workoutId;
  return rows.filter((s) => s.workoutId === wid).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** 自己ベストのセット(ウォームアップ除外。体重はその日の値か直近の値) */
export async function getBestSet(exerciseId, recordType, { excludeWorkoutId = null } = {}) {
  const sets = (await listSetsForExercise(exerciseId)).filter((x) => x.workoutId !== excludeWorkoutId);
  if (!sets.length) return null;
  const bws = await listBodyweights();
  const bwOn = (date) => bodyweightNear(bws, date);
  return bestSet(recordType, sets, (x) => bwOn(x.date));
}

/**
 * 終えたジムの練習(スイム前・スイム後も)ごとの総挙上重量と、種目ごとの内訳。古い順(0.85.0)
 * → [{ workoutId, date, volume, byExercise: Map }]
 */
export async function listGymVolumes() {
  const exMap = await getExerciseMap();
  const byWorkout = new Map();
  await db.sets.each((x) => {
    if (!alive(x) || !x.done) return;
    if (!byWorkout.has(x.workoutId)) byWorkout.set(x.workoutId, []);
    byWorkout.get(x.workoutId).push(x);
  });
  return (await listWorkouts({ limit: Infinity })).reverse().map((w) => ({
    workoutId: w.id, date: w.date, ...workoutVolume(byWorkout.get(w.id) || [], (id) => exMap.get(id)?.recordType, w.bodyweight),
  }));
}

/**
 * 種目の推移:練習ごとのベスト(本番のセットのうち「良さ」が最大のもの)を日付の古い順に返す
 * [{ date, workoutId, set, score }]
 */
export async function getExerciseProgress(exerciseId) {
  const ex = await getExercise(exerciseId) || (await db.exercises.get(exerciseId));
  if (!ex) return [];
  const sets = (await listSetsForExercise(exerciseId)).filter((x) => !x.warmup);
  const bws = await listBodyweights();
  const bwOn = (date) => bodyweightNear(bws, date);
  const byWorkout = new Map();
  for (const x of sets) {
    if (!byWorkout.has(x.workoutId)) byWorkout.set(x.workoutId, []);
    byWorkout.get(x.workoutId).push(x);
  }
  const out = [];
  for (const [workoutId, list] of byWorkout) {
    const b = bestSet(ex.recordType, list, (x) => bwOn(x.date));
    if (b) out.push({ date: list[0].date, workoutId, set: b.set, score: b.score });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ===================== 体重 ===================== */

/**
 * その日の体重(なければ直近の過去の体重、それもなければ一番近い後の体重)。
 * 実負荷の比較で、体重を記録し始める前の練習だけ別の基準にならないようにする。
 * bws は日付の古い順
 */
export function bodyweightNear(bws, date) {
  let v = null;
  for (const b of bws) { if (b.date <= date) v = b.kg; else break; }
  if (v == null) v = bws.find((b) => b.date > date)?.kg ?? null;
  return v;
}

/** 同じ日は上書き(1日1件) */
export async function saveBodyweight(date, kg) {
  const existing = await getBodyweightOn(date);
  return put('bodyweights', { ...(existing || {}), date, kg });
}
export async function getBodyweightOn(date) {
  const rows = await db.bodyweights.where('date').equals(date).toArray();
  return rows.filter(alive).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] || null;
}
/** 最後に入力した体重(日付ではなく、入れた時刻が最も新しいもの) */
export async function getLastEnteredBodyweight() {
  const rows = await db.bodyweights.orderBy('updatedAt').reverse().toArray();
  return rows.find(alive) || null;
}
/**
 * 体重を入れる日付の初期値:最後に入れたのが今日のうちなら、そのとき入れた日付(過去の分をまとめて入れる途中)。
 * 日が変わっていれば今日(翌朝に前の日の記録を上書きしないように)
 */
export function bodyweightEntryDate(last, today = localDate()) {
  if (!last) return today;
  return localDate(new Date(last.updatedAt)) === today && last.date <= today ? last.date : today;
}
/** その日以前で最も新しい体重 */
export async function getLatestBodyweight(onOrBefore = localDate()) {
  const rows = await db.bodyweights.where('date').belowOrEqual(onOrBefore).reverse().toArray();
  return rows.find(alive) || null;
}
/** 体重の記録を消す(論理削除) */
export function deleteBodyweight(id) { return remove('bodyweights', id); }

export async function listBodyweights() {
  return (await db.bodyweights.orderBy('date').toArray()).filter(alive);
}

/* ===================== 栄養(0.67.0) ===================== */

/** from〜to(両端を含む)の栄養の記録。入れた順 */
export async function listIntakes(from, to = from) {
  return (await db.intakes.where('date').between(from, to, true, true).toArray()).filter(alive)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}
/** 栄養の記録すべて(推移に使う) */
export async function listAllIntakes() { return (await db.intakes.toArray()).filter(alive); }
/** 1回分を足す。kind は domain/nutrition.js の KINDS。grams はたんぱく質の量(クレアチンは null) */
export function addIntake({ date, kind, grams = null, size = null }) {
  return put('intakes', { date, kind, grams, size });
}
export function deleteIntake(id) { return remove('intakes', id); }
/** その日のクレアチンを「飲んだ/飲んでいない」にする(2台で入れて2件あっても、外すときは全部外す) */
export async function setCreatine(date, taken) {
  const rows = (await listIntakes(date)).filter((r) => r.kind === 'creatine');
  if (taken && !rows.length) await addIntake({ date, kind: 'creatine' });
  if (!taken) for (const r of rows) await deleteIntake(r.id);
}
/** 前回のプロテインの量(最後に入れた1回。なければ null) */
export async function getLastPowderGrams() {
  const rows = await db.intakes.orderBy('updatedAt').reverse().filter((r) => alive(r) && r.kind === 'powder').limit(1).toArray();
  return rows[0]?.grams ?? null;
}

/* ===================== 試技 ===================== */

export async function listTrials(exerciseId = null) {
  let rows = exerciseId
    ? await db.trials.where('[exerciseId+date]').between([exerciseId, ''], [exerciseId, '￿']).toArray()
    : await db.trials.toArray();
  return rows.filter(alive).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
export function getTrial(id) { return getAlive('trials', id); }
export function saveTrial(t) { return put('trials', { attempts: [], workoutId: null, ...t }); }
export function deleteTrial(id) { return remove('trials', id); }

/* ===================== 目標 ===================== */

export async function listGoals() {
  // 並べ替えた順(order)。order が無い古い目標は作った順
  return (await db.goals.toArray()).filter(alive).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
}

/** 目標の並び順を保存する(ids の順に 1, 2, 3 …)。ホームの表示順もこの順 */
export async function reorderGoals(ids) {
  const goals = new Map((await listGoals()).map((g) => [g.id, g]));
  let n = 1;
  for (const id of ids) {
    const g = goals.get(id);
    if (g && g.order !== n) await put('goals', { ...g, order: n });
    n++;
  }
}
export function getGoal(id) { return getAlive('goals', id); }
/**
 * 目標の保存(作成・上書き)。目標値・期限の上書きは「いまの目標」の訂正として扱い、履歴は増やさない。
 * 手で入れたベストが変わったときは bestLog に記録を足す。
 */
export async function saveGoal(g) {
  const prev = g.id ? await db.goals.get(g.id) : null;
  g = migrateGoal({ ...g });
  // 新しい目標は一番下に足す
  if (g.order == null) g.order = (await listGoals()).reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
  if (!prev) {
    g.targets = [{ value: g.target ?? null, deadline: g.deadline ?? null, setOn: localDate(), endedOn: null, result: null }];
    g.bestLog = [];
  } else {
    const cur = g.targets[g.targets.length - 1];
    g.targets = [...g.targets.slice(0, -1), { ...cur, value: g.target ?? null, deadline: g.deadline ?? null }];
  }
  // 手で入れるベストは「手入力」の目標だけ。ほかの種類は記録からだけベストを出す(手入力の分は消す)
  if ((g.metric?.type || 'manual') !== 'manual') { g.manualBest = null; g.bestLog = []; }
  const mb = g.manualBest;
  const pb = prev?.manualBest;
  if (mb && mb.value != null && (!pb || pb.value !== mb.value || pb.date !== mb.date)) {
    const entry = { value: mb.value, date: mb.date || localDate() };
    g.bestLog = [...(g.bestLog || []).filter((x) => !(x.date === entry.date)), entry].sort((a, b) => a.date.localeCompare(b.date));
  }
  return put('goals', g);
}

/**
 * 次の目標を立てる。いまの目標を「達成」(ベストが届いていれば)か「変更」として閉じ、新しい目標値を履歴に足す。
 */
export async function setNextGoal(goalId, { target, deadline = null, on = null, result = null }) {
  const g = migrateGoal(await db.goals.get(goalId));
  const day = on || localDate();
  let res = result;
  if (!res) {
    const best = await getGoalBest(g);
    res = goalProgress(g, best, day).achieved ? 'achieved' : 'changed';
  }
  const cur = g.targets[g.targets.length - 1];
  const targets = [
    ...g.targets.slice(0, -1),
    { ...cur, endedOn: day, result: res },
    { value: target, deadline, setOn: day, endedOn: null, result: null },
  ];
  return saveGoalTargets(goalId, targets, g);
}

/**
 * 目標値の履歴を、さかのぼって直した内容で保存する。
 * 立てた日の順に並べ、最後の1つを「いまの目標」(終えた日なし)にする。
 * それより前の目標に終えた日がなければ、次の目標を立てた日を入れる。
 */
export async function saveGoalTargets(goalId, targets, g0 = null) {
  const g = g0 || migrateGoal(await db.goals.get(goalId));
  const list = targets.filter((t) => t && t.value != null && t.setOn)
    .map((t) => ({ value: t.value, deadline: t.deadline || null, setOn: t.setOn, endedOn: t.endedOn || null, result: t.result || null }))
    .sort((a, b) => a.setOn.localeCompare(b.setOn));
  if (!list.length) return g;
  list.forEach((t, i) => {
    if (i === list.length - 1) { t.endedOn = null; t.result = null; return; }
    if (!t.endedOn) t.endedOn = list[i + 1].setOn;
    if (!t.result) t.result = 'changed';
  });
  const cur = list[list.length - 1];
  return put('goals', { ...g, targets: list, target: cur.value, deadline: cur.deadline });
}

/**
 * 手で入れたベストの記録を、さかのぼって直した内容で保存する。
 * 「ベスト」(manualBest)は記録の中で一番良いもの(良い方向に合わせる)にそろえる。
 */
export async function saveGoalBestLog(goalId, log) {
  const g = migrateGoal(await db.goals.get(goalId));
  const list = log.filter((x) => x && x.value != null && x.date)
    .map((x) => ({ value: Number(x.value), date: x.date }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const dir = g.direction === 'lower' ? 'lower' : 'higher';
  const best = list.reduce((m, x) => betterBest(m, x, dir), null);
  return put('goals', { ...g, bestLog: list, manualBest: best ? { value: best.value, date: best.date } : null });
}

/**
 * 目標の推移:目標値の履歴と、ベストの記録(日付順)
 * bests: [{ date, value }](手入力のベスト・試技・推定1RM・体重から)
 */
export async function getGoalHistory(goal) {
  const g = migrateGoal(goal);
  const m = g.metric || { type: 'manual' };
  const isManual = (g.metric?.type || 'manual') === 'manual';
  let bests = isManual ? (g.bestLog || []).map((x) => ({ date: x.date, value: x.value, source: 'manual' })) : [];
  if (m.type === 'trial' && m.exerciseId) {
    for (const t of await listTrials(m.exerciseId)) {
      const st = trialStats(t.attempts);
      const v = m.stat === 'average' ? st.average : st.best;
      if (v != null) bests.push({ date: t.date, value: v, source: 'record' });
    }
  } else if (m.type === 'e1rm' && m.exerciseId) {
    for (const r of await getExerciseProgress(m.exerciseId)) bests.push({ date: r.date, value: r.score, source: 'record' });
  } else if (m.type === 'series' && m.seriesId) {
    for (const p of await getSeriesProgress(m.seriesId, 'best')) bests.push({ date: p.date, value: p.value, source: 'record' });
  } else if (m.type === 'swim') {
    for (const p of await getSwimGoalTimes(m)) bests.push({ date: p.date, value: p.value, source: 'record' });
  } else if (m.type === 'bodyweight') {
    bests = (await listBodyweights()).map((b) => ({ date: b.date, value: b.kg, source: 'record' }));
  }
  bests.sort((a, b) => a.date.localeCompare(b.date));
  return { targets: g.targets, bests };
}

/** ホーム上部に表示する目標(複数可。左右のスワイプで切り替える) */
export async function getPinnedGoals() {
  return (await listGoals()).filter((g) => g.pinned);
}

/**
 * 目標の指標の種類(段階1)
 *  manual    : 記録からは出さない(水泳タイムなど。段階2でタイム記録から出す)
 *  trial     : 試技(exerciseId、stat = best | average)
 *  e1rm      : 種目の推定1RM(exerciseId)
 *  bodyweight: 体重(「ベスト」ではなく最新の値)
 */
export const GOAL_METRICS = {
  manual: '手入力',
  trial: '試技',
  e1rm: '種目の推定1RM',
  bodyweight: '体重',
  series: '練習の系統',
  swim: '水泳タイム',
};

/**
 * 目標のベスト { value, date, source } を返す。
 * 手で入れたベスト(goal.manualBest)と記録から出した値のうち、良い方。
 * 体重は最新の値(source = 'latest')。
 */
export async function getGoalBest(goal) {
  const dir = goal.direction === 'lower' ? 'lower' : 'higher';
  const manual = (goal.metric?.type || 'manual') === 'manual' && goal.manualBest && goal.manualBest.value != null
    ? { value: Number(goal.manualBest.value), date: goal.manualBest.date || null, source: 'manual' } : null;
  const m = goal.metric || { type: 'manual' };
  let recorded = null;

  if (m.type === 'bodyweight') {
    const bw = await getLatestBodyweight();
    return bw ? { value: bw.kg, date: bw.date, source: 'latest' } : manual;
  }
  if (m.type === 'trial' && m.exerciseId) {
    for (const t of await listTrials(m.exerciseId)) {
      const st = trialStats(t.attempts);
      const v = m.stat === 'average' ? st.average : st.best;
      if (v != null) recorded = betterBest(recorded, { value: v, date: t.date, source: 'record' }, dir);
    }
  }
  if (m.type === 'series' && m.seriesId) {
    for (const p of await getSeriesProgress(m.seriesId, 'best')) recorded = betterBest(recorded, { value: p.value, date: p.date, source: 'record' }, dir);
  }
  if (m.type === 'swim') {
    for (const p of await getSwimGoalTimes(m)) recorded = betterBest(recorded, { value: p.value, date: p.date, source: 'record' }, dir);
  }
  if (m.type === 'e1rm' && m.exerciseId) {
    const ex = await getExercise(m.exerciseId);
    const sets = await listSetsForExercise(m.exerciseId);
    const bws = await listBodyweights();
    for (const s of sets) {
      if (s.warmup) continue;
      const v = setEstimate1RM(ex?.recordType || 'weight_reps', s, bodyweightNear(bws, s.date));
      if (v != null) recorded = betterBest(recorded, { value: v, date: s.date, source: 'record' }, dir);
    }
  }
  return betterBest(manual, recorded, dir);
}
export function deleteGoal(id) { return remove('goals', id); }

/* ===================== プール(段階2) ===================== */

/** スイム記録を始める(date を渡すと過去の日付で記録できる) */
export async function startPoolSession({ date = null, routineId = null, fromSessionId = null } = {}) {
  const last = await getLastConditions();
  // メニュー:ルーティンから/前回の練習から/空
  let blocks = [];
  let pool = last.pool || 'short';
  let parts = { preRoutineId: null, postRoutineId: null }; // スイム前・スイム後のルーティン
  if (routineId) {
    const r = await db.routines.get(routineId);
    blocks = copyBlocks(r?.blocks || []);
    if (r?.pool) pool = r.pool; // ルーティンにプールが決めてあれば、そのプールで始める
    parts = swimPartIds(r);
  }
  else if (fromSessionId) {
    const src = await db.poolSessions.get(fromSessionId);
    blocks = copyBlocks(src?.blocks || []);
    if (src?.pool) pool = src.pool;
    parts = swimPartIds(src);
  }
  return put('poolSessions', {
    date: date || localDate(), startedAt: nowIso(), endedAt: null, status: 'active', memo: '',
    pool, blocks, durationMin: null, distanceManual: null, face: null, routineId: routineId || null,
    backfill: !!date && date !== localDate(), ...parts,
  });
}

/* ---------- スイムのルーティン(ブロックの並び。routines 表に kind: 'swim' で入れる) ---------- */

/** スイム前・スイム後のルーティンの id(スイムのルーティン・スイム練習が持つ) */
function swimPartIds(src) {
  return { preRoutineId: src?.preRoutineId || null, postRoutineId: src?.postRoutineId || null };
}

export async function listSwimRoutines() {
  return (await db.routines.toArray()).filter((r) => alive(r) && r.kind === 'swim')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}
/** ブロックを写す(key は新しくする。ルーティン ↔ 練習で使い回すため) */
function copyBlocks(blocks = []) {
  return blocks.map((b) => ({ ...b, key: newId(), interval: { ...(b.interval || { type: 'none', sec: null }) } }));
}
export async function saveSwimRoutine(r) {
  const order = r.order ?? (await listSwimRoutines()).length + 1;
  return put('routines', { items: [], blocks: [], ...r, kind: 'swim', order });
}
/** スイムのプリセットから、スイムのルーティンを作る(作ったあと自由に直せる) */
export async function createSwimRoutineFromPreset(preset, pool) {
  const label = pool === 'long' ? '長水路' : '短水路';
  return saveSwimRoutine({ name: `${preset.name}(${label})`, blocks: copyBlocks(preset.blocks), presetId: preset.id, pool });
}
/** 練習のメニューから、スイムのルーティンを作る */
export async function createSwimRoutineFromPractice(sessionId, name) {
  const s = await db.poolSessions.get(sessionId);
  return saveSwimRoutine({ name, blocks: copyBlocks(s?.blocks || []), pool: s?.pool || null, ...swimPartIds(s) });
}
/** 練習のメニューで、元のルーティンを上書きする */
export async function applyPracticeToRoutine(session) {
  const r = session.routineId ? await db.routines.get(session.routineId) : null;
  if (!r || !alive(r)) return null;
  return put('routines', { ...r, blocks: copyBlocks(session.blocks || []), ...swimPartIds(session) });
}
/** スイムのルーティンを最後に使った日 */
export async function getSwimRoutineLastDates() {
  const out = new Map();
  for (const s of await listPoolSessions()) if (s.routineId && !out.has(s.routineId)) out.set(s.routineId, s.date);
  return out;
}
/**
 * スイム練習の週ごとの合計(重ねるグラフ用)。kind = 'distance'(総距離)/ 'ao'(AO の距離)/ 'aosec'(AO の秒数)
 * ブロックのない今までの記録(総距離を手で入れていないもの)は数えない
 */
export async function getSwimWeekly(kind) {
  const rows = [];
  for (const s of await listPoolSessions()) {
    if (!(s.blocks || []).length && s.distanceManual == null) continue;
    const times = await listSwimTimes(s.id);
    const t = practiceTotals(s.blocks || [], (k) => times.filter((x) => x.blockKey === k));
    const value = kind === 'distance' ? practiceDistance(s, t) : kind === 'ao' ? t.aoDistance : t.aoSeconds;
    rows.push({ date: s.date, value });
  }
  return weeklySums(rows);
}

/** 前回のメニュー(ブロックのある、終えた練習のうち最も新しいもの) */
export async function getLastPracticeWithBlocks() {
  return (await listPoolSessions()).find((s) => (s.blocks || []).length) || null;
}

/** タイム記録(練習の外:大会など)。ブロックを持たず、作った時点で「終えた」記録にする(記録中の練習と混ざらないように) */
export async function startTimeRecordSession({ date = null, memo = '', pool = null } = {}) {
  const last = pool ? null : await getLastConditions();
  return put('poolSessions', {
    kind: 'times', date: date || localDate(), startedAt: nowIso(), endedAt: nowIso(), status: 'done', memo,
    pool: pool || last.pool || 'long', blocks: [], durationMin: null, distanceManual: null, face: null, routineId: null,
  });
}

/** ブロックの key(練習の中で一意) */
export function newBlockKey() { return newId(); }

/** ブロックを消す(そのブロックで測ったタイムも消す) */
export async function deletePracticeBlock(session, blockKey) {
  for (const t of (await db.swimTimes.where('sessionId').equals(session.id).toArray()).filter((x) => alive(x) && x.blockKey === blockKey)) await remove('swimTimes', t.id);
  return put('poolSessions', { ...session, blocks: (session.blocks || []).filter((b) => b.key !== blockKey) });
}

/** スイム記録の日付を変える(タイムの日付も合わせる) */
export async function setPoolSessionDate(id, date) {
  const s = await db.poolSessions.get(id);
  if (!s) return null;
  for (const t of (await db.swimTimes.where('sessionId').equals(id).toArray()).filter(alive)) await put('swimTimes', { ...t, date });
  for (const part of ['pre', 'post']) {
    const w = await getSwimPartWorkout(s, part);
    if (w) await setWorkoutDate(w.id, date);
  }
  return put('poolSessions', { ...s, date });
}

/** 最近のスイム記録(完了したもの、新しい順) */
export async function listRecentPoolSessions(limit = 10) {
  const rows = await listPoolSessions();
  return Promise.all(rows.slice(0, limit).map(async (s) => ({ session: s, times: await listSwimTimes(s.id) })));
}
export async function getActivePoolSession() {
  const rows = await db.poolSessions.where('status').equals('active').toArray();
  return rows.filter(alive).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null;
}
export function getPoolSession(id) { return getAlive('poolSessions', id); }
export function savePoolSession(s) { return put('poolSessions', s); }
export async function finishPoolSession(id) {
  const s = await db.poolSessions.get(id);
  if (!s) return null;
  // 記録中のままのスイム前・スイム後も終える
  for (const part of ['pre', 'post']) {
    const w = await getSwimPartWorkout(s, part);
    if (w && w.status === 'active') await finishWorkout(w.id);
  }
  return put('poolSessions', { ...s, status: 'done', endedAt: s.endedAt || nowIso() });
}
export async function deletePoolSession(id) {
  const s = await db.poolSessions.get(id);
  for (const part of ['pre', 'post']) {
    const w = s ? await getSwimPartWorkout(s, part) : null;
    if (w) await deleteWorkout(w.id);
  }
  // deletedWith:記録ごと消したタイムの印(「削除したタイム記録を戻す」で、一緒に戻すタイムを見分ける)
  const times = (await db.swimTimes.where('sessionId').equals(id).toArray()).filter(alive);
  for (const t of times) await put('swimTimes', { ...t, deleted: true, deletedWith: id });
  const rec = await remove('poolSessions', id);
  await pruneEmptySeries(times.map((t) => t.seriesId));
  return rec;
}

/** 記録ごと消したタイムか。印のない前の版で消した分は、記録と1分以内に消したタイムを一緒に消したものとみなす */
function deletedWithSession(t, s) {
  if (!t.deleted) return false;
  if (t.deletedWith) return t.deletedWith === s.id;
  return Math.abs(new Date(t.updatedAt) - new Date(s.updatedAt)) <= 60 * 1000;
}

/** 削除したタイム記録(大会など)と、一緒に消したタイム。消した時刻の新しい順。タイムのないものは出さない */
export async function listDeletedTimeRecords() {
  const out = [];
  for (const s of (await db.poolSessions.toArray()).filter((x) => x.deleted && x.kind === 'times' && !x.purged)) {
    const times = (await db.swimTimes.where('sessionId').equals(s.id).toArray()).filter((t) => deletedWithSession(t, s)).sort((a, b) => a.order - b.order);
    if (times.length) out.push({ session: s, times });
  }
  return out.sort((a, b) => b.session.updatedAt.localeCompare(a.session.updatedAt));
}

/**
 * 削除したタイム記録を「完全に消す」(ゴミ箱を空にする)。戻す一覧に出さず、戻せなくする。
 * 記録は消さずに purged: true の印を付ける(同期のため、削除の印の付いた記録はどの端末にも残しておく必要がある)
 */
export async function purgeDeletedTimeRecords(sessionIds) {
  for (const id of sessionIds) {
    const s = await db.poolSessions.get(id);
    if (s && s.deleted && !s.purged) await put('poolSessions', { ...s, purged: true });
  }
}

/** 削除したタイム記録を戻す(記録と、一緒に消したタイム。系統が消えていれば作り直す) */
export async function restoreTimeRecord(sessionId) {
  const s = await db.poolSessions.get(sessionId);
  if (!s || !s.deleted || s.purged) return null;
  const times = (await db.swimTimes.where('sessionId').equals(s.id).toArray()).filter((t) => deletedWithSession(t, s));
  for (const t of times) {
    const series = await ensureSeries(t.conditions);
    const { deletedWith, ...rest } = t;
    await put('swimTimes', { ...rest, deleted: false, seriesId: series.id });
  }
  return put('poolSessions', { ...s, deleted: false });
}

/* ---------- スイム前・スイム後(スイム練習の中の、ジムと同じ種目の記録) ---------- */

/** スイム練習のスイム前(part='pre')・スイム後(part='post')の記録。まだなければ null */
export async function getSwimPartWorkout(session, part) {
  const id = session?.[`${part}WorkoutId`];
  if (!id) return null;
  const w = await db.workouts.get(id);
  return w && alive(w) ? w : null;
}

/** スイム前・スイム後のルーティン(消されていれば null) */
export async function getSwimPartRoutine(id) {
  if (!id) return null;
  const r = await db.routines.get(id);
  return r && alive(r) && Object.values(SWIM_PART_KINDS).includes(r.kind) ? r : null;
}

/**
 * スイム前・スイム後の記録を始める。選んであるルーティン(なければ種目なし)で、スイム練習と同じ日付の練習を作り、スイム練習につなぐ。
 * すでにあればそれを返す
 */
export async function startSwimPart(sessionId, part) {
  const s = await db.poolSessions.get(sessionId);
  if (!s) return null;
  const existing = await getSwimPartWorkout(s, part);
  if (existing) return existing;
  const routine = await getSwimPartRoutine(s[`${part}RoutineId`]);
  const w = await startWorkout({
    routineId: routine ? routine.id : null,
    date: s.date !== localDate() || s.backfill ? s.date : null,
    swimPart: part, poolSessionId: s.id,
  });
  await put('poolSessions', { ...s, [`${part}WorkoutId`]: w.id });
  return w;
}

/** スイムのルーティン・スイム練習のスイム前・スイム後のルーティンを選ぶ(id=null で外す) */
export async function setSwimPartRoutine(target, part, routineId) {
  const table = target.type === 'session' ? 'poolSessions' : 'routines';
  const row = await db[table].get(target.id);
  if (!row) return null;
  return put(table, { ...row, [`${part}RoutineId`]: routineId || null });
}
export async function listPoolSessions() {
  return (await db.poolSessions.orderBy('date').reverse().toArray()).filter((s) => alive(s) && s.status === 'done');
}

/**
 * 系統。id は条件の key から決める(どの端末で記録しても同じ系統になり、段階3の同期で二重にならない)
 */
export function seriesIdOf(conditions) { return `series:${seriesKey(conditions)}`; }

export async function getSeries(id) { return getAlive('series', id); }
export async function listSeries() {
  return (await db.series.toArray()).filter(alive).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}
export function saveSeries(s) { return put('series', s); }

/** 条件に合う系統を返す。なければ作る(名前は自動、色は順に) */
export async function ensureSeries(conditions) {
  const c = normalizeConditions(conditions);
  const id = seriesIdOf(c);
  const cur = await db.series.get(id);
  if (cur && !cur.deleted) return cur;
  const n = (await db.series.count());
  return put('series', {
    ...(cur || {}), id, key: seriesKey(c), conditions: c, name: seriesAutoName(c),
    color: SERIES_COLORS[n % SERIES_COLORS.length], order: n + 1, deleted: false,
  });
}

/** タイムを1本記録する */
export async function addSwimTime(session, conditions, seconds, { blockKey = null, tempo = null } = {}) {
  const c = normalizeConditions(conditions);
  const s = await ensureSeries(c);
  const mine = await listSwimTimes(session.id);
  return put('swimTimes', {
    sessionId: session.id, seriesId: s.id, date: session.date, order: mine.length + 1,
    seconds, valid: true, conditions: c, blockKey, tempo: tempo ?? null, // tempo:テンポトレーナーの設定(片側1ストロークの秒数。系統は分けない)
  });
}
export async function listSwimTimes(sessionId) {
  return (await db.swimTimes.where('sessionId').equals(sessionId).toArray()).filter(alive).sort((a, b) => a.order - b.order);
}
export function saveSwimTime(t) { return put('swimTimes', t); }
/** 入れたタイムの条件を直す(計測方法の選び間違いなど)。系統も条件に合わせて付け替える */
export async function changeSwimTimeConditions(t, conditions) {
  const c = normalizeConditions(conditions);
  const s = await ensureSeries(c);
  const rec = await put('swimTimes', { ...t, conditions: c, seriesId: s.id });
  if (t.seriesId && t.seriesId !== s.id) await pruneEmptySeries([t.seriesId]);
  return rec;
}
/** 入れたタイムを直す(タイム・条件・テンポ・有効/無効)。条件が変われば系統も付け替える */
export async function updateSwimTime(t, { seconds = t.seconds, conditions = t.conditions, tempo = t.tempo ?? null, valid = t.valid !== false } = {}) {
  const c = normalizeConditions(conditions);
  const s = await ensureSeries(c);
  const rec = await put('swimTimes', { ...t, seconds, conditions: c, seriesId: s.id, tempo: tempo ?? null, valid });
  if (t.seriesId && t.seriesId !== s.id) await pruneEmptySeries([t.seriesId]);
  return rec;
}
/**
 * 測ったタイムの条件をまとめて直す(0.54.0。ブロックやプールを直したときに「タイムも直す」を選んだら)。
 * patch:直す条件(pool・distance・stroke など)。tempo を変えるときは withTempo: true と tempo。系統も付け替える
 */
export async function patchSwimTimes(times, patch, { withTempo = false, tempo = null } = {}) {
  for (const t of times) {
    await updateSwimTime(t, { conditions: { ...t.conditions, ...patch }, ...(withTempo ? { tempo } : {}) });
  }
  await pruneEmptySeries(times.map((t) => t.seriesId));
}

/** 0.54.0:計測の表記を「手動(指)」「手動(SW)」に変えたので、自動で付いた系統の名前を直す(利用者が付けた名前はそのまま) */
export async function renameSeriesTimingLabels() {
  for (const x of await db.series.toArray()) {
    if (!x.conditions || x.deleted) continue;
    const old = seriesAutoNameV053(x.conditions);
    if (old && x.name === old) await put('series', { ...x, name: seriesAutoName(x.conditions) });
  }
}

/** すべてのスイム記録のタイム(削除・無効を除く。目標の画面で、数えるタイムを見せるのに使う) */
export async function listAllSwimTimes() {
  return (await db.swimTimes.toArray()).filter((t) => alive(t) && t.valid !== false && t.seconds > 0);
}
export async function deleteSwimTime(id) {
  const t = await db.swimTimes.get(id);
  const rec = await remove('swimTimes', id);
  if (t?.seriesId) await pruneEmptySeries([t.seriesId]);
  return rec;
}

/* ---------- 系統の片付け(0.55.0) ---------- */

/** 系統の生きているタイムの数 */
async function seriesTimeCount(id) {
  return (await db.swimTimes.where('seriesId').equals(id).toArray()).filter(alive).length;
}

/** 目標・重ねるグラフの系統の参照を from から to に付け替える(to が null なら外す) */
async function moveSeriesRefs(fromId, toId) {
  for (const g of (await db.goals.toArray()).filter(alive)) {
    if (g.metric?.type === 'series' && g.metric.seriesId === fromId) {
      await put('goals', { ...g, metric: { ...g.metric, seriesId: toId || '' } });
    }
  }
  const st = await getSettings();
  // 今の表示と、保存したパターン(0.77.0)の両方を付け替える
  const patch = {};
  const overlay = moveSeriesInView(st.overlay, fromId, toId);
  if (overlay !== st.overlay) patch.overlay = overlay;
  const views = (st.overlayViews || []).map((v) => { const view = moveSeriesInView(v.view, fromId, toId); return view === v.view ? v : { ...v, view }; });
  if (views.some((v, k) => v !== st.overlayViews[k])) patch.overlayViews = views;
  if (Object.keys(patch).length) await saveSettings(patch);
}

/**
 * タイムが0本になった系統を消す(目標で使っている系統は残す)。ids を渡せばその系統だけ見る。
 * 消した系統は、同じ条件のタイムをまた入れると作り直される
 */
export async function pruneEmptySeries(ids = null) {
  const goalIds = new Set((await db.goals.toArray()).filter(alive)
    .map((g) => (g.metric?.type === 'series' ? g.metric.seriesId : null)).filter(Boolean));
  const list = ids ? (await db.series.bulkGet([...new Set(ids)].filter(Boolean))).filter(alive) : await listSeries();
  let n = 0;
  for (const s of list) {
    if (goalIds.has(s.id) || (await seriesTimeCount(s.id))) continue;
    await remove('series', s.id);
    await moveSeriesRefs(s.id, null);
    n += 1;
  }
  return n;
}

/**
 * 系統の id を今の決まり(seriesKey)に合わせる。メモの表記の揺れ(全角半角・大文字小文字・スペース)で
 * 分かれていた系統を1つにまとめる。名前と色は先に作った系統のもの。何度呼んでもよい(起動のたびに呼ぶ)
 */
export async function rekeySeries() {
  const all = (await db.series.toArray()).filter((s) => alive(s) && s.conditions)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  let n = 0;
  for (const s of all) {
    const id = seriesIdOf(s.conditions);
    if (id === s.id) continue;
    const cur = await db.series.get(id);
    if (!alive(cur)) {
      const { deleted, ...rest } = s;
      await put('series', { ...(cur || {}), ...rest, id, key: seriesKey(s.conditions), deleted: false });
    }
    for (const t of (await db.swimTimes.where('seriesId').equals(s.id).toArray())) await put('swimTimes', { ...t, seriesId: id });
    await moveSeriesRefs(s.id, id);
    await remove('series', s.id);
    n += 1;
  }
  return n;
}

/** 系統の片付け:表記の揺れで分かれた系統をまとめ、タイムが0本の系統を消す(起動のたびと、同期で受け取ったあと) */
export async function tidySeries() {
  try {
    const a = await rekeySeries();
    const b = await pruneEmptySeries();
    return a + b;
  } catch (e) {
    console.warn('系統の片付けに失敗', e);
    return 0;
  }
}

/** 系統のタイムを、ほかの系統へまとめる。タイムの条件はまとめる先に合わせて直す(テンポはそのまま) */
export async function mergeSeries(fromId, toId) {
  const to = await getSeries(toId);
  if (!to || fromId === toId) return 0;
  const c = normalizeConditions(to.conditions);
  const times = (await db.swimTimes.where('seriesId').equals(fromId).toArray()).filter(alive);
  for (const t of times) await put('swimTimes', { ...t, conditions: { ...c }, seriesId: toId });
  await moveSeriesRefs(fromId, toId);
  await remove('series', fromId);
  return times.length;
}

/** 系統を削除する。タイムも一緒に削除する(目標・重ねるグラフからは外す) */
export async function deleteSeriesWithTimes(id) {
  const times = (await db.swimTimes.where('seriesId').equals(id).toArray()).filter(alive);
  for (const t of times) await put('swimTimes', { ...t, deleted: true });
  await moveSeriesRefs(id, null);
  await remove('series', id);
  return times.length;
}

/**
 * 系統のタイムが入っている記録(スイム練習・タイム記録)の一覧。新しい順。
 * 戻り値 [{ id, kind: 'practice'|'times', date, name, count, best, href }](0.59.0:系統を消す・まとめる前に中身を確かめるため)
 */
export async function listSeriesSessions(seriesId) {
  const times = (await db.swimTimes.where('seriesId').equals(seriesId).toArray()).filter(alive);
  const bySession = new Map();
  for (const t of times) {
    if (!bySession.has(t.sessionId)) bySession.set(t.sessionId, []);
    bySession.get(t.sessionId).push(t);
  }
  const sessions = await db.poolSessions.bulkGet([...bySession.keys()].filter(Boolean));
  const routineIds = [...new Set(sessions.filter(Boolean).map((s) => s.routineId).filter(Boolean))];
  const routines = new Map((await db.routines.bulkGet(routineIds)).filter(Boolean).map((r) => [r.id, r]));
  const out = [];
  for (const [sid, list] of bySession) {
    const s = sessions.find((x) => x && x.id === sid);
    const valid = list.filter((t) => t.valid !== false && Number.isFinite(t.seconds));
    const best = valid.length ? Math.min(...valid.map((t) => t.seconds)) : null;
    if (!s || !alive(s)) {
      out.push({ id: sid || '', kind: 'missing', date: list[0]?.date || '', name: '記録が見つかりません(削除した練習のタイム)', count: list.length, best, href: null });
      continue;
    }
    const times = s.kind === 'times';
    const base = times ? 'タイム記録' : (routines.get(s.routineId)?.name || 'スイム練習');
    out.push({
      id: s.id, kind: times ? 'times' : 'practice', date: s.date, name: s.memo ? `${base} · ${s.memo}` : base,
      count: list.length, best, href: times ? `#/pool/${s.id}/record` : `#/pool/${s.id}`,
    });
  }
  return out.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/** 系統で使っているところ(タイムの本数と、使っている目標の名前) */
export async function seriesUsage(id) {
  const goals = (await db.goals.toArray()).filter((g) => alive(g) && g.metric?.type === 'series' && g.metric.seriesId === id);
  return { times: await seriesTimeCount(id), goals: goals.map((g) => g.title || '目標') };
}


/** 入っているタイムの見分け用の key の集まり(一括読み込みで、同じ記録を二重に入れないため。無効にしたタイムも含める) */
export async function listSwimTimeDupKeys() {
  return new Set((await db.swimTimes.toArray()).filter(alive).map(timeDupKey));
}

/**
 * タイムをまとめて入れる(一括読み込み)。groups は groupImportRows の形。
 * 日付と大会名のまとまりごとにタイム記録を1つ作る。入っている記録と同じものはとばす。
 * 戻り値 { saved, skipped, sessions }
 */
export async function importSwimTimes(groups) {
  const have = await listSwimTimeDupKeys();
  let saved = 0, skipped = 0, sessions = 0;
  for (const g of groups) {
    const fresh = g.rows.filter((r) => !have.has(timeDupKey(r)));
    skipped += g.rows.length - fresh.length;
    if (!fresh.length) continue;
    const s = await startTimeRecordSession({ date: g.date, memo: g.memo, pool: fresh[0].conditions.pool });
    sessions++;
    for (const r of fresh) {
      await addSwimTime(s, r.conditions, r.seconds, { tempo: r.tempo });
      have.add(timeDupKey(r));
      saved++;
    }
  }
  return { saved, skipped, sessions };
}

/** 前回記録したタイムの条件(なければ既定) */
export async function getLastConditions() {
  const rows = (await db.swimTimes.orderBy('updatedAt').reverse().limit(20).toArray()).filter(alive);
  return rows[0]?.conditions ? normalizeConditions(rows[0].conditions) : { ...DEFAULT_CONDITIONS };
}

/**
 * 系統の推移:練習ごとの代表値(最高 or 有効な本数の平均。無効は除く)を日付順に
 * [{ date, value, sessionId, count }]
 */
export async function getSeriesProgress(seriesId, mode = 'best') {
  const rows = (await db.swimTimes.where('[seriesId+date]').between([seriesId, ''], [seriesId, '\uffff']).toArray()).filter(alive);
  const bySession = new Map();
  for (const t of rows) {
    if (!bySession.has(t.sessionId)) bySession.set(t.sessionId, []);
    bySession.get(t.sessionId).push(t);
  }
  const out = [];
  for (const [sessionId, list] of bySession) {
    list.sort((a, b) => a.order - b.order);
    const v = sessionValue(list, mode);
    if (v != null) out.push({ date: list[0].date, value: v, sessionId, count: list.length });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 水泳タイムの目標に数えるタイム(距離・泳法・プール・計測方法が合うもの。無効は除く)
 * 日ごとの最高を日付順に [{ date, value }]
 */
export async function getSwimGoalTimes(m) {
  // m は目標の metric({ type, swim: { distance, stroke, pool, timings } })。swim がなければ m そのものを条件として読む
  const cfg = m?.swim || m;
  const byDate = new Map();
  for (const t of await db.swimTimes.toArray()) {
    if (!alive(t) || t.valid === false || t.flagged || !(t.seconds > 0)) continue;
    if (!matchesSwimGoal(t.conditions, cfg)) continue;
    const cur = byDate.get(t.date);
    if (cur == null || t.seconds < cur) byDate.set(t.date, t.seconds);
  }
  return [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

/** 系統ごとの本数とベスト(一覧用) */
export async function getSeriesSummary(seriesId) {
  const prog = await getSeriesProgress(seriesId, 'best');
  const best = prog.reduce((m, p) => (m == null || p.value < m.value ? p : m), null);
  // 本数・回数・最後に入れた日は、無効にしたタイムも数える(整理の判断に使うため)
  const rows = (await db.swimTimes.where('seriesId').equals(seriesId).toArray()).filter(alive);
  return {
    sessions: prog.length, best, last: prog[prog.length - 1] || null,
    timeCount: rows.length, sessionCount: new Set(rows.map((t) => t.sessionId)).size,
    lastDate: rows.reduce((m, t) => ((t.date || '') > m ? t.date : m), ''),
  };
}

/** 練習とプール練習を合わせた履歴(新しい順) */
export async function listHistory() {
  const gym = (await listWorkouts({ includeSwimParts: false, limit: Infinity })).map((w) => ({ kind: 'gym', date: w.date, startedAt: w.startedAt, item: w }));
  const pool = (await listPoolSessions()).map((s) => ({ kind: 'pool', date: s.date, startedAt: s.startedAt, item: s }));
  return [...gym, ...pool].sort((a, b) => b.date.localeCompare(a.date) || (b.startedAt || '').localeCompare(a.startedAt || ''));
}

/** 記録のある種目の id(重ねるグラフの候補) */
export async function listExerciseIdsWithRecords() {
  const ids = new Set();
  await db.sets.each((x) => { if (alive(x) && x.done && !x.warmup) ids.add(x.exerciseId); });
  return [...ids];
}

/* ===================== 設定 ===================== */

export async function getSettings() {
  const s = await db.settings.get(SETTINGS_ID);
  return { ...DEFAULT_SETTINGS, ...(alive(s) ? s : {}) };
}
export async function saveSettings(patch) {
  const cur = (await db.settings.get(SETTINGS_ID)) || { id: SETTINGS_ID };
  return put('settings', { ...cur, ...patch, id: SETTINGS_ID });
}

/* ===================== 書き出し・読み込み ===================== */

export const BACKUP_FORMAT = 'velocity-quest-backup';

/** 端末の保存場所の版(書き出しファイルに入れる) */
export function schemaVersion() { return db.verno; }

export async function exportAll() {
  const tables = {};
  for (const t of SYNC_TABLES) tables[t] = (t === 'sets' ? await forgetNewSets() : await db[t].toArray()).map(clean); // 論理削除済みも含める(同期と同じ)
  return {
    format: BACKUP_FORMAT,
    schemaVersion: db.verno,
    exportedAt: nowIso(),
    deviceId,
    tables,
  };
}

/**
 * 選んだ記録だけを書き出す(別の端末で記録した日の分を、いつもの端末に足すため)
 * workoutIds:ジム、poolSessionIds:スイム記録。withDayExtras なら、その日の体重・栄養と(練習の外で入れた)試技も入れる。
 * 種目は自分で登録した種目だけを入れる(最初から入っている種目はどの端末でも同じ id なので入れない。
 * 入れると、お気に入りなどの設定が読み込む側で上書きされることがあるため)。
 * 読み込みは importAll の統合(同じ id は新しい方を残す)で行い、端末のほかのデータは消さない。
 */
export async function exportSelected({ workoutIds = [], poolSessionIds = [], withDayExtras = true } = {}) {
  await forgetNewSets();
  const workouts = (await db.workouts.bulkGet(workoutIds)).filter(alive);
  const poolSessions = (await db.poolSessions.bulkGet(poolSessionIds)).filter(alive);
  const ids = new Set(workouts.map((w) => w.id));
  const sets = (await db.sets.where('workoutId').anyOf([...ids]).toArray()).filter(alive);
  let trials = (await db.trials.where('workoutId').anyOf([...ids]).toArray()).filter(alive);
  const swimTimes = (await db.swimTimes.where('sessionId').anyOf(poolSessions.map((s) => s.id)).toArray()).filter(alive);
  const dates = [...new Set([...workouts.map((w) => w.date), ...poolSessions.map((s) => s.date)])];
  let bodyweights = [];
  let intakes = [];
  if (withDayExtras && dates.length) {
    bodyweights = (await db.bodyweights.where('date').anyOf(dates).toArray()).filter(alive);
    intakes = (await db.intakes.where('date').anyOf(dates).toArray()).filter(alive);
    const free = (await db.trials.toArray()).filter((t) => alive(t) && !t.workoutId && dates.includes(t.date));
    trials = [...trials, ...free];
  }
  const series = (await db.series.bulkGet([...new Set(swimTimes.map((t) => t.seriesId))])).filter(alive);
  const exIds = new Set([
    ...sets.map((s) => s.exerciseId), ...trials.map((t) => t.exerciseId),
    ...workouts.flatMap((w) => (w.items || []).map((it) => it.exerciseId)),
  ]);
  const exercises = (await db.exercises.bulkGet([...exIds])).filter((e) => e && !e.builtin);
  return {
    format: BACKUP_FORMAT,
    scope: 'selected',
    schemaVersion: db.verno,
    exportedAt: nowIso(),
    deviceId,
    summary: { workouts: workouts.length, poolSessions: poolSessions.length, dates: dates.sort() },
    tables: Object.fromEntries(Object.entries({ workouts, sets, trials, poolSessions, swimTimes, series, bodyweights, intakes, exercises })
      .map(([k, v]) => [k, v.map(clean)])),
  };
}

/**
 * mode = 'merge'  : 同じ id は updatedAt が新しい方を残す(段階3の同期と同じ規則)
 * mode = 'replace': 端末のデータを全部消してから読み込む
 * 戻り値:テーブルごとの { added, updated, skipped }
 */
/** 読み込む前の確かめと、古い版のファイルを今の形に直す(importAll・overwriteAll で共通) */
async function prepareBackup(data, mode) {
  if (!data || data.format !== BACKUP_FORMAT || typeof data.tables !== 'object') {
    throw new Error('Velocity Quest の書き出しファイルではありません');
  }
  if (data.schemaVersion > db.verno) {
    throw new Error('新しい版のアプリで書き出されたファイルです。アプリを更新してください');
  }
  // 古い版のファイルは、目標をいまの形に直してから読み込む
  if ((data.schemaVersion || 1) < 3 && Array.isArray(data.tables.goals)) {
    data = { ...data, tables: { ...data.tables, goals: data.tables.goals.map((g) => migrateGoal(g)) } };
  }
  // 古い版のファイルは、ルーティンをいまの形に直してから読み込む
  if ((data.schemaVersion || 1) < 2 && Array.isArray(data.tables.routines)) {
    const exs = new Map([...(data.tables.exercises || []), ...(await db.exercises.toArray())].map((e) => [e.id, e]));
    data = { ...data, tables: { ...data.tables, routines: data.tables.routines.map((r) => ({
      ...r, items: (r.items || []).map((it) => (Array.isArray(it.setPlans) ? it : migrateItem(it, exs.get(it.exerciseId)))),
    })) } };
  }
  if (data.scope === 'admin-export') throw new Error('管理者が書き出した、ほかの人の記録のファイルです。読み込めません');
  if (data.scope === 'selected' && mode !== 'merge') throw new Error('選んだ記録のファイルは「統合」でだけ読み込めます');
  // 版6・版7より前のファイルは、片側の方式・種目のメモ・スイム練習の形を直してから読み込む
  if ((data.schemaVersion || 1) < 7) data = { ...data, tables: migrateBackupTables(data.tables, data.schemaVersion || 1) };
  return data;
}

/** 栄養の表ができる前(版7まで)のファイルか。その表は何も書かれていないだけなので、置き換え・上書きでも今の記録を消さない */
const lacksTable = (data, t) => t === 'intakes' && !Array.isArray(data.tables[t]);

export async function importAll(data, { mode = 'merge' } = {}) {
  data = await prepareBackup(data, mode);
  const report = {};
  await db.transaction('rw', SYNC_TABLES.map((t) => db[t]), async () => {
    for (const t of SYNC_TABLES) {
      if (lacksTable(data, t)) continue;
      const rows = Array.isArray(data.tables[t]) ? data.tables[t] : [];
      const r = { added: 0, updated: 0, skipped: 0 };
      if (mode === 'replace') await db[t].clear();
      for (const raw of rows) {
        if (!raw || !raw.id) { r.skipped++; continue; }
        const row = clean(raw);
        const cur = mode === 'replace' ? null : await db[t].get(row.id);
        if (!cur) { await db[t].put(stamp(row, { touch: false })); r.added++; }
        else if ((row.updatedAt || '') > (cur.updatedAt || '')) { await db[t].put(stamp(row, { touch: false })); r.updated++; }
        else r.skipped++;
      }
      report[t] = r;
    }
  });
  await tidySeries(); // 前の版の書き出しも、今の系統の決まりでまとめる
  return report;
}

/**
 * 上書き(0.56.0。ログインして同期しているとき用):この端末とクラウドを、ファイルの中身にそろえる。
 * 「置き換え」のように表を空にすると、クラウドに残った記録が次の同期で戻ってくる。そこで、
 * ・ファイルにない記録は削除の印(deleted: true)を付ける(クラウドとほかの端末にも削除が伝わる)
 * ・ファイルの記録で、端末の版(updatedAt)と違うものは、今の時刻を付けて書く(クラウドの新しい版にも勝つ)
 * ・同じ版のものはそのまま
 * 呼ぶ前に同期を済ませておくこと(クラウドにだけある記録も、端末に来ていれば削除の対象になる)。
 * 戻り値:テーブルごとの { added, updated, removed, skipped }
 */
/** キーの順をそろえた JSON(中の入れ子も) */
function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** 記録の中身が同じか(版の時刻・端末・同期の印は比べない) */
function sameContent(a, b) {
  const norm = (o) => {
    const { updatedAt, deviceId: _d, _dirty, _new, ...rest } = o;
    rest.deleted = rest.deleted === true;
    return stableJson(rest);
  };
  return norm(a) === norm(b);
}

export async function overwriteAll(data) {
  data = await prepareBackup(data, 'overwrite');
  const report = {};
  const t0 = nowIso();
  await db.transaction('rw', SYNC_TABLES.map((t) => db[t]), async () => {
    for (const t of SYNC_TABLES) {
      if (lacksTable(data, t)) continue;
      const rows = Array.isArray(data.tables[t]) ? data.tables[t] : [];
      const r = { added: 0, updated: 0, removed: 0, skipped: 0 };
      const ids = new Set();
      for (const raw of rows) {
        if (!raw || !raw.id) { r.skipped++; continue; }
        const row = clean(raw);
        ids.add(row.id);
        const cur = await db[t].get(row.id);
        if (!cur) { await db[t].put(stamp(row, { touch: false })); r.added++; }
        else if (sameContent(row, cur) === false) {
          await db[t].put({ ...stamp(row, { touch: false }), updatedAt: t0, deviceId });
          r.updated++;
        } else r.skipped++;
      }
      for (const cur of await db[t].toArray()) {
        if (ids.has(cur.id) || cur.deleted === true) continue;
        await db[t].update(cur.id, { deleted: true, updatedAt: t0, deviceId });
        r.removed++;
      }
      report[t] = r;
    }
  });
  await tidySeries();
  return report;
}

/* ===================== 同期(js/sync/sync.js から使う) ===================== */

const REMOTE = '__vqRemote'; // クラウドから受け取った書き込みの印(この書き込みでは _dirty を付けない)

/** 記録から同期の印を外す(書き出し・送信用) */
function clean(r) {
  if (!r || !('_dirty' in r || '_new' in r)) return r;
  const { _dirty, _new, ...rest } = r;
  return rest;
}

function installDirtyHooks() {
  for (const t of SYNC_TABLES) {
    db[t].hook('creating', function (pk, obj, trans) { if (!trans[REMOTE]) obj._dirty = 1; });
    db[t].hook('updating', function (mods, pk, obj, trans) {
      if (trans[REMOTE]) return undefined;
      const keys = Object.keys(mods);
      if (keys.length === 1 && keys[0] === '_dirty') return undefined;
      // _new は表の中の記録のものを引き継ぐ(書き込む側の値では付けも外しもしない)
      return obj._new === 1 || '_new' in mods ? { _dirty: 1, _new: obj._new === 1 ? 1 : 0 } : { _dirty: 1 };
    });
  }
}

/** 送っていない記録(同期の印を外して返す)。
 * セットの _new は、送る前にここで外す(送ったあとに外すと、クラウドに届いた直後に閉じたとき、届いていないと取り違える) */
export async function listDirtyRows(table) {
  const rows = table === 'sets' ? await forgetNewSets() : await db[table].toArray();
  return rows.filter((r) => r._dirty === 1).map(clean);
}

/** すべてのセットから「まだ送っていない」の印(_new)を外す。クラウドに送る前と、ファイルに書き出す前に呼ぶ(ほかの端末に渡るため)。
 * 外してから読むまでの間に新しいセットが入らないよう、読むのも同じ処理の中で行い、その全件を返す */
async function forgetNewSets() {
  return db.transaction('rw', db.sets, async (tx) => {
    tx[REMOTE] = true;
    await db.sets.filter((r) => r._new === 1).modify({ _new: 0 });
    return db.sets.toArray();
  });
}

export async function countDirty() {
  let n = 0;
  for (const t of SYNC_TABLES) n += await db[t].filter((r) => r._dirty === 1).count();
  return n;
}

/** 送り終えた記録の印を外す(送ったあとに書き換えられた記録は、印を残して次に送る) */
export async function markClean(table, rows) {
  await db.transaction('rw', db[table], async (tx) => {
    tx[REMOTE] = true;
    for (const r of rows) {
      const cur = await db[table].get(r.id);
      if (cur && cur._dirty === 1 && (cur.updatedAt || '') === (r.updatedAt || '')) await db[table].update(r.id, { _dirty: 0 });
    }
  });
}

/** 端末のすべての記録に「送っていない」の印を付ける(初めてクラウドとつなぐとき) */
export async function markAllDirty() {
  for (const t of SYNC_TABLES) await db[t].toCollection().modify({ _dirty: 1 });
}

/**
 * クラウドから受け取った記録を入れる。同じ id は updatedAt が新しい方を残す。
 * remoteWins = true(初めてつなぐ端末)は、クラウドの記録を優先する(最初から入っている種目などを、ほかの端末で直した形にそろえる)。
 * 戻り値は書き換えた件数
 */
export async function applyRemoteRows(table, rows, { remoteWins = false } = {}) {
  let n = 0;
  await db.transaction('rw', db[table], async (tx) => {
    tx[REMOTE] = true;
    for (const raw of rows) {
      if (!raw || !raw.id) continue;
      const r = clean(raw);
      const cur = await db[table].get(r.id);
      if (!cur || (remoteWins ? cur._dirty === 1 || (r.updatedAt || '') !== (cur.updatedAt || '') : (r.updatedAt || '') > (cur.updatedAt || ''))) {
        await db[table].put(r);
        n++;
      }
    }
  });
  return n;
}

/** 別のアカウントに切り替えるとき:この端末の記録をすべて消す(端末の ID は残す) */
export async function clearLocalRecords() {
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db[t]), db.meta], async () => {
    for (const t of SYNC_TABLES) await db[t].clear();
    for (const row of await db.meta.toArray()) if (row.key !== 'deviceId') await db.meta.delete(row.key);
  });
}

/* ===================== 初期データ用(seed.js から使う) ===================== */

export async function _seedInternals() {
  return {
    hasExercise: async (id) => !!(await db.exercises.get(id)),
    getExerciseRaw: (id) => db.exercises.get(id),
    countGear: () => db.gear.count(),
    getGearRaw: (id) => db.gear.get(id),
    putExercise: (ex) => put('exercises', ex),
    putGear: (g) => put('gear', g),
    listRoutinesRaw: async () => (await db.routines.toArray()).filter(alive),
    putRoutine: (r) => put('routines', r),
  };
}

/** 確認用の件数(土台の確認画面で使う) */
export async function counts() {
  const out = {};
  for (const t of SYNC_TABLES) out[t] = (await db[t].toArray()).filter(alive).length;
  return out;
}
