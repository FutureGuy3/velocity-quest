// 記録の型の定義(docs/design.md「記録の型と計算ルール」)
export const RECORD_TYPES = {
  weight_reps:   { label: '重量×回数',     fields: ['weight', 'reps'] },
  bw_plus:       { label: '自重+加重',     fields: ['added', 'reps'] },
  bw_minus:      { label: '自重−アシスト', fields: ['assist', 'reps'] },
  reps:          { label: '回数のみ',       fields: ['reps'] },
  time:          { label: '時間',           fields: ['seconds'] },
  weight_time:   { label: '重さ×秒数',     fields: ['weight', 'seconds'] },
  height_reps:   { label: '高さ×回数',     fields: ['heightCm', 'reps'] },
  contacts:      { label: '接地回数',       fields: ['contacts', 'seconds'] },
  distance_band: { label: '距離+バンド',   fields: ['distance', 'band'] },
  trials:        { label: '試技',           fields: ['attempts'] },
};

export const RECORD_TYPE_KEYS = Object.keys(RECORD_TYPES);

export function recordTypeLabel(key) {
  return RECORD_TYPES[key]?.label ?? key;
}

/** 片側の記録方式 */
/** 片側の記録方式:両側/片側(左右2段。重さは左右同じでも違ってもよい) */
export const SIDE_MODES = {
  both: '両側',
  split: '片側',
};

export const BODY_PARTS = ['胸', '背中', '肩', '腕', '脚', '臀部', '体幹', 'プライオ', 'ケア'];

/** 水泳の目的(部位とは別のしるし。1つの種目に複数付けられる) */
export const SWIM_TAGS = { start: 'スタート強化', turn: 'ターン強化', pull: 'プル強化', kick: 'キック強化' };

/** 休憩の既定値(秒)。種目を足したときはこの値から始める */
export const DEFAULT_REST_SEC = 60;
export const EQUIPMENT = ['スミス', 'バーベル', 'ダンベル', 'ケーブル', 'マシン', 'ケトルベル', '自重', 'バンド', 'TRX', 'その他'];

/** 感触(顔5段階) */
export const FACES = ['とてもきつい', 'きつい', 'ふつう', '良い', 'とても良い'];

/** 休憩タイマーの選択肢(秒)。null は任意 */
export const REST_PRESETS = [
  { label: '30秒', sec: 30 },
  { label: '1分', sec: 60 },
  { label: '90秒', sec: 90 },
  { label: '2分', sec: 120 },
  { label: '3分 PAP', sec: 180, pap: true },
  { label: '任意', sec: null },
];
export const PAP_REST_SEC = 180;

/**
 * Baar プロトコル(腱のアイソメトリック。K. Baar の研究による)
 * 1時間前にコラーゲン(ゼラチン)とビタミンC → 重さを持って一定の秒数止める。既定は 30秒 × 4セット、休憩2分。
 */
export const BAAR = { seconds: 30, restSec: 120, sets: 4, part: '肘', purpose: 'strength' };
/** 目的ごとのやり方と負荷の目安(ガイドの Baar の記事と合わせる) */
export const BAAR_MODES = {
  strength: {
    label: '強くする', seconds: 30, sets: 4, restSec: 120,
    load: '負荷:最後の数秒がきつい重さ(最大の力の7〜9割)。後半に少し震えるくらいでよい',
  },
  pain: {
    label: '痛みをやわらげる', seconds: 45, sets: 5, restSec: 120,
    load: '負荷:震えずに最後まで保てて、運動中の痛みが10段階で3以下の重さ(目標は最大の力の7割)。翌日に痛みが増えていなければ、少しずつ上げる',
  },
};
/** 適用できる主な部位(腱) */
export const BAAR_PARTS = ['肘', '肩(腱板)', '手首', '膝(膝蓋腱)', 'アキレス腱', '足首', '股関節(内転筋)', 'ハムストリング', '腰(背部)'];
/** Baar プロトコルの予定のセット */
export function baarPlans(purpose = 'strength') {
  const m = BAAR_MODES[purpose] || BAAR_MODES.strength;
  return Array.from({ length: m.sets }, () => ({ warmup: false, seconds: m.seconds, restSec: m.restSec }));
}

/** ルーティンの「予定の回数」の単位(記録の型ごと) */
export function planUnit(recordType) {
  switch (recordType) {
    case 'time': case 'weight_time': return '秒';
    case 'distance_band': return 'm';
    case 'trials': return '本';
    default: return '回';
  }
}
