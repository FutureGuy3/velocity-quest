// 指標の「推移を重ねて見る」のパターン(0.77.0)。保存するのは、系統A・B・表示方法・期間・代表値・点を線でつなぐ・隠した線。
// 置き場所は設定:overlayViews([{ id, name, view }])、overlayViewId(選んでいるパターン)。今の表示は overlay のまま。

/** 今の表示(overlay)から、パターンとして保存する分だけを取り出す(足りない項目は既定値) */
export function viewOf(ov = {}) {
  return {
    items: (ov.items || []).filter(Boolean).slice(0, 2).map((it) => ({ type: it.type, id: it.id ?? null })),
    mode: ov.mode || 'shape', range: ov.range ?? 180, rep: ov.rep || 'best', connect: ov.connect !== false,
    hidden: [...new Set(ov.hidden || [])].sort(),
  };
}

/** 2つの表示が同じか(隠した線の順番は問わない) */
export function sameView(a, b) { return JSON.stringify(viewOf(a)) === JSON.stringify(viewOf(b)); }

/** パターンの名前の案。labels は [{ short, long }]。短い名前が同じなら(同じ種目の条件ちがい)、長い名前にする */
export function viewName(labels) {
  const same = labels.length === 2 && labels[0].short === labels[1].short;
  return labels.map((l) => (same ? l.long : l.short)).join(' × ');
}

/** 表示の中の系統 fromId を toId に付け替える(null なら外す。重なれば1つに)。変わらなければ同じものを返す */
export function moveSeriesInView(view, fromId, toId) {
  const hit = (it) => it?.type === 'series' && it.id === fromId;
  if (!Array.isArray(view?.items) || !view.items.some(hit)) return view;
  const items = [];
  for (const it of view.items) {
    const x = hit(it) ? (toId ? { ...it, id: toId } : null) : it;
    if (x && !items.some((y) => y.type === x.type && y.id === x.id)) items.push(x);
  }
  return { ...view, items, hidden: [] };
}
