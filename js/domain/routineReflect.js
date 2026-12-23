// 「終了してルーティンにも反映」の中身を作る純粋関数(0.75.0、2026-12-23 依頼者と決めた)
// 反映する:種目の追加・外す・入れ替え・並び・つなぎ・PAP・セット数・休憩(種目のメニューの「休憩を変える」で変えたときだけ)
// 反映しない:重さ・左右(前回の記録から次回に入る)、回数(ルーティンの予定のまま)

/** 重さにあたる項目。ルーティンには書かず空にしておく(空の欄には前回の値が入る) */
export const LOAD_FIELDS = ['weight', 'added', 'assist', 'band'];
const COUNT_FIELDS = ['reps', 'seconds', 'heightCm', 'contacts', 'distance'];
const NO_REPS = ['time', 'distance_band', 'trials'];

/** 記録のセットから予定を作る(重さは入れない)。restSec の既定は defaultRest */
export function planFromSet(x, defaultRest = null) {
  const src = x.sideMode === 'split' ? (x.left || {}) : x;
  const p = { warmup: !!x.warmup, restSec: x.restSec ?? defaultRest };
  for (const f of COUNT_FIELDS) if (src[f] != null && src[f] !== '') p[f] = src[f];
  return p;
}

/** 途中で入れ替えた種目のつながり(最初の種目 → … → 今の種目)。最後が今の種目 */
function swapChain(items, last) {
  const chain = [last];
  for (;;) {
    const from = chain[0].swappedFrom;
    const prev = from && items.find((x) => x.key === from && !chain.includes(x));
    if (!prev) return chain;
    chain.unshift(prev);
  }
}

/** セットのもとになったルーティンの予定。足したセットなら null */
function planOf(set, mine, plans) {
  if (mine.some((x) => x.planIdx != null)) return set.planIdx != null ? plans[set.planIdx] ?? null : null;
  // 0.75.0 より前に始めた記録には planIdx がないので、本番・ウォームアップごとの順番で合わせる
  const n = mine.filter((x) => !!x.warmup === !!set.warmup).indexOf(set);
  return plans.filter((p) => !!p.warmup === !!set.warmup)[n] ?? null;
}

/**
 * 反映したあとのルーティンの種目の並び
 * typeOf(exerciseId):記録の型、newKey():新しい key
 */
export function reflectedItems({ routineItems, workoutItems, sets, typeOf, newKey }) {
  const byKey = new Map(routineItems.map((it) => [it.key, it]));
  const chains = workoutItems
    // 数セット終えてから入れ替えた種目は、入れ替えた先だけを残す
    .filter((it) => !workoutItems.some((x) => x.swappedFrom === it.key))
    .map((it) => swapChain(workoutItems, it));
  const keyMap = new Map(); // 記録の key → ルーティンの key
  for (const chain of chains) {
    const rk = chain.map((x) => x.fromRoutineKey).find((k) => k && byKey.has(k)) || newKey();
    for (const x of chain) keyMap.set(x.key, rk);
  }
  return chains.map((chain) => {
    const it = chain[chain.length - 1];
    const key = keyMap.get(it.key);
    const orig = byKey.get(key) || null;
    const link = it.link && keyMap.has(it.link.toKey) ? { ...it.link, toKey: keyMap.get(it.link.toKey) } : null;
    const keys = chain.map((x) => x.key);
    const mine = sets.filter((x) => keys.includes(x.itemKey))
      .sort((a, b) => keys.indexOf(a.itemKey) - keys.indexOf(b.itemKey) || (a.order ?? 0) - (b.order ?? 0));
    const swapped = !!orig && orig.exerciseId !== it.exerciseId;
    const type = typeOf(it.exerciseId);
    const restSec = it.restEdited || !orig ? it.restSec : orig.restSec;
    const base = { key, exerciseId: it.exerciseId, restSec, pap: !!it.pap, link };
    if (!orig) {
      return { ...base, ...(Number(it.workSec) > 0 ? { workSec: Number(it.workSec) } : {}), setPlans: mine.map((x) => planFromSet(x, it.restSec ?? null)) };
    }
    const plans = orig.setPlans || [];
    let setPlans = plans;
    // Baar は目的を変えるとセット数も変わるので、目的が違うときは予定に触れない
    const baarChanged = !swapped && !!orig.baar && orig.baar.purpose !== it.baar?.purpose;
    if (type === 'trials') setPlans = [];
    else if (mine.length && !baarChanged && !(mine.length === 1 && !plans.length && !swapped)) {
      setPlans = mine.map((x) => {
        // 足したセットは、同じ種類の最後の予定を写す(回数は今日の値にしない)
        const src = planOf(x, mine, plans) || plans.filter((p) => !!p.warmup === !!x.warmup).at(-1) || planFromSet(x, it.restSec ?? null);
        const p = { ...src, warmup: !!x.warmup };
        // 休憩を変えた種目:本番は変えた長さ、ウォームアップはそのセットの長さ(済んだあとに変えたなら元のまま)
        if (it.restEdited) p.restSec = x.warmup ? (x.restSec ?? p.restSec) : it.restSec;
        return p;
      });
    }
    if (!swapped) return { ...orig, ...base, setPlans };
    // 入れ替えた種目:重さは空にし、回数は使える型のときだけ残す
    return {
      ...base, ...(Number(it.workSec) > 0 ? { workSec: Number(it.workSec) } : {}), ...(it.baar ? { baar: { part: it.baar.part, purpose: it.baar.purpose } } : {}),
      setPlans: setPlans.map((p) => ({ warmup: !!p.warmup, restSec: p.restSec, ...(p.reps != null && !NO_REPS.includes(type) ? { reps: p.reps } : {}) })),
    };
  });
}

/** 反映すると変わるところの名前(なければ空)。終了のときに反映するかを聞くか、何が違うかを出すのに使う */
export function reflectChanges(before, after) {
  const out = [];
  const ids = (items) => items.map((it) => it.exerciseId);
  const prev = new Map(before.map((it) => [it.key, it]));
  const both = after.filter((it) => prev.has(it.key)).map((it) => [prev.get(it.key), it]);
  const some = (fn) => both.some(([a, b]) => fn(a, b));
  if ([...ids(before)].sort().join() !== [...ids(after)].sort().join()) out.push('種目');
  else if (ids(before).join() !== ids(after).join()) out.push('種目の順序');
  if (some((a, b) => (a.link?.type || '') !== (b.link?.type || ''))) out.push('つなぎ');
  if (some((a, b) => !!a.pap !== !!b.pap)) out.push('PAP');
  const count = (it, w) => (it.setPlans || []).filter((p) => !!p.warmup === w).length;
  if (some((a, b) => count(a, false) !== count(b, false) || count(a, true) !== count(b, true))) out.push('セット数');
  const rests = (it) => [...new Set((it.setPlans || []).map((p) => `${!!p.warmup}:${p.restSec ?? it.restSec ?? ''}`))].sort().join();
  if (some((a, b) => rests(a) !== rests(b))) out.push('休憩');
  return out;
}
