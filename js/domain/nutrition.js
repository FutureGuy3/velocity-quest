// 栄養の記録(0.67.0):クレアチンは飲んだかどうか、たんぱく質は1日の合計 g。
// 食事は大まかなボタンで入れる。例の量は目安(食品の一般的な成分と1食の量からの概算)で、依頼者と決めた。

import { weekStart } from './swimPractice.js';

/** たんぱく質の内訳(表示の順) */
export const PROTEIN_KINDS = [['powder', 'プロテイン'], ['staple', '主食'], ['dish', 'おかず'], ['meal', '一品もの']];
export const KIND_NAMES = { creatine: 'クレアチン', ...Object.fromEntries(PROTEIN_KINDS) };

/** 食事のボタン。sizes:[名前, g, 例(文の配列)] */
export const FOOD_GROUPS = [
  {
    kind: 'staple', name: '主食', sub: 'ご飯・パン',
    sizes: [
      ['大', 10, ['ご飯特盛(350g)、おにぎり3個、食パン6枚切り2枚、食パン4枚切り1枚、ロールパン3個、ベーグル1個、ナン1枚']],
      ['中', 5, ['ご飯大盛(250g)、おにぎり2個、切り餅2個、食パン6枚切り1枚、ロールパン2個、フランスパン2〜3切れ(60g)、あんパン1個、オートミール1食(30g)']],
      ['小', 3, ['ご飯普通(150g)、ご飯小盛(100g)、おにぎり1個、切り餅1個、ロールパン1個、クロワッサン1個、コーンフレーク1食(40g)']],
    ],
  },
  {
    kind: 'dish', name: 'おかず', sub: '肉・魚の例は生の重さ',
    sizes: [
      ['特大', 50, ['鶏もも肉 大1枚(300g)、鶏むね肉(皮なし)200g、ささみ4本、赤身ステーキ250g']],
      ['大', 40, ['鶏もも肉1枚(250g)、赤身ステーキ200g、ささみ3本、豚ヒレ肉180g、唐揚げ5個、まぐろの赤身・かつおのたたき150g']],
      ['中', 30, ['とんかつ1枚、豚のしょうが焼き(150g)、大きいハンバーグ(200g)、焼肉カルビ200g、さば半身、さば缶1缶、焼き鳥3本']],
      ['小', 20, ['鮭・ぶり1切れ、さんま1尾、あじの開き1枚、刺身5〜6切れ、ハンバーグ(150g)、霜降り和牛ステーキ200g、唐揚げ3個、肉野菜炒め、麻婆豆腐、木綿豆腐1丁(300g)、卵・ゆで卵3個、焼き鳥2本']],
      ['僅少', 10, ['ささみ1本、卵・ゆで卵2個、納豆2パック、豆腐半丁、ツナ缶1缶、ウインナー4本、ハム4枚、餃子5個、焼き鳥1本、ちくわ3本、枝豆1皿、ギリシャヨーグルト1個']],
      ['ちょい足し', 5, ['卵・ゆで卵1個、納豆1パック、牛乳・豆乳コップ1杯、ヨーグルト1皿、チーズ1〜2個、ハム2枚、ウインナー2本']],
    ],
  },
  {
    kind: 'meal', name: '一品もの', sub: '麺・丼など。1食分をまとめて1回',
    sizes: [
      ['大', 40, ['麺:チャーシュー麺大盛', 'ご飯:牛丼特盛、カツ丼大盛']],
      ['中', 30, ['麺:チャーシュー麺、つけ麺大盛、ちゃんぽん、カルボナーラ', 'ご飯:牛丼大盛、カツ丼、カツカレー、海鮮丼、にぎり寿司1人前', 'パン:ダブルチーズバーガー']],
      ['小', 20, ['麺:ラーメン、冷やし中華、焼きそば、肉うどん、天ぷらそば、鴨南蛮そば、ミートソース、ナポリタン', 'ご飯:牛丼並盛、親子丼、天丼、カレーライス、チャーハン、オムライス', '粉もの:お好み焼き']],
      ['僅少', 10, ['麺:ざるそば、かけそば、かけうどん、きつねうどん、月見うどん、そうめん2束、ペペロンチーノ、カップ麺', 'ご飯:卵かけご飯(ご飯普通・卵1個)', 'パンなど:ハンバーガー、サンドイッチ、肉まん1個']],
    ],
  },
];

