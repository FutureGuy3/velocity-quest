import { baarPlans } from './recordTypes.js';
// 水泳選手(スプリント)向けのルーティンのプリセット。選ぶと、自由に直せるルーティンとして作られる。
// 重さは空にしてあり、記録するときに前回の値が入る。休憩は秒。
// 書き方:種目 id、sets(セットの予定の配列)、pap、linkNext('superset' | 'pap' で次の種目とつなぐ)

const W = (reps, rest = 60, extra = {}) => ({ warmup: true, reps, restSec: rest, ...extra });
const S = (n, reps, rest, extra = {}) => Array.from({ length: n }, () => ({ warmup: false, reps, restSec: rest, ...extra }));

export const PRESETS = [
  {
    id: 'upper',
    name: '上半身',
    note: 'プル強化が中心。加重懸垂 → 自重懸垂(PAP ペア)、プルダウンとプッシュダウンのスーパーセット、フェイスプル、ショルダープレス',
    items: [
      { ex: 'back-pullup-weighted', sets: [W(5, 60, { added: 0 }), ...S(3, 3, 180)], pap: true, linkNext: 'pap' },
      { ex: 'back-pullup-bw', sets: S(1, 5, 120) },
      { ex: 'back-straight-arm-pulldown', sets: S(3, 10, 60), linkNext: 'superset' },
      { ex: 'arm-tri-pushdown', sets: S(3, 12, 60) },
      { ex: 'sh-face-pull', sets: S(2, 15, 60) },
      { ex: 'sh-db-press', sets: S(3, 8, 90) },
    ],
  },
  {
    id: 'lower',
    name: '下半身',
    note: 'スタートとキック。垂直跳びで調子を確かめ、疲れる前にジャンプ(アンクルホップ、ボックスジャンプ)、スミス・スクワット → スミスRDL(続けて)、ダンベルの片脚、キックの補強',
    items: [
      { ex: 'test-vertical-jump', sets: [] },
      { ex: 'plyo-ankle-hop', sets: Array.from({ length: 3 }, () => ({ warmup: false, contacts: 20, restSec: 60 })) },
      { ex: 'plyo-box-jump', sets: S(3, 3, 90) },
      { ex: 'leg-smith-squat', sets: [W(8, 60), W(5, 90), ...S(3, 3, 180)] },
      { ex: 'leg-smith-rdl', sets: S(3, 5, 120) },
      { ex: 'leg-db-bulgarian', sets: S(3, 6, 90) },
      { ex: 'leg-extension', sets: S(2, 12, 60) },
      { ex: 'glute-hip-adduction', sets: S(2, 15, 60) },
    ],
  },
  {
    id: 'full1',
    name: '全身1',
    note: 'パワー(スタート・プル)。立ち幅跳び、ジャンプスクワット、加重懸垂 → 自重懸垂(PAP ペア)、ヒップスラスト、ストレートアームプルダウン(速く)、体幹',
    items: [
      { ex: 'test-standing-long-jump', sets: [] },
      { ex: 'leg-bb-jump-squat', sets: [W(5, 60), ...S(4, 3, 120)] },
      { ex: 'back-pullup-weighted', sets: S(3, 3, 180), pap: true, linkNext: 'pap' },
      { ex: 'back-pullup-bw', sets: S(1, 5, 120) },
      { ex: 'glute-smith-hip-thrust', sets: S(3, 5, 120) },
      { ex: 'back-straight-arm-pulldown', sets: S(3, 6, 90) },
      { ex: 'core-hanging-leg-raise', sets: S(3, 10, 60) },
    ],
  },
  {
    id: 'full2',
    name: '全身2',
    note: '筋力と補強(キック・プル・ターン)。スクワット、ラットプルダウン、チェストプレス、レッグプレス、レッグカール、カーフレイズ、体幹',
    items: [
      { ex: 'test-vertical-jump', sets: [] },
      { ex: 'leg-smith-squat', sets: [W(8, 60), ...S(3, 5, 150)] },
      { ex: 'back-machine-pulldown', sets: S(3, 8, 90) },
      { ex: 'chest-machine-press', sets: S(3, 8, 90) },
      { ex: 'leg-press', sets: S(3, 10, 90) },
      { ex: 'leg-curl', sets: S(2, 12, 60) },
      { ex: 'leg-calf-raise', sets: S(2, 15, 60) },
      { ex: 'core-plank', sets: Array.from({ length: 2 }, () => ({ warmup: false, seconds: 45, restSec: 60 })) },
    ],
  },
];

