// ガイドの原稿(docs/guide-src/)から、アプリが読む js/domain/guideMethod.js を作る。
// 使い方: node tools/guide/build.mjs
// 原稿を直したら、これを実行して js/domain/guideMethod.js を作り直し、js/version.js の版を上げる。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseText } from './parse.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const M = parseText(read('docs/guide-src/method-main.txt'), { mode: 'main' });
const A = parseText(read('docs/guide-src/method-articles.txt'), { mode: 'articles' });
const main = M.docs[0];

// 医療の注意(依頼者の指示で、栄養とカフェインの項目の終わりに付ける)
const NOTES = {
  '栄養戦略：プロテインとクレアチン': '量は一般的な目安で、医療の助言ではありません。腎臓の病気がある人、薬を飲んでいる人は、医師に相談してから取り入れてください。',
  'レース当日のカフェイン戦略': 'マケボイ選手が大会で使っている方法で、一般の人にすすめる量ではありません。医療の助言ではありません。多くとると動悸・不眠・胃の不調などが起きることがあります。心臓の病気や高血圧のある人、薬を飲んでいる人、妊娠中の人は医師に相談してください。',
};
// 参考文献(記事に出てくる考え方についての一般的な研究。マケボイ選手個人の資料ではない)
const REFS = [
  'Wilson JM, Marin PJ, Rhea MR, et al. Concurrent training: a meta-analysis examining interference of aerobic and resistance exercises. J Strength Cond Res. 2012;26(8):2293-2307.',
  'Schumann M, Feuerbacher JF, Sünkeler M, et al. Compatibility of concurrent aerobic and strength training for skeletal muscle size and function: an updated systematic review and meta-analysis. Sports Med. 2022;52(3):601-612.',
  'Morton RW, Murphy KT, McKellar SR, et al. A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults. Br J Sports Med. 2018;52(6):376-384.',
  'Kreider RB, Kalman DS, Antonio J, et al. International Society of Sports Nutrition position stand: safety and efficacy of creatine supplementation in exercise, sport, and medicine. J Int Soc Sports Nutr. 2017;14:18.',
  'Seitz LB, Haff GG. Factors modulating post-activation potentiation of jump, sprint, throw, and upper-body ballistic performances: a systematic review with meta-analysis. Sports Med. 2016;46(2):231-240.',
  'Guest NS, VanDusseldorp TA, Nelson MT, et al. International Society of Sports Nutrition position stand: caffeine and exercise performance. J Int Soc Sports Nutr. 2021;18:1.',
  'Behm DG, Chaouachi A. A review of the acute effects of static and dynamic stretching on performance. Eur J Appl Physiol. 2011;111(11):2633-2651.',
];
const REFS_NOTE = '記事に出てくる考え方(有酸素と筋トレの干渉、たんぱく質、クレアチン、PAP、カフェイン、静的ストレッチ)についての一般的な研究です。マケボイ選手個人についての資料ではありません。';
const DEFAULT_HEAD = ['しくみ', '特徴', '主に使う時間'];

// ---- 文中の飾り:**太字** と数式 → [種類, 文字] の並び ----
// 種類:t 文字 / b 太字 / i 数式の変数(斜体) / s 下付き
function tex(src) {
  const out = [];
  let s = src.trim()
    .replace(/\\propto/g, ' ∝ ').replace(/\\times/g, ' × ').replace(/\\cdot/g, ' · ')
    .replace(/\\approx/g, ' ≈ ').replace(/\\leq/g, ' ≤ ').replace(/\\geq/g, ' ≥ ')
    .replace(/\^\{?2\}?/g, '²').replace(/\^\{?3\}?/g, '³').replace(/\s+/g, ' ');
  const re = /([A-Za-z])(?:_\{?([A-Za-z0-9]+)\}?)?/g;
  let last = 0; let m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(['t', s.slice(last, m.index)]);
    out.push(['i', m[1]]);
    if (m[2]) out.push(['s', m[2]]);
    last = re.lastIndex;
  }
  if (last < s.length) out.push(['t', s.slice(last)]);
  return out;
}
function inline(t) {
  const parts = [];
  const re = /\\\\\(([\s\S]+?)\\\\\)|\\\(([\s\S]+?)\\\)|\$([^$]+)\$|\*\*(.+?)\*\*/g;
  let last = 0; let m;
  while ((m = re.exec(t))) {
    if (m.index > last) parts.push(['t', t.slice(last, m.index)]);
    if (m[4] != null) parts.push(['b', m[4]]);
    else parts.push(...tex(m[1] ?? m[2] ?? m[3]));
    last = re.lastIndex;
  }
  if (last < t.length) parts.push(['t', t.slice(last)]);
  // 飾りがなければ文字列のまま
  return parts.length === 1 && parts[0][0] === 't' ? parts[0][1] : parts;
}

// ---- 木構造 → アプリのブロック ----
function conv(b) {
  if (b.level) {
    const sec = { sec: inline(b.title), level: b.level, children: b.children.map(conv) };
    if (b.star) sec.fold = true;
    if (NOTES[b.title]) sec.children.push({ note: NOTES[b.title] });
    return sec;
  }
  if (b.p != null) return { p: inline(b.p) };
  if (b.h4) return { h4: inline(b.h4) };
  if (b.ul) {
    return { ul: b.ul.map((x) => {
      const it = { text: inline(x.text) };
      if (x.more) it.more = x.more.map(inline);
      if (x.sub) it.sub = x.sub.map((y) => inline(y.text));
      return it;
    }) };
  }
  if (b.ol) return { ol: b.ol.map(inline), start: b.start || 1 };
  if (b.table) return { table: { head: b.head || DEFAULT_HEAD, rows: b.rows.map((r) => r.map(inline)) } };
  if (b.links) return { links: b.links };
  throw new Error('知らないブロック: ' + JSON.stringify(b).slice(0, 80));
}

const names = new Set(A.docs.map((d) => d.title));
const missing = [...M.log.links, ...A.log.links].filter((l) => !names.has(l.name));
if (missing.length) throw new Error('別記事が見つからないリンク: ' + missing.map((l) => l.name).join(' / '));

const data = {
  title: main.title,
  lead: main.lead.map(inline),
  blocks: [
    ...main.root.children.map(conv),
    { sec: '参考文献', level: 1, fold: true, children: [{ p: REFS_NOTE }, { refs: REFS }] },
  ],
  articles: Object.fromEntries(A.docs.map((d) => [d.title, d.root.children.map(conv)])),
};

const out = `// 自動で作ったファイル。直接直さない。
// 元:docs/guide-src/method-main.txt と method-articles.txt。作り直し:node tools/guide/build.mjs
// ブロック:{ sec, level, fold, children } 見出しと中身(fold はタップで開く) / { p } / { h4 } 小見出し / { ul: [{ text, more, sub }] } / { ol, start }
//   / { table: { head, rows } } / { links: [別記事名] } / { note } 注意 / { refs } 参考文献
// 文字は文字列か、[種類, 文字] の並び(t 文字 / b 太字 / i 数式の変数 / s 下付き)
export const METHOD = ${JSON.stringify(data, null, 1)};
`;
writeFileSync(join(root, 'js/domain/guideMethod.js'), out);
console.log('ok', 'blocks', data.blocks.length, 'articles', Object.keys(data.articles).length, 'links', M.log.links.length + A.log.links.length, 'bytes', out.length);
