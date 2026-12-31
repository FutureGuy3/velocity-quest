// 総挙上重量の推移(0.85.0)。1回の練習の計算は calc.js の workoutTotals(履歴の「総挙上重量」と同じ決まり)
import { weekStart } from './swimPractice.js';
import { shiftDate, workoutTotals } from './calc.js';

/**
 * 1回の練習の総挙上重量と、種目ごとの内訳(ウォームアップも含む)
 * → { volume, byExercise: Map(種目の id → { volume, sets, reps }) }
 */
export function workoutVolume(sets, recordTypeOf, bodyweight) {
  const groups = new Map();
  for (const s of sets) {
    if (!groups.has(s.exerciseId)) groups.set(s.exerciseId, []);
    groups.get(s.exerciseId).push(s);
  }
  const byExercise = new Map([...groups].map(([id, list]) => {
    const { volume, sets: n, reps } = workoutTotals(list, recordTypeOf, bodyweight);
    return [id, { volume, sets: n, reps }];
  }));
  return { volume: workoutTotals(sets, recordTypeOf, bodyweight).volume, byExercise };
}

/**
 * 週(月曜始まり)ごとの合計。最初の記録の週から今週まで、記録のない週も 0 で並べる
 * rows: [{ date, volume }] → [{ date: 週の月曜, value, count: 練習の回数, current: 今週(途中)か }] 古い順
 */
export function weeklyVolume(rows, today) {
  const list = rows.filter((r) => r.volume > 0 && r.date <= today);
  if (!list.length) return [];
  const by = new Map();
  for (const r of list) {
    const k = weekStart(r.date);
    const w = by.get(k) || { value: 0, count: 0 };
    w.value += r.volume; w.count++;
    by.set(k, w);
  }
  const now = weekStart(today);
  const out = [];
  for (let k = [...by.keys()].sort()[0]; k <= now; k = shiftDate(k, 7)) {
    const w = by.get(k);
    out.push({ date: k, value: Math.round(w?.value ?? 0), count: w?.count ?? 0, current: k === now });
  }
  return out;
}

/** 週の平均(途中の今週は入れない。記録のない週は 0 として数える)。終わった週がなければ null */
export function averageWeek(weeks) {
  const done = weeks.filter((w) => !w.current);
  return done.length ? Math.round(done.reduce((n, w) => n + w.value, 0) / done.length) : null;
}
