import { baarPlans } from './recordTypes.js';
// ルーティンのプリセット。選ぶと、自由に直せるルーティンとして作られる。
// 重さは空にしてあり、記録するときに前回の値が入る。休憩は秒。
// 書き方:種目 id、sets(セットの予定の配列)、pap、linkNext('superset' | 'pap' | 'contrast' で次の種目とつなぐ)

const W = (reps, rest = 60, extra = {}) => ({ warmup: true, reps, restSec: rest, ...extra });
const S = (n, reps, rest, extra = {}) => Array.from({ length: n }, () => ({ warmup: false, reps, restSec: rest, ...extra }));
/** 回数をセットごとに変える(5-4-3-2-1 など) */
const R = (repsList, rest) => repsList.map((reps) => ({ warmup: false, reps, restSec: rest }));

/* ======================= 時期と目的で選ぶプリセット(段階3) =======================
 * 筋トレの経験がない人(まずはマスターズの仲間)が、①導入・筋肥大 → ②最大筋力 → ③パワー変換 → ④試合前 と順に進める。
 * 週2回のジムで A と B を交互に行う想定。中身は docs/stage3-plan.md の表に合わせる(依頼者が直す下書き)。
 */
// 肩のウォームアップと肩のケアの7種目(依頼者が決めた。0.31.0)
const SHOULDER_CARE = ['care-band-er', 'care-band-ir', 'care-band-scaption', 'care-band-pull-apart', 'care-band-y-raise', 'care-scap-pushup', 'care-scap-pullup'];

// 時間で行う項目のセット(回数・重さなし。秒数は項目の workSec。0.39.0)
const TW = (n, rest) => Array.from({ length: n }, () => ({ warmup: false, restSec: rest }));
const T = (n, sec, rest) => Array.from({ length: n }, () => ({ warmup: false, seconds: sec, restSec: rest }));

