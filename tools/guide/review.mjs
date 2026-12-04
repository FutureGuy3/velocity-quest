// 確認ページ:マケボイ流スプリントの方法論(改訂版)
import { readFileSync, writeFileSync } from 'node:fs';
import { parseText } from './parse.mjs';
const [, , mainPath, artPath, out] = process.argv;
const M = parseText(readFileSync(mainPath, 'utf8'), { mode: 'main' });
const A = parseText(readFileSync(artPath, 'utf8'), { mode: 'articles' });
const main = M.docs[0];
const arts = A.docs;
const artId = new Map(arts.map((d, i) => [d.title, `art${i + 1}`]));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- 数式(LaTeX)→ 文字 ----
const mathLog = [];
function tex(src) {
  let s = src.trim();
  const sym = { '\\propto': '∝', '\\times': '×', '\\cdot': '·', '\\approx': '≈', '\\leq': '≤', '\\geq': '≥' };
  const sup = { '2': '²', '3': '³' };
  let html = esc(s)
    .replace(/\\(propto|times|cdot|approx|leq|geq)/g, (m) => ` ${sym[m]} `)
    .replace(/([A-Za-z])_\{?([A-Za-z0-9]+)\}?/g, '<i>$1</i><sub>$2</sub>')
    .replace(/\^\{?([23])\}?/g, (m, d) => sup[d])
    .replace(/(^|[\s(])([a-zA-Z])(?=[\s²³)]|$)/g, '$1<i>$2</i>')
    .replace(/\s+/g, ' ').trim();
  return html;
}
let curWhere = '';
function inline(t) {
  // 数式を先に取り出す
  const parts = [];
  const re = /\\\\\(([\s\S]+?)\\\\\)|\\\(([\s\S]+?)\\\)|\$([^$]+)\$/g;
  let last = 0; let m;
  while ((m = re.exec(t))) {
    parts.push({ s: t.slice(last, m.index) });
    const src = m[1] ?? m[2] ?? m[3];
    const html = tex(src);
    mathLog.push({ raw: m[0], html, where: curWhere });
    parts.push({ math: html });
    last = re.lastIndex;
  }
  parts.push({ s: t.slice(last) });
  return parts.map((p) => p.math ? `<span class="math">${p.math}</span>` : esc(p.s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')).join('');
}

// ---- 原稿のずれの手直し(確認一覧に出す) ----
const SPLIT_LEAD = 'ストリームラインの抵抗削減と関節保護';

const DEFAULT_HEAD = ['しくみ', '特徴', '主に使う時間'];
function block(b) {
  if (b.level) {
    curWhere = b.title;
    const tag = b.level === 1 ? 'h2' : b.level === 2 ? 'h3' : 'h4';
    const inner = b.children.map(block).join('\n');
    if (b.star) {
      return `<details class="fold l${b.level}"><summary><${tag}>${inline(b.title)}</${tag}><span class="chev" aria-hidden="true"></span></summary><div class="fold-body">${inner}</div></details>`;
    }
    return `<section class="sec l${b.level}"><${tag}>${inline(b.title)}</${tag}>${inner}</section>`;
  }
  if (b.p != null) {
    if (b.p.startsWith(SPLIT_LEAD) && b.p.length > SPLIT_LEAD.length) {
      return `<p class="leadline">${esc(SPLIT_LEAD)}</p><p>${inline(b.p.slice(SPLIT_LEAD.length))}</p>`;
    }
    return `<p>${inline(b.p)}</p>`;
  }
  if (b.h4) return `<p class="minor">${inline(b.h4)}</p>`;
  if (b.ul) return `<ul>${b.ul.map((x) => `<li${x.text.startsWith('⇒') ? ' class="arrow"' : ''}>${inline(x.text)}${(x.more || []).map((y) => `<span class="more">${inline(y)}</span>`).join('')}${x.sub ? `<ul>${x.sub.map((y) => `<li>${inline(y.text)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`;
  if (b.ol) return `<ol start="${b.start || 1}">${b.ol.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`;
  if (b.table) {
    const head = b.head || DEFAULT_HEAD;
    return `<div class="tw"><table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((x) => `<td>${inline(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  if (b.links) {
    return `<div class="links"><span class="lbl">詳しく</span>${b.links.map((n) => `<button type="button" class="artlink" data-art="${artId.get(n) || ''}"${artId.get(n) ? '' : ' disabled'}><span>${esc(n)}</span><span class="go" aria-hidden="true">›</span></button>`).join('')}</div>`;
  }
  return '';
}

const mainHtml = `<p class="lead">${main.lead.map(inline).join('</p><p class="lead">')}</p>` + main.root.children.map(block).join('\n');
const artHtml = arts.map((d) => { curWhere = `別記事「${d.title}」`; return `<template id="${artId.get(d.title)}" data-title="${esc(d.title)}">${d.root.children.map(block).join('\n')}</template>`; }).join('\n');

// ---- 確認の一覧 ----
const names = new Set(arts.map((d) => d.title));
const allLinks = [...M.log.links.map((l) => ({ ...l, from: '本文' })), ...A.log.links.map((l) => ({ ...l, from: '別記事' }))];
const linked = new Set(allLinks.map((l) => l.name));
const unlinked = arts.filter((d) => !linked.has(d.title)).map((d) => d.title);
const starRows = M.log.stars.map((s) => `<li><span class="lv">${['', '章', '中', '小'][s.level]}</span>${esc(s.title)}</li>`).join('');
const linkRows = allLinks.map((l) => `<tr><td>${esc(l.where)}</td><td>${esc(l.name)}</td><td class="${names.has(l.name) ? 'ok' : 'ng'}">${names.has(l.name) ? '見つかった' : '見つからない'}</td></tr>`).join('');
const orderRows = [...M.log.orders.map((o) => ({ ...o, f: '本文' })), ...A.log.orders.map((o) => ({ ...o, f: '別記事' }))].map((o) => `<tr><td>${esc(o.f)}</td><td>《注文》${esc(o.text)}</td><td>${esc(o.did)}${o.table ? '。見出しの行がないので「しくみ/特徴/主に使う時間」を補った' : ''}</td></tr>`).join('');
const mathRows = mathLog.map((m) => `<tr><td>${esc(m.where)}</td><td><code>${esc(m.raw)}</code></td><td class="math">${m.html}</td><td>A</td></tr>`).join('');

const diffs = [
  ['1回の練習の距離', '別記事「超低ボリューム泳」:通常400〜500m、短い日150〜300m、多くても1,500m を超えない / 別記事「超低ボリューム泳の背景」:200〜500m / 別記事「スプリントと中長距離泳は別物」:500m 程度', '12/2 に確認:ふだん200〜500m(少ない日150〜200m)'],
  ['1週間の距離', '別記事「水泳技術とパワーの関係性」「超低ボリューム泳」「背景」:1.5〜3km', '12/2 に確認:1,300m 未満(多くても2,000〜3,000m)'],
  ['ウォームアップの距離', '別記事「超低ボリューム泳」:見出しは「約300m」、本文は「およそ350m前後」', ''],
  ['メインの全力の本数', '本文「メイン練習」:4〜6本 / 別記事「超低ボリューム泳」:6〜8本', ''],
  ['80秒を距離にすると', '本文「メイン練習」:約150〜200m / 別記事「超低ボリューム泳」:約200m 以下、約120〜150m / 別記事「特異性の原則」:200m 程度', ''],
  ['ストロークレート', '本文「ストロークレート」:62〜65回/分 / 別記事「スプリントと中長距離泳は別物」:60〜63回/分', ''],
  ['15m 通過タイム', '本文「入水ストリームライン」:約5.4〜5.6秒 → 5.1秒台前半 / 本文「スタート&ブレイクアウト」:5.6秒 → 5.16秒', ''],
  ['加重懸垂の重さ', '本文「関節保護」:自重+30〜60kg 以上 / 別記事「マケボイ式筋トレ」ほか:+70〜75kg', ''],
  ['スイムの回数', '別記事「超低ボリューム泳」:週1〜3回 / 別記事「週間スケジュール」:冒頭は「週2回の超高強度スイム」、内訳は週3回(高強度2+技術1)', ''],
  ['全力のあいだの休み', '本文「スプリントは疲れの無い状態で」:8〜12分 / 別記事「超低ボリューム泳」:数分間', ''],
];
const diffRows = diffs.map(([k, a, b]) => `<tr><td>${esc(k)}</td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('');

const html = `<title>方法論の確認</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Noto+Sans+JP:wght@400;500;700&display=swap" rel="stylesheet">
<style>
/* VOICE everyday:アプリのガイドの原稿を、依頼者が確かめる
   IDEA アプリのガイド画面そのもの(黒とオレンジ)。上に「確認してほしいこと」の束、下に記事をアプリと同じ動きで
   PICTURE 記事の本体:★は閉じた折りたたみ、☆はタップで上に重なる別記事
   COLOUR 背景 #0B0B0C / カード #161618 / アクセント #FF6A1A、確認は黄 #FFB020
   TYPE Barlow Condensed(数字)+ Noto Sans JP
   LAYOUT 1列 760px。スマホでは確認の表を縦積みに */
:root{color-scheme:light dark;--bg:light-dark(#F6F5F3,#0B0B0C);--card:light-dark(#FFFFFF,#161618);--deep:light-dark(#EFEDEA,#0F0F11);--line:light-dark(#DDDAD5,#2A2A2E);--ink:light-dark(#18181B,#F4F4F5);--sub:light-dark(#5B5B63,#A1A1AA);--acc:light-dark(#D9530A,#FF6A1A);--ok:light-dark(#0E8A57,#3DDC97);--ng:light-dark(#C0262D,#FF6B6B);--ask:light-dark(#8A5A00,#FFB020)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{background:var(--bg);color:var(--ink);font:16px/1.8 "Noto Sans JP",system-ui,sans-serif;overflow-x:clip;margin:0}
.wrap{max-width:760px;margin:0 auto;padding-block:24px 80px;padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
h1{font-size:28px;line-height:1.3;margin:0 0 6px}
.intro{color:var(--sub);margin:0 0 18px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:14px;margin-bottom:12px;overflow:hidden}
.panel>summary{list-style:none;cursor:pointer;padding:14px 16px;min-height:48px;display:flex;align-items:center;gap:10px;font-weight:700}
.panel>summary::-webkit-details-marker{display:none}
.panel>summary .n{margin-left:auto;font:700 20px/1 "Barlow Condensed",sans-serif;color:var(--acc)}
.panel.ask>summary{color:var(--ask)}
.panel .pb{padding:0 16px 16px;font-size:15px}
.panel .pb p{margin:6px 0}
.panel ol.q{padding-left:1.3em;margin:6px 0}
.panel ol.q>li{margin:10px 0}
.tw{overflow-x:auto;margin:10px 0}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{border-bottom:1px solid var(--line);padding:7px 6px;text-align:left;vertical-align:top}
th{color:var(--sub);font-weight:500;white-space:nowrap}
td.ok{color:var(--ok);white-space:nowrap;font-weight:700}
td.ng{color:var(--ng);white-space:nowrap;font-weight:700}
code{font-size:13px;overflow-wrap:anywhere}
.math{font-family:"Times New Roman",serif;font-size:1.08em;white-space:nowrap}
ul.stars{list-style:none;margin:6px 0;padding:0;display:grid;gap:4px}
ul.stars li{display:flex;gap:8px;align-items:baseline}
.lv{font-size:12px;color:var(--sub);border:1px solid var(--line);border-radius:4px;padding:0 5px;flex-shrink:0}
.divider{margin:28px 0 12px;font-size:13px;color:var(--sub);display:flex;align-items:center;gap:10px}
.divider::before,.divider::after{content:"";flex:1;border-top:1px solid var(--line)}
/* 記事(アプリのガイド画面に合わせる) */
.article{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 16px 24px}
.article .atitle{font-size:24px;line-height:1.35;margin:0 0 10px}
.article p{margin:8px 0}
.article p.lead{color:var(--sub)}
.article h2{font-size:20px;line-height:1.45;margin:0;color:var(--acc)}
.article h3{font-size:17px;line-height:1.5;margin:0}
.article h4{font-size:16px;line-height:1.5;margin:0}
.sec.l1{margin-top:30px;padding-top:14px;border-top:2px solid var(--acc)}
.sec.l1>h2{margin-bottom:6px}
.sec.l2{margin-top:20px}
.sec.l2>h3{margin-bottom:4px}
.sec.l3{margin-top:14px;padding-left:10px;border-left:2px solid var(--line)}
.fold{margin-top:14px;border:1px solid var(--line);border-radius:12px;background:var(--deep)}
.fold>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:12px 14px;min-height:48px}
.fold>summary::-webkit-details-marker{display:none}
.fold>summary>*:first-child{flex:1}
.chev{width:10px;height:10px;border-right:2px solid var(--sub);border-bottom:2px solid var(--sub);transform:rotate(45deg);margin-top:-4px;transition:transform .15s;flex-shrink:0}
.fold[open]>summary .chev{transform:rotate(225deg);margin-top:4px}
.fold-body{padding:0 14px 14px}
.fold .fold{background:var(--card)}
.minor{font-weight:700;margin-top:16px!important}
.leadline{font-weight:700;color:var(--sub);font-size:14px}
.article ul,.article ol{margin:8px 0;padding-left:1.2em}
.article li{margin:5px 0}
.article li.arrow{list-style:none;margin-left:-1.2em}
.article li .more{display:block;color:var(--sub);font-size:15px}
.links{margin:10px 0 6px;display:grid;gap:6px}
.links .lbl{font-size:12px;color:var(--sub)}
.artlink{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--acc);font:inherit;font-size:15px;font-weight:700;text-align:left;cursor:pointer}
.artlink span:first-child{flex:1}
.artlink .go{font-size:20px;line-height:1}
.artlink:disabled{color:var(--ng)}
/* 別記事(上に重ねて開く) */
.ov{position:fixed;inset:0;z-index:10;background:var(--bg);display:flex;flex-direction:column}
.ov-head{display:flex;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 8px) max(16px,env(safe-area-inset-right,0px)) 8px max(16px,env(safe-area-inset-left,0px));border-bottom:1px solid var(--line);background:var(--card)}
.ov-head .t{flex:1;font-weight:700;line-height:1.4}
.ov-head .k{display:block;font-size:12px;color:var(--sub);font-weight:500}
.ov-close{min-width:44px;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--deep);color:var(--ink);font:inherit;font-weight:700;padding:0 12px;cursor:pointer}
.ov-body{overflow-y:auto;flex:1;padding:16px max(16px,env(safe-area-inset-right,0px)) 40px max(16px,env(safe-area-inset-left,0px))}
.ov-body .article{max-width:760px;margin:0 auto}
@media(max-width:600px){table{font-size:13px}th,td{padding:6px 4px}h1{font-size:24px}}
</style>
<div class="wrap">
<h1>方法論の確認</h1>
<p class="intro">いただいた本文と別記事集を、決めた印で読み取った結果です。下の記事は、アプリでの見え方と同じ動きにしてあります(★は折りたたみ、☆は上に重ねて開く)。まだアプリには入れていません。</p>

<details class="panel ask" open><summary>返事がほしいこと<span class="n">4</span></summary><div class="pb"><ol class="q">
<li><b>以前「使わない」と決めた案と似た内容が入っています。</b>12/3 に、混ざったソースにもとづくとして捨てた案(努力度70〜90%のドリル、キック単独練習の禁止、スプリント・フロート・スプリント、ウォール・シュラッグなど)と、次の箇所が重なります。一掃したソースで確かめた内容なら、このままで構いません。
<ul><li>本文「スプリント・フロート・スプリント(ギアチェンジ練習)」と、別記事「水中で耐乳酸トレーニングをしない…」の同じ名前の話</li><li>別記事「新しい技術を習得するには」の「努力度70〜85%のサブマックス」</li><li>本文「壁を蹴る前のアンカーポイント動作」(肩を耳に近づけて引き上げる。ウォール・シュラッグに近い)</li><li>本文「特異的キックスプリント」の「ビート板キックはスプリントに結びつかない」</li></ul></li>
<li><b>数字の食い違いが10か所あります</b>(下の「数字の食い違い」)。どちらに合わせるか、または幅のまま両方残すかを決めてください。私は数字を勝手に直していません。</li>
<li><b>今の記事にあって、新しい文章にないもの:</b>参考文献4件(有酸素と筋トレの干渉、タンパク質、クレアチン)、栄養の「医療の助言ではありません」の注意、タンパク質を3〜4回に分ける話と年齢の話、有酸素運動のあと6時間あける話。<br>おすすめは、<b>栄養とカフェインの項目に注意の枠を付けること</b>です。カフェインの「決勝で350〜500mg を一気に」は量が多く、配る相手はマスターズの仲間なので、持病や薬のある人向けの一言を付けたいと考えます。参考文献も付けるかどうか決めてください。</li>
<li><b>原稿の小さな手直し</b>を下の「書き方の読み取り」に挙げました。違っていたら教えてください。</li>
</ol></div></details>

<details class="panel"><summary>数字の食い違い<span class="n">${diffs.length}</span></summary><div class="pb"><div class="tw"><table><thead><tr><th>項目</th><th>新しい文章の中</th><th>以前の確認</th></tr></thead><tbody>${diffRows}</tbody></table></div></div></details>

<details class="panel"><summary>書き方の読み取り(手直し)<span class="n">7</span></summary><div class="pb"><ul>
<li>行の途中の改行を2か所つないだ:本文「関節保護」の「…を扱い、水中/でも爆発的な…」、別記事「マケボイ式筋トレ」の「…設計されており/、週3回…」</li>
<li>本文「特異的モビリティ戦略」の最初の段落が「ストリームラインの抵抗削減と関節保護マケボイにとって…」とつながっていたので、「ストリームラインの抵抗削減と関節保護」を小見出しのように分けた</li>
<li>表(エネルギーの3つのしくみ)に見出しの行がないので、今の記事と同じ「しくみ/特徴/主に使う時間」を補った</li>
<li>「**…**」は太字にした(本文「アンカーポイント動作」の2か所)</li>
<li>「1.…」が1行だけのところは小見出し、続けて並ぶところは番号付きの箇条書きにした</li>
<li>閉じかっこが抜けている:別記事「水中で耐乳酸…」の「100kgの加重懸垂ができる人間は、…(ストレングス・リザーブ)。」(」がない)</li>
<li>言葉の確認:本文「イージスイム」(イージースイム?)、本文「神経筋出力が極大化させると」(極大化すると?)、別記事「特異性の原則」の「パワーラックを全力キックしながら」(その場で全力キック?)</li>
</ul></div></details>

<details class="panel"><summary>★ タップで開く項目<span class="n">${M.log.stars.length}</span></summary><div class="pb"><p>章(■)には★がないので、5つの章はいつも見えます。下の項目は閉じた状態で表示し、タップで開きます。</p><ul class="stars">${starRows}</ul></div></details>

<details class="panel"><summary>☆ 別記事へのリンク<span class="n">${allLinks.length}</span></summary><div class="pb"><p>別記事は${arts.length}本で、すべてのリンクの行き先が見つかりました。${unlinked.length ? `どこからもリンクされていない別記事:${unlinked.map(esc).join('、')}` : 'どの別記事も本文からつながっています。'}</p><div class="tw"><table><thead><tr><th>リンクの場所</th><th>記事名</th><th>結果</th></tr></thead><tbody>${linkRows}</tbody></table></div></div></details>

<details class="panel"><summary>《注文》の扱い<span class="n">${M.log.orders.length + A.log.orders.length}</span></summary><div class="pb"><div class="tw"><table><thead><tr><th>場所</th><th>注文</th><th>扱い</th></tr></thead><tbody>${orderRows}</tbody></table></div></div></details>

<details class="panel"><summary>数式<span class="n">${'{{MATHN}}'}</span></summary><div class="pb"><p>すべて簡単な式なので、すべて A(文字に置き換え)にしました。B(画像)にした式はありません。</p><div class="tw"><table><thead><tr><th>場所</th><th>元の書き方</th><th>表示</th><th>方法</th></tr></thead><tbody>{{MATHROWS}}</tbody></table></div></div></details>

<div class="divider">記事(アプリでの見え方)</div>
<article class="article"><h1 class="atitle">${esc(main.title)}</h1>
${mainHtml}
</article>
</div>
${artHtml}
<script>
{
  const stack = [];
  function open(id) {
    const tpl = document.getElementById(id);
    if (!tpl) return;
    const ov = document.createElement('div');
    ov.className = 'ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', tpl.dataset.title);
    const head = document.createElement('div');
    head.className = 'ov-head';
    const t = document.createElement('div');
    t.className = 't';
    const k = document.createElement('span');
    k.className = 'k';
    k.textContent = 'ガイド · 詳しく';
    t.append(k, document.createTextNode(tpl.dataset.title));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ov-close';
    close.textContent = '閉じる';
    close.addEventListener('click', shut);
    head.append(t, close);
    const body = document.createElement('div');
    body.className = 'ov-body';
    const art = document.createElement('div');
    art.className = 'article';
    art.append(tpl.content.cloneNode(true));
    body.append(art);
    ov.append(head, body);
    document.body.append(ov);
    stack.push(ov);
    document.body.style.overflow = 'hidden';
    close.focus();
  }
  function shut() {
    const ov = stack.pop();
    ov?.remove();
    if (!stack.length) document.body.style.overflow = '';
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.artlink');
    if (b && b.dataset.art) open(b.dataset.art);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) shut(); });
}
</script>`;
const final = html.replace('{{MATHN}}', String(mathLog.length)).replace('{{MATHROWS}}', mathLog.map((m) => `<tr><td>${esc(m.where)}</td><td><code>${esc(m.raw)}</code></td><td class="math">${m.html}</td><td>A</td></tr>`).join(''));
writeFileSync(out, final);
console.log('ok', final.length, 'math', mathLog.length, mathLog.map((m) => m.raw + ' => ' + m.html));
