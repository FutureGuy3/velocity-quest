// スイムのプリセット(段階3)。ガイド「マケボイ流、速く泳ぐための9つの原則」に沿った下書きで、依頼者が直す。
// 原則:全力(AO)は1本10秒程度(15m 前後)・十分に休む・1回の練習の全力の合計は80秒以内・速さが落ちたら打ち切る・全力泳は前半に。
// ブロックの形は js/domain/swimPractice.js(key は作るときに付ける)。距離で決めた AO には目安の秒数を入れ、AO の秒数を見積もれるようにする。

/** ブロックを作る(省略した項目は既定) */
const B = (category, count, distance, intensity, o = {}) => ({
  category, count, unit: 'distance', distance, seconds: null,
  intensity, intensityTo: 'H', interval: { type: 'none', sec: null },
  stroke: 'free', start: 'push', gear: 'none', gearOther: '', memo: '', ...o,
});
const rest = (sec) => ({ type: 'rest', sec });
const cycle = (sec) => ({ type: 'cycle', sec });

export const SWIM_PRESET_GROUPS = [
  {
    id: 's1',
    title: 'スプリント(全力の練習)',
    aim: '最高速度を上げる練習です。短い全力を、十分に休んで、少ない本数だけ行います。泳ぐ量は少なくし、1回の総距離は500m 以内にしています(マケボイ・メソッドでは、1週間に泳ぐのは1,300m ほど)。それ以上泳ぎたい人は、自分で足してください。',
    rules: [
      '全力(AO)は1本15m 前後(10秒程度)。1本ごとに完全に回復するまで休みます(1分30秒〜2分)',
      '全力の合計は1回の練習で80秒以内。練習の集計の「AO の秒数」で確かめます',
      '全力のタイムを測り、最初の3本の平均より3%遅くなったら、その日の全力泳は打ち切ります(アプリが知らせます)',
      '全力泳は、アップとドリルのあと、疲れる前に行います',
      '飛び込みができないプールでは、スタートを「壁を蹴って」に変えてください',
    ],
    presets: [
      {
        id: 'sp-basic', name: 'スピードの基本',
        note: 'アップ → ドリル → ビルド → 15m 全力(飛び込み5本・壁4本)→ ダウン。全力の合計 約76秒',
        blocks: [
          B('wup', 1, 200, 'E'),
          B('drill', 2, 25, 'E', { interval: rest(20), memo: 'フォームを確かめる' }),
          B('swim', 2, 25, 'build', { intensityTo: 'H', interval: rest(30) }),
          B('main', 5, 15, 'AO', { start: 'dive', seconds: 8, interval: rest(120), memo: 'タイムを測る' }),
          B('main', 4, 15, 'AO', { seconds: 9, interval: rest(90), memo: '壁を強く蹴って、浮き上がりまで全力' }),
          B('down', 1, 50, 'E'),
        ],
      },
      {
        id: 'sp-start', name: 'スタート強化',
        note: 'アップ → 飛び込みの練習 → ビルド → 15m 全力(飛び込み8本)→ ダウン。全力の合計 約64秒',
        blocks: [
          B('wup', 1, 200, 'E'),
          B('drill', 2, 25, 'E', { start: 'dive', interval: rest(45), memo: '飛び込みの形を確かめる(軽く)' }),
          B('swim', 2, 25, 'build', { intensityTo: 'H', interval: rest(30) }),
          B('main', 8, 15, 'AO', { start: 'dive', seconds: 8, interval: rest(120), memo: 'タイムを測る。遅くなったら打ち切る' }),
          B('down', 1, 50, 'E'),
        ],
      },
      {
        id: 'sp-turn', name: 'ターン・壁キック強化',
        note: 'アップ → キック → ビルド → ターンから15m 全力(6本)→ 10秒ダッシュ(3本)→ ダウン。全力の合計 約78秒',
        blocks: [
          B('wup', 1, 200, 'E'),
          B('kick', 2, 25, 'M', { interval: rest(20) }),
          B('swim', 2, 25, 'build', { intensityTo: 'H', interval: rest(30), memo: 'ターンを入れて' }),
          B('main', 6, 15, 'AO', { seconds: 8, interval: rest(90), memo: '手前から泳いでターン → 壁を蹴って15m を全力' }),
          { ...B('main', 3, 15, 'AO', { interval: rest(120), memo: '10秒間、全力で泳ぐ' }), unit: 'time', seconds: 10, distance: 15 },
          B('down', 1, 50, 'E'),
        ],
      },
    ],
  },
  {
    id: 's2',
    title: '試合前(調整)',
    aim: '大会の1週間前ごろの練習です。量をさらに減らして疲れを抜き、速さの感覚だけを保ちます。',
    rules: [
      '全力は少ない本数だけ(合計40秒ほど)',
      '大会の前日は、アップと数本の軽いスタートだけにします',
    ],
    presets: [
      {
        id: 'sp-taper', name: '試合前',
        note: 'アップ → ビルド → 15m 全力(飛び込み5本)→ ダウン。全力の合計 約40秒',
        blocks: [
          B('wup', 1, 200, 'E'),
          B('swim', 2, 25, 'build', { intensityTo: 'H', interval: rest(30) }),
          B('main', 5, 15, 'AO', { start: 'dive', seconds: 8, interval: rest(120), memo: 'レースのスタートの感覚で' }),
          B('down', 1, 50, 'E'),
        ],
      },
    ],
  },
  {
    id: 's3',
    title: '有酸素・回復(全力なし)',
    aim: '体をほぐし、回復を助ける軽い練習です。全力は入れません。筋トレや全力泳とは、日を分けるか、数時間以上あけます。',
    rules: [
      'きつくなりすぎない強さ(E〜M)で',
      'これ以上の量は、自分の出る種目に必要な範囲で、自分で足してください',
    ],
    presets: [
      {
        id: 'sp-aerobic', name: '有酸素・回復',
        note: 'アップ → 50m × 6(M、サイクル1:00)→ ダウン。全力なし',
        blocks: [
          B('wup', 1, 100, 'E'),
          B('swim', 6, 50, 'M', { interval: cycle(60) }),
          B('down', 1, 100, 'E'),
        ],
      },
    ],
  },
];
