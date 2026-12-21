// 初回起動時(と初期データの版が上がったとき)に、最初から入っている種目と器具を入れる。
// すでにある id は上書きしない(利用者の編集・非表示を壊さないため)。
// 最初から入っている種目は exercises.json の id をそのまま使う
// (どの端末で投入しても同じ id になり、段階3の同期で二重にならない)。
import { getMeta, setMeta, _seedInternals, renameSeriesTimingLabels } from './repo.js';

export const DEFAULT_GEAR = [
  { id: 'gear-smith', name: 'スミスマシン', barWeight: 15 },
  { id: 'gear-barbell', name: 'バーベル(オリンピックバー)', barWeight: 20 },
  // 版14:トラップバー(重さはジムで違うので、設定の「器具」で直す)
  { id: 'gear-trapbar', name: 'トラップバー', barWeight: 25 },
];

// 版15:ストレッチは動きながら行う(ダイナミックストレッチ)ので、記録の型を「時間」から「回数」に(依頼者)
const STRETCH_REPS_V15 = new Set(["sh-trx-hang-stretch", "sh-trx-streamline-stretch", "sh-bar-hang-stretch", "sh-bar-streamline-stretch", "sh-doorway-stretch", "sh-sleeper-stretch", "sh-wall-ir-stretch", "sh-wall-er-stretch", "care-foam-roller-ext", "care-sphinx"]);

// 版14:名前の変更(利用者が名前を変えていなければ新しい名前にする。記録は id でつながる)
// 版16:懸垂バーで行うストレッチは筋トレではないので、器具を「自重」から「その他」に
const BAR_STRETCH_OTHER_V16 = new Set(['sh-bar-hang-stretch', 'sh-bar-streamline-stretch']);
const RENAMES_V14 = {
  'glute-single-leg-bridge': ['シングルレッグ・ヒップリフト', 'ヒップリフト'],
  'leg-calf-raise': ['カーフレイズ', 'スミス・カーフレイズ'],
  'care-band-er': ['バンド・エクスターナルローテーション', 'バンド・エクスターナル'],
  'care-cable-er': ['ケーブル・エクスターナルローテーション', 'ケーブル・エクスターナル'],
  'care-cable-ir': ['ケーブル・インターナルローテーション', 'ケーブル・インターナル'],
};

const GEAR_BY_EQUIPMENT = { 'スミス': 'gear-smith', 'バーベル': 'gear-barbell' };