export const PRESET_GROUPS = [
  // 0.34.0:ケアはどの時期でも使うので一番上に(依頼者の希望)
  {
    id: 'care',
    title: 'ケア',
    period: 'いつでも(ほかのメニューに足して)',
    aim: '水泳で負担のかかる肩・下半身・体幹を整えるウォームアップと、腱のケアのメニューです。短い時間で、トレーニングや泳ぐ前、家でも行えます。',
    rules: [
      'ウォームアップは、どれも休まずに続けて1周します(休憩は「なし」)',
      '「肩のケア・ウォームアップ」は7種目を15回ずつ。時間のある日や、大事な練習・試合の前は「(徹底版)」の16種目を',
      '「左右各5回」の種目は、左右それぞれ5回。足首モビリティは底屈・背屈を10回ずつ(2セット)',
      '痛みのない範囲で行います',
      '腱(肘・肩・膝など)を強くする・痛みをやわらげる Baar プロトコルは、トレーニングに足す(最初に入ります)か、「Baar(腱のケア、日常)」でトレーニングから6時間以上あけて行います',
    ],
    next: '',
    presets: [
      {
        // 0.39.0:「肩のウォームアップ」から名前を変え、休憩を「なし」に。「肩のケア」(2周のサーキット)は依頼者の判断で外した
        id: 'care-warmup', name: '肩のケア・ウォームアップ',
        note: '[ストレッチ] バンド・エクスターナル、バンド・インターナル、バンド・スキャプション、バンド・プルアパート、バンド・Yレイズ、スキャプラ・プッシュアップ [マシン] スキャプラ・プルアップ(懸垂のバーで)。各15回 × 1セット',
        items: SHOULDER_CARE.map((ex) => ({ ex, sets: S(1, 15, 0) })),
      },
      {
        // 0.33.0:依頼者のメニュー。16種目をスーパーセットでつなぎ、休まず続けて1周(0.34.0 で休憩を「なし」に)
        id: 'care-thorough', name: '肩のケア・ウォームアップ(徹底版)',
        note: '3-Wayアームスイング(全体の血流を上げる)、クロスボディ・ストレッチ(肩の後ろ)、ウォール・インターナルストレッチ(内旋。詰まり感がない範囲で)、前腕ピン＆ストレッチ(手首の回旋)、肘ピン＆ストレッチ(肘の曲げ伸ばし)、脇締めエクスターナル(負荷なしで関節の位置を整える)、オーバーヘッド・ラットストレッチ(前後)、オーバーヘッド・サイドラットストレッチ(左右)、TRX・スーパーマン、TRX・ストリームラインリーチ、ストレッチポール・エクステンション(5〜8か所をじっくり)、バンド・インターナル、バンド・エクスターナル、バンド・スキャプション、Yレイズ、スキャプラ・プッシュアップ(前鋸筋を働かせる)。16種目を休まず続けて1周',
        items: [
          ['care-arm-swing-3way', 30], ['sh-cross-body-stretch', 30], ['sh-wall-ir-stretch', 30], ['care-forearm-pin-stretch', 50],
          ['care-elbow-pin-stretch', 10], ['care-tucked-er', 30], ['sh-oh-lat-stretch', 30], ['sh-oh-side-lat-stretch', 30],
          ['sh-trx-superman', 30], ['sh-trx-streamline-reach', 30], ['care-foam-roller-ext', 8], ['care-band-ir', 15],
          ['care-band-er', 15], ['care-band-scaption', 15], ['care-y-raise', 15], ['care-scap-pushup', 15],
        ].map(([ex, reps], i, a) => ({ ex, sets: S(1, reps, 0), ...(i < a.length - 1 ? { linkNext: 'superset' } : {}) })),
      },
      {
        // 0.39.0:依頼者のメニュー
        id: 'care-lower-warmup', name: '下半身ウォームアップ',
        note: 'ハムストリングス・スクープ(左右各5回。もも裏〜ふくらはぎを動的に)、スタンディング・クワッド・ストレッチ(左右各5回。歩いて1歩ごとに足首をつかんで離す)、ワールド・グレイテスト・ストレッチ(左右各5回)、ワイドスタンス・サイドランジ(左右各5回。コサック・スクワットを浅く。内転筋と股関節の横の可動域)、足首モビリティ(底屈・背屈を各10回。キックとスタート台の準備)、プライオ・ポゴジャンプ(10回。足首の弾みで神経のスイッチを入れる)',
        items: [
          { ex: 'care-hamstring-scoop', sets: S(1, 5, 0) },
          { ex: 'care-standing-quad-stretch', sets: S(1, 5, 0) },
          { ex: 'care-worlds-greatest-stretch', sets: S(1, 5, 0) },
          { ex: 'care-wide-side-lunge', sets: S(1, 5, 0) },
          { ex: 'care-ankle-mobility', sets: S(2, 10, 0) },
          { ex: 'plyo-pogo', sets: S(1, 10, 0) },
        ],
      },
      {
        id: 'care-core-warmup', name: '体幹ウォームアップ',
        note: 'クランチ(15回)、プローン・コブラ(15回)、スフィンクス・ポーズ(5回)、シーテッド・ツイスト(左右各5回)、ホローボディー・フラッターキック(60回)',
        items: [
          { ex: 'core-crunch', sets: S(1, 15, 0) },
          { ex: 'care-prone-cobra', sets: S(1, 15, 0) },
          { ex: 'care-sphinx', sets: S(1, 5, 0) },
          { ex: 'care-seated-twist', sets: S(1, 5, 0) },
          { ex: 'core-hollow-flutter', sets: S(1, 60, 0) },
        ],
      },
      {
        id: 'baar-daily', name: 'Baar(腱のケア、日常)',
        note: 'Baar プロトコルだけの短いメニュー(10分ほど)。トレーニングから6時間以上あけて、家や職場で。道具がなくてもできる種目はガイドに',
        items: [
          { ex: 'care-baar-protocol', sets: baarPlans() },
        ],
      },
    ],
  },
  {
    id: 'p1',
    title: '① 導入・筋肥大',
    // 0.51.0:筋肥大の時期を足して期間を延ばした。0.52.0:回数・休憩を依頼者が直し、くり返す輪の説明に(依頼者と決めた)
    period: '8〜12週',
    aim: '筋力は「筋肉の太さ」と「神経がその筋肉をどれだけ使えるか」の掛け算で決まります。① では前半でフォームを覚え、後半で筋肉を太くして、② で伸ばす筋力の「器」を大きくします。すべてマシンで行います。',
    rules: [
      '前半(導入、2〜4週):「導入A・B」。10〜12回 × 2〜3セット(最初の週は2セットで十分)。重さは「あと2〜3回できる」くらい。休憩は60秒。動きはゆっくり、正しいフォームで',
      '後半(筋肥大、6〜8週):「筋肥大A・B」。8〜12回 × 3〜4セット。重さは「あと1〜2回できる」くらいまで近づける。休憩は60秒',
      '重さの上げ方:決めた回数を全セットできたら、次の回にピン1つ分上げます(自重の種目は、回数とフォームを保ちます)',
      '最初の数週の伸びは、主に神経が慣れたことによるものです。筋肉が太くなるのはそのあとなので、重さが順調に伸びていても、後半は最後まで続けます',
      '痛みが出たら、その種目はやめます',
      'マシンは軌道が決まっているので、フォームを覚えやすく安全です。重さはピンを差し替えるだけで変えられます。自重スクワットと体幹の種目はストレッチエリアで行います',
      'くり返すとき(② 〜 ④ のあとに戻ってきたとき):フォームを覚えているので導入は飛ばし、筋肥大A・B を8〜12週行います',
    ],
    next: '筋肥大A・B を決めた期間(初めての人は6〜8週、くり返すときは8〜12週)続けたら、② 最大筋力 に進みます。② では同じ種目を、重さを上げて回数を減らして行います。',
    presets: [
      {
        id: 'p1a', name: '導入A',
        note: '[マシン] レッグプレス、ラットプルダウン、チェストプレス、レッグカール [ストレッチ] プランク',
        items: [
          { ex: 'leg-press', sets: S(3, 12, 60) },
          { ex: 'back-machine-pulldown', sets: S(3, 12, 60) },
          { ex: 'chest-machine-press', sets: S(3, 12, 60) },
          { ex: 'leg-curl', sets: S(2, 12, 60) },
          { ex: 'core-plank', sets: T(2, 30, 60) },
        ],
      },
      {
        id: 'p1b', name: '導入B',
        note: '[ストレッチ] 自重スクワット [マシン] レッグプレス、アシスト懸垂、マシン・ローイング、バックエクステンション [ストレッチ] デッドバグ',
        items: [
          { ex: 'leg-bw-squat', sets: S(2, 10, 60) },
          { ex: 'leg-press', sets: S(3, 12, 60) },
          { ex: 'back-pullup-assist', sets: S(3, 12, 60) },
          { ex: 'back-machine-row', sets: S(3, 12, 60) },
          { ex: 'back-back-extension', sets: S(2, 12, 60) },
          { ex: 'core-dead-bug', sets: S(2, 10, 60) },
        ],
      },
      {
        // 0.51.0:自重スクワットを A に移し、B にもチェストプレス(6種目ずつ。週に背中12・胸7・脚8セット)
        id: 'p1c', name: '筋肥大A',
        note: '[ストレッチ] 自重スクワット [マシン] レッグプレス、ラットプルダウン、チェストプレス、レッグカール [ストレッチ] プランク',
        items: [
          { ex: 'leg-bw-squat', sets: S(2, 15, 60) },
          { ex: 'leg-press', sets: S(4, 10, 60) },
          { ex: 'back-machine-pulldown', sets: S(4, 10, 60) },
          { ex: 'chest-machine-press', sets: S(4, 10, 60) },
          { ex: 'leg-curl', sets: S(3, 10, 60) },
          { ex: 'core-plank', sets: T(2, 45, 60) },
        ],
      },
      {
        id: 'p1d', name: '筋肥大B',
        note: '[マシン] レッグプレス、アシスト懸垂、マシン・ローイング、チェストプレス、バックエクステンション [ストレッチ] デッドバグ',
        items: [
          { ex: 'leg-press', sets: S(4, 10, 60) },
          { ex: 'back-pullup-assist', sets: S(4, 10, 60) },
          { ex: 'back-machine-row', sets: S(4, 10, 60) },
          { ex: 'chest-machine-press', sets: S(3, 10, 60) },
          { ex: 'back-back-extension', sets: S(3, 15, 60) },
          { ex: 'core-dead-bug', sets: S(2, 15, 60) },
        ],
      },
    ],
  },
  {
    id: 'p2',
    title: '② 最大筋力',
    period: '6〜8週',
    aim: '① で太くした筋肉を、神経が使い切れるようにして、重いものを挙げる力(最大筋力)を伸ばす時期です。① と同じマシンの種目で、回数を減らして重さを上げ、休憩を長くとります。',
    rules: [
      '5〜6回 × 3〜4セット。その日の最初の脚と背中の種目の前に、軽い重さでウォームアップを1セット',
      '重さは「あと1〜2回できる」くらい。毎回少しずつ(マシンはピン1つ分)上げます',
      '休憩は2〜3分。次のセットも同じ力が出せるように、しっかり休みます',
      '自重スクワットと体幹の種目は、重さを足さずにフォームを確かめながら行います。バックエクステンションはプレートを抱えて重さを足し、10回できる重さで行います',
    ],
    next: '6〜8週たって重さの伸びがゆるやかになったら、今の筋肉を使い切ったしるしです。大会に向けては ③ パワー変換 に進みます。大会がまだ先なら、① の筋肥大A・B に戻って器を大きくしてから、もう一度 ② を行ってもかまいません。',
    presets: [
      {
        // 0.52.0:筋肥大A・B と同じ種目の並びに(依頼者と決めた。ヒップリフトはなくした)
        id: 'p2a', name: '最大筋力A',
        note: '[ストレッチ] 自重スクワット [マシン] レッグプレス、ラットプルダウン、チェストプレス、レッグカール [ストレッチ] プランク',
        items: [
          { ex: 'leg-bw-squat', sets: S(2, 15, 60) },
          { ex: 'leg-press', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'back-machine-pulldown', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'chest-machine-press', sets: S(3, 6, 120) },
          { ex: 'leg-curl', sets: S(3, 6, 120) },
          { ex: 'core-plank', sets: T(2, 45, 60) },
        ],
      },
      {
        id: 'p2b', name: '最大筋力B',
        note: '[マシン] レッグプレス、アシスト懸垂、マシン・ローイング、チェストプレス、バックエクステンション(加重) [ストレッチ] デッドバグ',
        items: [
          { ex: 'leg-press', sets: [W(10, 60), ...S(4, 6, 150)] },
          { ex: 'back-pullup-assist', sets: [W(8, 60), ...S(4, 6, 150)] },
          { ex: 'back-machine-row', sets: S(3, 6, 120) },
          { ex: 'chest-machine-press', sets: S(3, 6, 120) },
          { ex: 'back-back-extension', sets: S(3, 10, 90) },
          { ex: 'core-dead-bug', sets: S(2, 15, 60) },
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
        note: '[フリー] スミス・スクワット ⇄ スクワットジャンプ(PAP 交互) [マシン] バックエクステンション(加重・速く)、グルートプレス [フリー] ケーブル・ツイスト',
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
    next: '大会のあとは輪の始めに戻ります。次の大会まで間があれば ① の筋肥大A・B(導入は飛ばす)から、間が短ければ ② から始めます。',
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
    ],
  },
  {
    // 0.32.0:段階1の経験者向け(上半身・下半身・全身1・全身2)を、依頼者のマケボイ・プリセットに置き換えた
    id: 'expert',
    title: 'マケボイ式',
    period: '初心者厳禁',
    aim: 'マケボイの設計をもとに、一般のジムで行えるようにしたメニューです。A は加重懸垂を中心にした上半身、B はスタートの飛び込みを高める下半身の最大筋力と、背中を厚く支える水平に引く動きが中心です。',
    rules: [
      'A(土台構築)と B を交互に約3か月。そのあと A(最大筋力)と B を交互に行います',
      '加重懸垂はニュートラルグリップ(手のひらを向かい合わせ)で。肘が外へ開くのを防ぎ、水中のプルに近い角度で引けます',
      'A(最大筋力)の加重懸垂は 5-4-3-2-1回で、1セットごとに2.5kg ずつ上乗せします。そのあとバックオフとして 5回 × 3セット',
      'トラップバー・デッドリフト ⇄ カウンタームーブメントジャンプは PAP 交互で行います',
      'マケボイ式試合前は大会前の1〜2週に。高重量でも限界まで挙げず、加重懸垂はあと2〜3回できる余力を残す重さで。自重懸垂はできるだけ速く引きます',
      '器具がないときは、トレーニング中の「種目を変更する」で入れ替えます:トラップバー・デッドリフト → スミス・ルーマニアンデッドリフト、シールロー → マシン・ローイング、アブローラー → TRX・フォールアウト',
      'それぞれの種目のねらいは「考え方を読む」にあります',
    ],
    next: '',
    presets: [
      {
        id: 'mcevoy-a-base', name: 'マケボイ式A(土台構築)',
        note: 'スキャプラ・プルアップ、加重懸垂 4回 × 8セット、ダンベル・ベンチプレス、ストレートアームプルダウン、アブローラー、オーバーヘッドシュラッグ',
        items: [
          { ex: 'care-scap-pullup', sets: S(2, 8, 60) },
          { ex: 'back-pullup-weighted', sets: S(8, 4, 120) },
          { ex: 'chest-db-bench', sets: S(3, 8, 120) },
          { ex: 'back-straight-arm-pulldown', sets: S(3, 10, 90) },
          { ex: 'core-ab-roller', sets: S(3, 8, 90) },
          { ex: 'sh-db-oh-shrug', sets: S(2, 10, 60) },
        ],
      },
      {
        id: 'mcevoy-a-max', name: 'マケボイ式A(最大筋力)',
        note: 'スキャプラ・プルアップ、加重懸垂 5-4-3-2-1回、加重懸垂(バックオフ)5回 × 3セット、ダンベル・ベンチプレス、ストレートアームプルダウン、アブローラー、オーバーヘッドシュラッグ',
        items: [
          { ex: 'care-scap-pullup', sets: S(2, 8, 60) },
          { ex: 'back-pullup-weighted', sets: R([5, 4, 3, 2, 1], 180) },
          { ex: 'back-pullup-weighted', sets: S(3, 5, 120) },
          { ex: 'chest-db-bench', sets: S(3, 5, 150) },
          { ex: 'back-straight-arm-pulldown', sets: S(3, 8, 90) },
          { ex: 'core-ab-roller', sets: S(3, 8, 90) },
          { ex: 'sh-db-oh-shrug', sets: S(2, 10, 60) },
        ],
      },
      {
        id: 'mcevoy-b', name: 'マケボイ式B',
        note: 'トラップバー・デッドリフト ⇄ カウンタームーブメントジャンプ(PAP 交互)、ケトルベル・スイング、シールロー、加重懸垂 5回 × 3セット、ブルガリアンスクワット、ケーブル・ツイスト',
        items: [
          { ex: 'leg-trapbar-deadlift', sets: [W(5, 90), ...S(3, 5, 180)], pap: true, linkNext: 'contrast' },
          { ex: 'plyo-cmj', sets: S(3, 3, 120) },
          { ex: 'glute-kb-swing', sets: S(3, 10, 90) },
          { ex: 'back-bb-seal-row', sets: S(3, 6, 120) },
          { ex: 'back-pullup-weighted', sets: S(3, 5, 150) },
          { ex: 'leg-db-bulgarian', sets: S(3, 6, 120) },
          { ex: 'core-cable-twist', sets: S(2, 6, 60) },
        ],
      },
      {
        // 0.33.0:④ の「試合前EX」を置き換えた
        id: 'mcevoy-peak', name: 'マケボイ式試合前',
        note: 'トラップバー・デッドリフト 2回 × 2セット ⇄ カウンタームーブメントジャンプ 3回 × 2セット(PAP 交互)、加重懸垂 2回 × 2セット ⇄ 自重懸垂(高速)5回 × 2セット(PAP 交互)',
        items: [
          { ex: 'leg-trapbar-deadlift', sets: [W(5, 90), ...S(2, 2, 180)], pap: true, linkNext: 'contrast' },
          { ex: 'plyo-cmj', sets: S(2, 3, 120) },
          { ex: 'back-pullup-weighted', sets: S(2, 2, 180), pap: true, linkNext: 'contrast' },
          { ex: 'back-pullup-bw', sets: S(2, 5, 120) },
        ],
      },
    ],
  },
  {
    // 0.39.0:依頼者のメニュー。0.48.0 で「耐乳酸サーキット」に改名し、A・B を 12回の限界の重さで2種目を2周する形に置き換えた(依頼者)
    id: 'lactate',
    title: '耐乳酸サーキット',
    period: 'ジムの最後に',
    aim: '水中で乳酸トレーニングをしない代わりに、陸上で行います。全力で出せる力の持続力を高めるのが目的です。耐乳酸A(下半身)はマケボイ式A、耐乳酸B(上半身)はマケボイ式Bと組み合わせる。',
    rules: [
      '高重量のトレーニングの質を落とさないよう、ジムのセッションの最後に行います',
      'ペース配分をせず、最初から全力で。最後は乳酸がたまった状態で耐える時間になります',
      '2種目を交互に、種目の間は75秒休んで2周します(どちらの種目も 12回 × 2セット)',
      '重さは12回を完遂できる限界の重さです',
      '加重懸垂・加重ディップスを加重で12回完遂できなければ、自重でもアシストでもかまいません。トレーニング中の「種目を変更する」で、懸垂(自重)・懸垂アシストマシン・ディップス(アシスト)に入れ替えます(ディップス(加重)は重りなしで記録すれば自重)',
    ],
    next: '',
    presets: [
      {
        // 2種目を交互に2周。種目を順に並べ(A → B → A → B)、どのセットのあとも75秒休む
        // (スーパーセットでつなぐと種目の間に休憩をとらないため、並べて表す)
        id: 'lactate-lower', name: '耐乳酸A(下半身)',
        note: 'ダンベル・ゴブレットスクワット 12回、ダンベル・ヒップスラスト 12回を、種目の間に75秒休んで2周。重さは12回完遂できる限界の重さ',
        items: ['leg-db-goblet', 'glute-db-hip-thrust', 'leg-db-goblet', 'glute-db-hip-thrust'].map((ex) => ({ ex, sets: S(1, 12, 75) })),
      },
      {
        id: 'lactate-upper', name: '耐乳酸B(上半身)',
        note: '加重懸垂 12回、加重ディップス 12回を、種目の間に75秒休んで2周(加重懸垂 2セット、加重ディップス 2セット)。重さは12回完遂できる限界の重さ。加重で完遂できなければ、自重でもアシストでもよい',
        items: ['back-pullup-weighted', 'chest-dips', 'back-pullup-weighted', 'chest-dips'].map((ex) => ({ ex, sets: S(1, 12, 75) })),
      },
    ],
  },
];

/** id でプリセットを探す(グループをまたいで) */
export function findPreset(id) {
  for (const g of PRESET_GROUPS) for (const p of g.presets) if (p.id === id) return { group: g, preset: p };
  return null;
}
