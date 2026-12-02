// ガイド(読み物):一覧(#/guide)と記事(#/guide/:id)。ほかの画面からは openGuide(id) で重ねて開く(入力中の画面を離れずに読める)
import { h, icon, mount } from '../dom.js';
import { openOverlay } from '../components/overlay.js';
import { GUIDE, findArticle } from '../../domain/guide.js';
import { navigate, back } from '../../router.js';

/** 記事の本文 */
function articleBody(a, onLink) {
  return h('div', { class: 'guide-article' },
    a.blocks.map((b) => {
      if (b.h) return h('h2', { class: 'guide-h' }, b.h);
      if (b.p) return h('p', {}, b.p);
      if (b.ul) return h('ul', {}, b.ul.map((x) => h('li', {}, x)));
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
    }),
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