export async function seedIfNeeded() {
  const res = await fetch('./data/exercises.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('初期データを読み込めませんでした');
  const data = await res.json();
  const done = (await getMeta('seedVersion')) || 0;
  if (done >= data.version) return { added: 0 };

  const s = await _seedInternals();
  let added = 0;

  if (done === 0) {
    for (const g of DEFAULT_GEAR) await s.putGear({ ...g, builtin: true });
  } else if (done < 14 && !(await s.getGearRaw('gear-trapbar'))) {
    await s.putGear({ ...DEFAULT_GEAR.find((g) => g.id === 'gear-trapbar'), builtin: true });
  }

  for (const [i, e] of data.exercises.entries()) {
    const cur = await s.getExerciseRaw(e.id);
    if (cur) {
      // 版2で足した「水泳の目的」は、まだ持っていない種目にだけ入れる(利用者の編集は上書きしない)
      let upd = null;
      if (cur.builtin && cur.swim === undefined) upd = { ...(upd || cur), swim: e.swim || [] };
      // 版3:ダンベルの重さの刻みを 1kg に(初期値の 2kg・0.5kg のままの種目だけ。利用者が変えた刻みは残す)
      if (done < 3 && cur.builtin && cur.equipment === 'ダンベル' && [2, 0.5].includes(cur.increment)) upd = { ...(upd || cur), increment: 1 };
      // 版6:Baarプロトコルの器具を「その他」に(利用者が変えていなければ)
      if (done < 6 && cur.builtin && cur.id === 'care-baar-protocol' && cur.equipment === 'ダンベル') upd = { ...(upd || cur), equipment: 'その他' };
      // 版7:スパニッシュ・スクワットを秒数で行う種目(時間)に(利用者が変えていなければ)
      if (done < 7 && cur.builtin && cur.id === 'leg-spanish-squat' && cur.recordType === 'reps') upd = { ...(upd || cur), recordType: 'time' };
      // 版8:ケーブルの刻み 1.25kg を 2.5kg に(ボタンを 2.5・5・10 にそろえる。利用者が変えた刻みは残す)
      if (done < 8 && cur.builtin && cur.equipment === 'ケーブル' && cur.increment === 1.25) upd = { ...(upd || cur), increment: 2.5 };
      // 版13:スクワットジャンプを「自重+加重」に(重りを持って跳ぶこともあるため。重り0で自重。利用者が変えていなければ)
      if (done < 13 && cur.builtin && cur.id === 'plyo-squat-jump' && cur.recordType === 'reps') upd = { ...(upd || cur), recordType: 'bw_plus' };
      if (done < 14 && cur.builtin && RENAMES_V14[cur.id] && cur.name === RENAMES_V14[cur.id][0]) upd = { ...(upd || cur), name: RENAMES_V14[cur.id][1] };
      if (done < 15 && cur.builtin && STRETCH_REPS_V15.has(cur.id) && cur.recordType === 'time') upd = { ...(upd || cur), recordType: 'reps' };
      if (done < 16 && cur.builtin && BAR_STRETCH_OTHER_V16.has(cur.id) && cur.equipment === '自重') upd = { ...(upd || cur), equipment: 'その他' };
      // 版18:シーテッド・ツイストを左右で行う種目に(左右各5回)
      if (done < 18 && cur.builtin && cur.id === 'care-seated-twist' && !cur.unilateral) upd = { ...(upd || cur), unilateral: true };
      // 版20:ディップスを「ディップス(加重)」に(懸垂(加重)と同じ書き方。利用者が名前を変えていなければ。記録は id でつながる)
      if (done < 20 && cur.builtin && cur.id === 'chest-dips' && cur.name === 'ディップス') upd = { ...(upd || cur), name: 'ディップス(加重)' };
      if (upd) await s.putExercise(upd);
      continue;
    }
    await s.putExercise({
      id: e.id,
      name: e.name,
      bodyPart: e.bodyPart,
      subParts: [],
      equipment: e.equipment,
      recordType: e.recordType,
      unilateral: !!e.unilateral,
      increment: e.increment ?? null,
      restSec: e.restSec ?? 90,
      unit: e.unit ?? null,
      swim: e.swim || [],
      baar: !!e.baar,
      gearId: e.gearId ?? GEAR_BY_EQUIPMENT[e.equipment] ?? null,
      favorite: false,
      hidden: false,
      builtin: true,
      order: e.order ?? i,
    });
    added++;
  }
  // 版18:足首モビリティとシーテッド・ツイストを、時間ではなく回数で行う(0.39.0 のプリセットから作ったルーティンを直す)
  if (done > 0 && done < 18) {
    const REPS_V18 = { 'care-ankle-mobility': [2, 10], 'care-seated-twist': [1, 5] };
    for (const r of await s.listRoutinesRaw()) {
      let changed = false;
      const items = (r.items || []).map((it) => {
        const fix = REPS_V18[it.exerciseId];
        if (!fix || !(Number(it.workSec) > 0)) return it;
        changed = true;
        const { workSec, ...rest } = it;
        const restSec = it.setPlans?.[0]?.restSec ?? 0;
        return { ...rest, setPlans: Array.from({ length: fix[0] }, () => ({ warmup: false, reps: fix[1], restSec })) };
      });
      if (changed) await s.putRoutine({ ...r, items });
    }
  }
  // 版21(0.54.0):計測の表記を「手動(指)」「手動(SW)」に変えたので、自動で付いた系統の名前を直す
  if (done > 0 && done < 21) await renameSeriesTimingLabels();
  await setMeta('seedVersion', data.version);
  return { added };
}
