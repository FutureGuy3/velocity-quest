// スイムのプリセット(段階3)。文章とメニューは依頼者が決めたもの(2026-12-05)。
// 原則:全力(AO)は1本10秒程度・1本ごとに3分以上(完全に回復するまで)休む・1回の全力の合計は80秒以内。
// タイム計測(25m)は1本15秒ほどになり「10秒程度」から外れるが、タイムを測るために許容する(依頼者)。
// アップ・ドリル・ダウンは距離と本数を空にしておき、泳ぐ人が決める。メインは AO、アップ・ダウンは E、ドリルは H。
// ブロックの形は js/domain/swimPractice.js(key は作るときに付ける)。AO には全力泳の目安秒数を入れ、AO の秒数を見積もれるようにする。

/** ブロックを作る(省略した項目は既定。飛び込みの指定がなければ壁を蹴って) */
const B = (category, count, distance, intensity, o = {}) => ({
  category, count, unit: 'distance', distance, seconds: null,
  intensity, intensityTo: 'H', interval: { type: 'none', sec: null },
  stroke: 'free', strokeOther: '', start: 'push', gear: 'none', gearOther: '', suit: 'practice', tempo: null, memo: '', ...o,
});
const rest = (sec) => ({ type: 'rest', sec });

/** 空のブロック(本数・距離は泳ぐ人が入れる) */
const UP = () => B('wup', null, null, 'E');
const DRILL = () => B('drill', null, null, 'H');
const DOWN = () => B('down', null, null, 'E');

export const SWIM_PRESET_GROUPS = [
  {
    id: 's1',
    title: 'スプリント練習',
    aim: 'メインセットは、トップスピードを引き上げるための練習です。1本あたり10秒程度の短い全力泳を複数本泳ぎます。1本ごとのレストは最低でも3分以上、完全に回復できたと感じるまで休みます。全力泳のトータルは80秒以内におさえます。タイム計測時はタイムが同日の最速タイムから3％以上遅くなった場合、フォームが乱れたと感じた場合、疲れを感じた場合は、途中で打ち切ります。強度が非常に高いので泳げる距離は非常に短くなります。80秒ルールの下では、25mを10秒で泳げる人でもメインセットで200mを超えて泳ぐことはできません。',
    rules: [
      '水中アップの距離は各自が設定してください。陸上で完全に準備できていれば0でも構いません。',
      '水中ダウンの距離は各自が設定してください。マケボイは水中ダウンを行いません。',
      '練習ごとに泳いだ全力泳の秒数と距離を記録集計できます。全力泳を含むブロックでは「全力泳の目安秒数」を入力してください。',
    ],
    presets: [
      {
        id: 'sp-normal', name: 'スプリント(通常)',
        note: 'メイン 15m × 8(壁を蹴って)・レスト3分。全力の合計 約80秒',
        blocks: [UP(), DRILL(), B('main', 8, 15, 'AO', { seconds: 10, interval: rest(180) }), DOWN()],
      },
      {
        id: 'sp-timed', name: 'スプリント(タイム計測)',
        note: 'メイン 25m × 4(壁を蹴って)・レスト8分(完全に回復するまで。15分でもよい)。全力の合計 約60秒',
        blocks: [UP(), DRILL(), B('main', 4, 25, 'AO', { seconds: 15, interval: rest(480) }), DOWN()],
      },
      {
        id: 'sp-race', name: 'レース当日',
        note: 'メイン 15m × 2(飛び込み)・レスト3分。全力の合計 約20秒',
        blocks: [UP(), DRILL(), B('main', 2, 15, 'AO', { start: 'dive', seconds: 10, interval: rest(180) }), DOWN()],
      },
    ],
  },
];
