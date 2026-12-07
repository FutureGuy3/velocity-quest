// 並べ替え:一覧を出し、右の「≡」をつかんで上下にドラッグして並べ替える。
// 削除もできる(deletable)。行の左のチェックで選び、「選んだ○件を削除」でまとめて削除する(0.38.0。並べ替えも一緒に保存)。
// 閉じれば何も変わらない。
import { h, icon } from '../dom.js';
import { openOverlay } from './overlay.js';

/** 並べ替える一覧を1つ作る。order は rows の配列(この中で並べ替え・取り除きをする) */
function makeList(rowsIn, { deletable, checked, onCheck }) {
  const order = rowsIn.slice();
  const list = h('ul', { class: 'reorder-list' });
  const scroller = () => list.closest('.overlay');

  function draw() {
    if (!order.length) { list.replaceChildren(h('li', { class: 'empty', style: { padding: '8px 4px' } }, 'ありません')); return; }
    list.replaceChildren(...order.map((r, i) => h('li', { class: `reorder-row${checked.has(r.key) ? ' checked' : ''}`, 'data-key': r.key },
      // 削除できる一覧は、左のチェックで選ぶ(押せる範囲は番号と名前まで。右の ≡ は並べ替え)
      deletable ? h('button', {
        type: 'button', class: 'reorder-check', role: 'checkbox', 'aria-checked': String(checked.has(r.key)), 'aria-label': `${r.label}を削除に選ぶ`,
        onclick: () => { if (checked.has(r.key)) checked.delete(r.key); else checked.add(r.key); draw(); onCheck(); },
      }, h('span', { class: 'pick-box', 'aria-hidden': 'true' }, checked.has(r.key) ? icon('check', 16) : null)) : null,
      h('span', { class: 'reorder-no' }, String(i + 1)),
      h('div', { class: 'info' }, h('span', { class: 'name' }, r.label), r.sub ? h('span', { class: 'meta' }, r.sub) : null),
      h('span', { class: 'reorder-handle', 'aria-label': `${r.label}をドラッグして移動`, onpointerdown: (e) => startDrag(e, i) }, icon('grip', 22)))));
  }

  function startDrag(e, from) {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture?.(e.pointerId);
    const rowsEls = [...list.children];
    const row = rowsEls[from];
    const listTop0 = list.getBoundingClientRect().top;
    const tops = rowsEls.map((el) => el.offsetTop);
    const height = row.offsetHeight + 8; // 行の高さ+すき間
    const grabY = e.clientY - (listTop0 + tops[from]);
    let to = from;
    let lastY = e.clientY;
    let raf = 0;
    row.classList.add('dragging');

    const place = () => {
      const listTop = list.getBoundingClientRect().top;
      const y = lastY - listTop - grabY; // 行の上端(一覧の中での位置)
      row.style.transform = `translateY(${y - tops[from]}px)`;
      const center = y + row.offsetHeight / 2;
      to = 0;
      for (let i = 0; i < tops.length; i++) {
        if (i === from) continue;
        if (center > tops[i] + rowsEls[i].offsetHeight / 2) to++;
      }
      rowsEls.forEach((el, i) => {
        if (i === from) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -height;
        if (from > to && i >= to && i < from) shift = height;
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const autoScroll = () => {
      const sc = scroller();
      if (!sc) return;
      const edge = 80;
      let d = 0;
      if (lastY < edge + 60) d = -8;
      else if (lastY > window.innerHeight - edge) d = 8;
      if (d) { sc.scrollTop += d; place(); }
      raf = requestAnimationFrame(autoScroll);
    };
    const move = (ev) => { lastY = ev.clientY; place(); };
    const up = () => {
      cancelAnimationFrame(raf);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      const [it] = order.splice(from, 1);
      order.splice(to, 0, it);
      rowsEls.forEach((el) => { el.style.transform = ''; });
      row.classList.remove('dragging');
      draw();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
    raf = requestAnimationFrame(autoScroll);
  }

  draw();
  return { el: list, keys: () => order.map((r) => r.key) };
}

/**
 * rows: [{ key, label, sub }] … 一覧が1つのとき。onDone(keys, removedKeys)
 * groups: [{ title, rows }] … 見出しつきで一覧を分けるとき(グループをまたいでは動かせない)。onDone(keysPerGroup, removedKeys)
 * deletable: 行の左にチェックを出し、選んだものをまとめて削除できる。deleteWhat は確認の文の言葉(例「ルーティン」)
 * deleteNote: 削除の確認に足す一文(例「完了したセットの記録も消えます」)
 * onDone は「完了」か「削除」を押したときだけ呼ぶ(削除したものは keys から除き、removedKeys に入れる)
 */
export function openReorder({ title = '並べ替え', rows, groups, deletable = false, deleteWhat = '', deleteNote = '', onDone }) {
  const checked = new Set();
  openOverlay({
    title,
    render(api) {
      const delBtn = h('button', { class: 'btn btn-danger', type: 'button', disabled: true, onclick: () => del() }, '削除');
      const onCheck = () => {
        delBtn.disabled = !checked.size;
        delBtn.textContent = checked.size ? `選んだ${checked.size}件を削除` : '削除';
      };
      const lists = (groups || [{ title: '', rows }]).map((g) => ({ title: g.title, ...makeList(g.rows, { deletable, checked, onCheck }) }));
      const finish = (removed) => {
        api.close();
        const keys = lists.map((l) => l.keys().filter((k) => !removed.includes(k)));
        onDone(groups ? keys : keys[0], removed);
      };
      const del = () => {
        if (!checked.size) return;
        const names = (groups || [{ rows }]).flatMap((g) => g.rows).filter((r) => checked.has(r.key)).map((r) => `・${r.label}`);
        if (!confirm(`${deleteWhat}を${checked.size}件削除しますか?${deleteNote ? `\n${deleteNote}` : ''}\n\n${names.join('\n')}`)) return;
        finish([...checked]);
      };
      return h('div', {},
        h('p', { class: 'hint', style: { padding: '0 var(--gutter) 8px' } },
          deletable ? '右の ≡ をつかんで上下に動かします。削除するものは左のチェックで選び、下の「削除」を押します(並べ替えも一緒に保存します)。' : '右の ≡ をつかんで上下に動かします。'),
        lists.map((l) => [
          l.title ? h('div', { class: 'section-head' }, h('h2', {}, l.title)) : null,
          l.el,
        ]),
        h('div', { class: 'picker-bar' },
          deletable ? delBtn : null,
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish([]) }, '完了')));
    },
  });
}