const round1 = (v) => Math.round(v * 10) / 10;

/** 1日のたんぱく質の目標 g(整数)。体重がなければ null */
export function proteinTarget(kg, perKg) {
  return Number.isFinite(kg) && kg > 0 && Number.isFinite(perKg) && perKg > 0 ? Math.round(kg * perKg) : null;
}

/** 記録のまとめ。total はたんぱく質の記録が1件もなければ null(0g とは区別する) */
export function intakeSummary(rows) {
  const by = Object.fromEntries(PROTEIN_KINDS.map(([k]) => [k, 0]));
  let total = null;
  let creatine = false;
  for (const r of rows) {
    if (r.kind === 'creatine') creatine = true;
    else if (r.kind in by && Number.isFinite(r.grams)) { by[r.kind] = round1(by[r.kind] + r.grams); total = round1((total ?? 0) + r.grams); }
  }
  return { total, by, creatine };
}

/** 何日分かのまとめ。平均は、たんぱく質の記録がある日だけで出す → { average, proteinDays, creatineDays } */
export function periodSummary(rows) {
  const days = new Map();
  for (const r of rows) days.set(r.date, [...(days.get(r.date) || []), r]);
  const sums = [...days.values()].map(intakeSummary);
  const totals = sums.map((s) => s.total).filter((t) => t != null);
  return {
    average: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
    proteinDays: totals.length,
    creatineDays: sums.filter((s) => s.creatine).length,
  };
}

/* ---------- 推移(0.78.0。指標の「栄養」の欄と、重ねるグラフ) ---------- */

/** 重ねるグラフに出す週の、記録がある日数の下限(1〜2日だけの平均は、その週を表さないため) */
export const MIN_WEEK_DAYS = 4;

/** 日ごとのまとめ。記録のある日だけ、古い順 → [{ date, total(たんぱく質の記録がなければ null), creatine }] */
export function dailyIntakes(rows) {
  const days = new Map();
  for (const r of rows) { if (!days.has(r.date)) days.set(r.date, []); days.get(r.date).push(r); }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => { const s = intakeSummary(list); return { date, total: s.total, creatine: s.creatine }; });
}

/** 週(月曜日の日付)ごとの、記録がある日の平均。今日は途中なので数えない → [{ date, value, days }] 古い順 */
export function weeklyProtein(daily, today, minDays = 1) {
  const weeks = new Map();
  for (const d of daily) {
    if (d.total == null || d.date >= today) continue;
    const k = weekStart(d.date);
    if (!weeks.has(k)) weeks.set(k, []);
    weeks.get(k).push(d.total);
  }
  return [...weeks].filter(([, v]) => v.length >= minDays).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({ date, value: Math.round(v.reduce((x, y) => x + y, 0) / v.length), days: v.length }));
}

/** その日に使う体重:その日までで一番新しい記録。なければ一番古い記録。weights は [{ date, kg }] 古い順 */
export function weightAt(weights, date) {
  let hit = weights[0] || null;
  for (const w of weights) { if (w.date > date) break; hit = w; }
  return hit ? hit.kg : null;
}

/** 期間のまとめ(今日は途中なので数えない)。targetOf(date) はその日の目標 g(なければ null) */
export function nutritionStats(daily, { from = '', today, targetOf }) {
  const days = daily.filter((d) => d.date >= from && d.date < today);
  const p = days.filter((d) => d.total != null);
  const withTarget = p.filter((d) => targetOf(d.date) != null);
  return {
    average: p.length ? Math.round(p.reduce((a, d) => a + d.total, 0) / p.length) : null,
    proteinDays: p.length,
    reachedDays: withTarget.length ? withTarget.filter((d) => d.total >= targetOf(d.date)).length : null,
    creatineDays: days.filter((d) => d.creatine).length,
  };
}