/* ======================= 時期と目的で選ぶプリセット(段階3) =======================
 * 筋トレの経験がない人(まずはマスターズの仲間)が、①導入 → ②筋力 → ③パワー変換 → ④試合前 と順に進める。
 * 週2回のジムで A と B を交互に行う想定。中身は docs/stage3-plan.md の表に合わせる(依頼者が直す下書き)。
 */
// 肩のウォームアップと肩のケアの7種目(依頼者が決めた。0.31.0)
const SHOULDER_CARE = ['care-band-er', 'care-band-ir', 'care-band-scaption', 'care-band-pull-apart', 'care-band-y-raise', 'care-scap-pushup', 'care-scap-pullup'];

const T = (n, sec, rest) => Array.from({ length: n }, () => ({ warmup: false, seconds: sec, restSec: rest }));

export const PRESET_GROUPS = [
  {
    id: 'p1',
    title: '① 導入',
    period: '4〜6週',
    aim: 'フォームを覚え、筋肉と関節の土台を作る時期です。すべてマシンで、軽めの重さで回数を多めに行います(筋肥大寄り)。',
    rules: [
      '10〜12回 × 2〜3セット。最初の週は2セットで十分です',
      '重さは「あと2〜3回できる」くらい。限界まではやりません',
      '休憩は60〜90秒',
      '動きはゆっくり、正しいフォームで。痛みが出たらその種目はやめます',
      'マシンは軌道が決まっているので、フォームを覚えやすく安全です。重さはピンを差し替えるだけで変えられます。自重スクワットと体幹の種目はストレッチエリアで行います',
    ],
    next: '全部の種目を、フォームを崩さずに12回 × 3セットできるようになったら、② 筋力 に進みます。② では同じ種目を、重さを上げて回数を減らして行います。',
    presets: [
      {
        id: 'p1a', name: '導入A',
        note: '[マシン] レッグプレス、ラットプルダウン、チェストプレス、レッグカール [ストレッチ] プランク',
        items: [
          { ex: 'leg-press', sets: S(3, 12, 90) },
          { ex: 'back-machine-pulldown', sets: S(3, 12, 90) },
          { ex: 'chest-machine-press', sets: S(3, 12, 90) },
          { ex: 'leg-curl', sets: S(2, 12, 60) },
          { ex: 'core-plank', sets: T(2, 30, 60) },
        ],
      },
      {
        id: 'p1b', name: '導入B',
        note: '[ストレッチ] 自重スクワット [マシン] レッグプレス、アシスト懸垂、マシン・ローイング、バックエクステンション [ストレッチ] デッドバグ',
        items: [
          { ex: 'leg-bw-squat', sets: S(2, 10, 60) },
          { ex: 'leg-press', sets: S(3, 12, 90) },
          { ex: 'back-pullup-assist', sets: S(3, 10, 90) },
          { ex: 'back-machine-row', sets: S(3, 12, 90) },
          { ex: 'back-back-extension', sets: S(2, 12, 60) },
          { ex: 'core-dead-bug', sets: S(2, 10, 60) },
        ],
      },
    ],
  },
  {
    id: 'p2',
    title: '② 筋力',
    period: '6〜8週',
    aim: '重いものを挙げる力(最大筋力)を伸ばす時期です。① と同じマシンの種目で、回数を減らして重さを上げ、休憩を長くとります。',
    rules: [
      '5〜6回 × 3〜4セット。その日の最初の脚と背中の種目の前に、軽い重さでウォームアップを1セット',
      '重さは「あと1〜2回できる」くらい。毎回少しずつ(マシンはピン1つ分)上げます',
      '休憩は2〜3分。次のセットも同じ力が出せるように、しっかり休みます',
      '自重スクワット、ヒップリフト(片脚ずつ)、体幹の種目は、重さを足さずにフォームを確かめながら行います。バックエクステンションは、楽になったらプレートを抱えて重さを足します',
    ],
    next: '6〜8週たって重さの伸びがゆるやかになったら、③ パワー変換 に進みます。',
    presets: [
      {
        id: 'p2a', name: '筋力A',
        note: '[マシン] レッグプレス、ラットプルダウン、チェストプレス、レッグカール [ストレッチ] ヒップリフト(片脚)、プランク',
        items: [
          { ex: 'leg-press', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'back-machine-pulldown', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'chest-machine-press', sets: S(3, 6, 120) },
          { ex: 'leg-curl', sets: S(3, 8, 90) },
          { ex: 'glute-single-leg-bridge', sets: S(2, 10, 60) },
          { ex: 'core-plank', sets: T(2, 45, 60) },
        ],
      },
      {
        id: 'p2b', name: '筋力B',
        note: '[ストレッチ] 自重スクワット [マシン] レッグプレス、アシスト懸垂、マシン・ローイング、バックエクステンション [ストレッチ] デッドバグ',
        items: [
          { ex: 'leg-bw-squat', sets: S(2, 10, 60) },
          { ex: 'leg-press', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'back-pullup-assist', sets: [W(8, 60), ...S(4, 5, 150)] },
          { ex: 'back-machine-row', sets: S(3, 6, 120) },
          { ex: 'back-back-extension', sets: S(3, 8, 90) },
          { ex: 'core-dead-bug', sets: S(2, 10, 60) },
        ],
      },
    ],
  },
  {
    id: 'p3',
    title: '③ パワー変換',
    period: '4〜6週',
    aim: '② で伸ばした筋力を、スタートやプルの「速さ」に変える時期です。重い種目のすぐあとに、同じ向きの動きを軽く速く行う組み合わせ(PAP)を使います。',
    rules: [
      '重い種目(スミス・スクワット、アシスト懸垂)は3〜5回 × 3セット。1回1回を素早く。スミス・スクワットはここで初めて行うので、最初の週は軽い重さで形を覚え、速く動ける重さまで少しずつ上げます。アシスト懸垂は② と同じか少し軽く',
      '速い種目は全力で。動きが遅くなったら、その日はそこで止めます',
      'スクワットジャンプは、慣れたらダンベルを持って行ってもよい(重りは0から)',
      'PAP には2つのやり方があります。「PAP 交互」(スクワット ⇄ ジャンプ):重い1セット → 3分休む → ジャンプ1セット → 2分休む → 重い1セット … と交互に。同じ場所でできる組み合わせに使います。「PAP ペア」(懸垂 → プルダウン):重い種目を全セット(間は3分)終えてから、3分休んで速い種目に。マシンを行き来しないで済みます。どちらもアプリがタイマーと次の種目を出します',
      'バックエクステンションとグルートプレスは、下ろすときはゆっくり、上げるときは素早く',
      'ブロードジャンプ(前へ跳ぶ)は1本ずつ着地を止めて5本、間は1分。距離を測れる人は「立ち幅跳び」(試技)に入れ替えると、距離の推移が残ります',
      '回数を増やすより、1回の質を大事にします',
    ],
    next: '大会の1〜2週前になったら、④ 試合前 に切り替えます。',
    presets: [
      {
        id: 'p3a', name: 'パワーA(スタート)',
        note: '[フリー] スミス・スクワット ⇄ スクワットジャンプ(PAP 交互) [マシン] バックエクステンション(速く)、グルートプレス [フリー] ケーブル・ツイスト',
        items: [
          { ex: 'leg-smith-squat', sets: [W(8, 60), W(5, 90), ...S(3, 3, 180)], pap: true, linkNext: 'contrast' },
          { ex: 'plyo-squat-jump', sets: S(3, 3, 120) },
          { ex: 'back-back-extension', sets: S(2, 5, 120) },
          { ex: 'glute-machine-press', sets: S(3, 5, 120) },
          { ex: 'core-cable-twist', sets: S(2, 6, 60) },
        ],
      },
      {
        id: 'p3b', name: 'パワーB(プル)',
        note: '[マシン] アシスト懸垂 → マシン・ラットプルダウンを軽く速く(PAP) [フリー] ストレートアームプルダウン、トライセップス・プッシュダウン [ストレッチ] ブロードジャンプ',
        items: [
          { ex: 'back-pullup-assist', sets: S(3, 4, 180), pap: true, linkNext: 'pap' },
          { ex: 'back-machine-pulldown', sets: S(3, 5, 120) },
          { ex: 'back-straight-arm-pulldown', sets: S(2, 8, 90) },
          { ex: 'arm-tri-pushdown', sets: S(2, 8, 60) },
          { ex: 'plyo-broad-jump', sets: S(5, 1, 60) },
        ],
      },
    ],
  },
  {
    id: 'p4',
    title: '④ 試合前',
    period: '大会前の1〜2週',
    aim: '量を半分くらいに減らして疲れを抜き、キレ(速さ)だけを保つ時期です。',
    rules: [
      '3回 × 2セット。重さは③ と同じ。増やしません',
      'ジャンプや速い種目は、少ない本数を全力で',
      '大会の2〜3日前からはジムを休むか、ごく軽くします',
    ],
    next: '大会のあとは、目的に合わせて ① か ② に戻ります。',
    presets: [
      {
        id: 'p4a', name: '試合前',
        note: '[フリー] スミス・スクワット ⇄ スクワットジャンプ(PAP 交互) [マシン] アシスト懸垂 → マシン・ラットプルダウンを軽く速く(PAP)',
        items: [
          { ex: 'leg-smith-squat', sets: [W(5, 90), ...S(2, 3, 180)], pap: true, linkNext: 'contrast' },
          { ex: 'plyo-squat-jump', sets: S(2, 3, 120) },
          { ex: 'back-pullup-assist', sets: S(2, 3, 180), pap: true, linkNext: 'pap' },
          { ex: 'back-machine-pulldown', sets: S(2, 4, 120) },
        ],
      },
      {
        id: 'p4ex', name: '試合前EX',
        note: '筋トレに慣れた人向け。[フリー] スミス・スクワット ⇄ スクワットジャンプ(PAP 交互) [マシン] 加重懸垂 → 自重懸垂を素早く(PAP)。加重懸垂は、あと2回くらいできる余力を残せる重さで',
        items: [
          { ex: 'leg-smith-squat', sets: [W(5, 90), ...S(2, 3, 180)], pap: true, linkNext: 'contrast' },
          { ex: 'plyo-squat-jump', sets: S(2, 3, 120) },
          { ex: 'back-pullup-weighted', sets: S(2, 2, 180), pap: true, linkNext: 'pap' },
          { ex: 'back-pullup-bw', sets: S(2, 4, 120) },
        ],
      },
    ],
  },
  {
    id: 'care',
    title: 'ケア(肩・腱)',
    period: 'いつでも(ほかのメニューに足して)',
    aim: '水泳で負担のかかる肩まわりを整えるメニューです。短い時間で、ほかのメニューの最後や家でも行えます。',
    rules: [
      '肩の7種目は、どれも15回。トレーニングや泳ぐ前のウォームアップなら各1セット(種目の間は30秒)。ケアが目的なら、7種目を休まず続けて2周(1周ごとに1分休む)',
      '痛みのない範囲で行います',
      '腱(肘・肩・膝など)を強くする・痛みをやわらげる Baar プロトコルは、トレーニングに足す(最初に入ります)か、「Baar(日常)」でトレーニングから6時間以上あけて行います',
    ],
    next: '',
    presets: [
      {
        id: 'care-warmup', name: '肩のウォームアップ',
        note: '[ストレッチ] バンド・エクスターナル、バンド・インターナル、バンド・スキャプション、バンド・プルアパート、バンド・Yレイズ、スキャプラ・プッシュアップ [マシン] スキャプラ・プルアップ(懸垂のバーで)。各1セット',
        items: SHOULDER_CARE.map((ex) => ({ ex, sets: S(1, 15, 30) })),
      },
      {
        id: 'care1', name: '肩のケア',
        note: '[ストレッチ] バンド・エクスターナル、バンド・インターナル、バンド・スキャプション、バンド・プルアパート、バンド・Yレイズ、スキャプラ・プッシュアップ [マシン] スキャプラ・プルアップ(懸垂のバーで)。7種目を続けて2周(サーキット)',
        // 7種目をスーパーセットでつなぐ(続けて行い、最後の種目のあとに1分休んで2周目)
        items: SHOULDER_CARE.map((ex, i, a) => ({ ex, sets: S(2, 15, 60), ...(i < a.length - 1 ? { linkNext: 'superset' } : {}) })),
      },
      {
        id: 'baar-daily', name: 'Baar(日常)',
        note: 'Baar プロトコルだけの短いメニュー(10分ほど)。トレーニングから6時間以上あけて、家や職場で。道具がなくてもできる種目はガイドに',
        items: [
          { ex: 'care-baar-protocol', sets: baarPlans() },
        ],
      },
    ],
  },
  {
    id: 'expert',
    title: '経験者向け(スプリント)',
    period: '筋トレに慣れている人',
    aim: '筋力とパワーを組み合わせた、スプリントの選手向けのメニューです(段階1で作ったもの)。',
    rules: ['重さ・回数は自分の経験に合わせて直してください'],
    next: '',
    presets: PRESETS,
  },
];

/** id でプリセットを探す(グループをまたいで) */
export function findPreset(id) {
  for (const g of PRESET_GROUPS) for (const p of g.presets) if (p.id === id) return { group: g, preset: p };
  return null;
}
