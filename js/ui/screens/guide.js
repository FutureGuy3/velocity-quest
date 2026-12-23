// ガイド(読み物):一覧(#/guide)と記事(#/guide/:id)。ほかの画面からは openGuide(id) で重ねて開く(入力中の画面を離れずに読める)
import { h, icon, mount } from '../dom.js';
import { openOverlay } from '../components/overlay.js';
import { GUIDE, findArticle } from '../../domain/guide.js';
import { METHOD } from '../../domain/guideMethod.js';
import { navigate, back } from '../../router.js';

/** 文字:文字列か [種類, 文字] の並び(t 文字 / b 太字 / i 数式の変数 / s 下付き) */
function rich(x) {
  if (typeof x === 'string') return x;
  return x.map(([k, t]) => (k === 'b' ? h('strong', {}, t) : k === 'i' ? h('i', { class: 'guide-var' }, t) : k === 's' ? h('sub', {}, t) : t));
}

/** 別記事を上に重ねて開く(閉じると元の記事の同じ位置・開き具合に戻る) */
function openMethodArticle(name) {
  const blocks = METHOD.articles[name];
  if (!blocks) return;
  openOverlay({
    title: name,
    subtitle: 'ガイド · 詳しく',
    render() { return h('div', { class: 'guide-article' }, methodBlocks(blocks)); },
  });
}

/** 方法論の記事のブロック(章・折りたたみ・別記事へのリンク) */
function methodBlocks(blocks) {
  return blocks.map((b) => {
    if (b.sec != null) {
      const tag = b.level === 1 ? 'h2' : b.level === 2 ? 'h3' : 'h4';
      const head = h(tag, { class: `guide-sec-h l${b.level}` }, rich(b.sec));
      const body = methodBlocks(b.children);
      if (b.fold) {
        return h('details', { class: `guide-fold l${b.level}` },
          h('summary', {}, head, h('span', { class: 'guide-chev', 'aria-hidden': 'true' })),
          h('div', { class: 'guide-fold-body' }, body));
      }
      return h('section', { class: `guide-sec l${b.level}` }, head, body);
    }
    if (b.p != null) return h('p', {}, rich(b.p));
    if (b.h4 != null) return h('p', { class: 'guide-minor' }, rich(b.h4));
    if (b.ul) {
      return h('ul', {}, b.ul.map((x) => {
        const t = typeof x.text === 'string' ? x.text : '';
        const arrow = t.startsWith('⇒');
        return h('li', { class: arrow ? 'guide-arrow' : null },
          rich(arrow ? '→' + t.slice(1) : x.text),
          (x.more || []).map((y) => h('span', { class: 'guide-li-more' }, rich(y))),
          x.sub ? h('ul', {}, x.sub.map((y) => h('li', {}, rich(y)))) : null);
      }));
    }
    if (b.ol) return h('ol', { start: String(b.start || 1) }, b.ol.map((x) => h('li', {}, rich(x))));
    if (b.table) {
      return h('div', { class: 'guide-table-wrap' },
        h('table', { class: 'guide-table' },
          h('thead', {}, h('tr', {}, b.table.head.map((x) => h('th', {}, x)))),
          h('tbody', {}, b.table.rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, rich(x))))))));
    }
    if (b.links) {
      return h('div', { class: 'guide-links' },
        h('span', { class: 'label' }, '詳しく'),
        b.links.map((n) => h('button', { type: 'button', class: 'guide-link guide-artlink', onclick: () => openMethodArticle(n) },
          h('span', {}, n), icon('forward', 16))));
    }
    if (b.note) return h('p', { class: 'guide-note' }, h('strong', {}, '注意 '), b.note);
    if (b.refs) return h('ol', { class: 'guide-refs-list' }, b.refs.map((x) => h('li', {}, x)));
    return null;
  });
}

/** 記事の本文 */
function articleBody(a, onLink) {
  const blocks = a.method
    ? [...METHOD.lead.map((x) => h('p', { class: 'guide-lead' }, rich(x))), ...methodBlocks(METHOD.blocks)]
    : a.blocks.map((b) => {
      if (b.h) return h('h2', { class: 'guide-h' }, b.h);
      if (b.p) return h('p', {}, b.p);
      if (b.ul) return h('ul', {}, b.ul.map((x) => h('li', {}, x)));
      if (b.ol) return h('ol', {}, b.ol.map((x) => h('li', {}, x)));
      if (b.note) return h('p', { class: 'guide-note' }, b.note);
      if (b.table) {
        return h('div', { class: 'guide-table-wrap' },
          h('table', { class: 'guide-table' },
            h('thead', {}, h('tr', {}, b.table.head.map((x) => h('th', {}, x)))),
            h('tbody', {}, b.table.rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x)))))));
      }
      if (b.refs) {
        return h('details', { class: 'guide-refs' },
          h('summary', {}, '参考文献'),
          h('ol', {}, b.refs.map((x) => h('li', {}, x))));
      }
      return null;
    });
  return h('div', { class: 'guide-article' },
    blocks,
    // ほかの記事へ
    h('div', { class: 'guide-more' },
      h('p', { class: 'label' }, 'ほかの記事'),
      GUIDE.filter((x) => x.id !== a.id).map((x) => h('button', {
        type: 'button', class: 'guide-link', onclick: () => onLink(x.id),
      }, h('span', {}, x.title), icon('forward', 16)))));
}

/** ほかの画面から重ねて開く */
export function openGuide(id) {
  const a = findArticle(id);
  if (!a) return;
  openOverlay({
    title: a.title,
    subtitle: 'ガイド',
    render(api) {
      return articleBody(a, (next) => { api.close(); setTimeout(() => openGuide(next), 50); });
    },
  });
}

/** ガイドの一覧(使い方 → 筋トレ → スイム の順) */
export function renderGuideIndex() {
  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => back('/home') }, icon('back')),
      h('div', { class: 'topbar-title' }, h('span', { class: 'topbar-h' }, 'ガイド'))),
    h('p', { class: 'hint', style: { padding: '0 var(--gutter) 8px' } }, '筋トレとスプリントの考え方、アプリの使い方。筋トレが初めての人は「はじめに」から読んでください。'),
    h('div', { class: 'stack' }, GUIDE.map((a) => h('a', { class: 'goal-row', href: `#/guide/${a.id}` },
      h('div', { class: 'info' }, h('span', { class: 'title' }, a.title), h('span', { class: 'sub' }, a.summary)),
      h('span', { style: { color: 'var(--faint)', display: 'inline-flex' } }, icon('forward', 18))))),
  ), { showNav: false });
}

export function renderGuideArticle({ params }) {
  const a = findArticle(params.id);
  if (!a) { navigate('/guide', { replace: true }); return; }
  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: () => back('/guide') }, icon('back')),
      h('div', { class: 'topbar-title' }, h('span', { class: 'topbar-sub' }, 'ガイド'), h('span', { class: 'topbar-h' }, a.title))),
    articleBody(a, (id) => navigate(`/guide/${id}`)),
  ), { showNav: false });
}
