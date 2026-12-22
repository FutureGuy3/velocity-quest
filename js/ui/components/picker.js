// 種目を選ぶ(部位タブ・器具の絞り込み・検索・複数選択)。管理モードでは選ばずに編集を開く
import { h, icon } from '../dom.js';
import { openOverlay } from './overlay.js';
import { openExerciseForm } from './exerciseForm.js';
import { listExercises, setExerciseFavorite, listImportableRoutines } from '../../db/repo.js';
import { recordTypeLabel, BODY_PARTS, EQUIPMENT, SWIM_TAGS } from '../../domain/recordTypes.js';

const PART_KEY = 'vq.picker.part';

/**
 * mode = 'select':選んで onDone(ids) を呼ぶ / 'manage':種目の管理(タップで編集、非表示も出す)
 * single = true:1つだけ選ぶ(押したらすぐ onDone([id]))。種目を変えるときに使う
 * onRoutine(routineId):渡すと一番上に「ほかのルーティンから入れる」を出す(全種目をそのまま入れる。excludeRoutineId は一覧から外す)
 */
/**
 * recordedIds:記録のある種目の id の Set。渡すと、記録のある種目を上に出し「記録あり」の印を付ける(指標の推移を見る種目を選ぶとき。0.61.0)
 */
export function openPicker({ mode = 'select', single = false, title = null, context = '', onDone, onRoutine = null, excludeRoutineId = null, recordedIds = null }) {
  const manage = mode === 'manage';
  const st = {
    q: '',
    part: (() => { const p = readPart(); return p === 'mine' && !manage ? '' : p; })(),
    equip: '',
    selected: [],
    showHidden: false,
  };

  openOverlay({
    title: title || (manage ? '種目の管理' : '種目を選ぶ'),
    subtitle: context,
    render(api) {
      const list = h('ul', { class: 'ex-list' });
      const addBtn = h('button', { class: 'btn btn-primary', type: 'button', disabled: true, onclick: () => { api.close(); onDone?.(st.selected.slice()); } }, '追加');

      const search = h('input', {
        type: 'search', placeholder: '種目名で検索', 'aria-label': '種目を検索', enterkeyhint: 'search',
        oninput: (e) => { st.q = e.target.value; refresh(); },
      });

      const tabs = h('div', { class: 'part-tabs', role: 'tablist', 'aria-label': '部位' });
      // 部位のあとに水泳の目的(swim:start など)を並べる
      // すべて → お気に入り →(管理のときだけ)自分で登録 → 部位 → 水泳の目的
      const tabKeys = ['', 'fav', ...(manage ? ['mine'] : []), ...BODY_PARTS, ...Object.keys(SWIM_TAGS).map((k) => `swim:${k}`)];
      const tabLabel = (k) => (k === 'fav' ? 'お気に入り' : k === 'mine' ? '自分で登録' : k.startsWith('swim:') ? SWIM_TAGS[k.slice(5)] : k || 'すべて');
      const drawTabs = () => tabs.replaceChildren(...tabKeys.map((p) => h('button', {
        role: 'tab', 'aria-selected': String(st.part === p), class: p.startsWith('swim:') ? 'swim-tab' : null,
        onclick: () => { st.part = p; savePart(p); drawTabs(); refresh(); },
      }, tabLabel(p))));
      drawTabs();

      const chips = h('div', { class: 'chips equip-chips', 'aria-label': '器具' });
      const drawChips = () => chips.replaceChildren(...['', ...EQUIPMENT].map((e) => h('button', {
        class: 'chip', 'aria-pressed': String(st.equip === e),
        onclick: () => { st.equip = e; drawChips(); refresh(); },
      }, e || 'すべて')));
      drawChips();

      let seq = 0;
      async function refresh() {
        const my = ++seq; // 入力が速いときに古い結果で上書きしない
        const rows = await listExercises({
          // 検索語があるときは、タブに関係なくすべての種目から探す
          bodyPart: !st.q.trim() && st.part && st.part !== 'fav' && st.part !== 'mine' && !st.part.startsWith('swim:') ? st.part : null,
          custom: !st.q.trim() && st.part === 'mine',
          favorite: !st.q.trim() && st.part === 'fav',
          swim: !st.q.trim() && st.part.startsWith('swim:') ? st.part.slice(5) : null,
          equipment: st.equip || null, q: st.q.trim() || null,
          includeHidden: manage && st.showHidden,
        });
        if (my !== seq) return;
        if (recordedIds) rows.sort((a, b) => Number(recordedIds.has(b.id)) - Number(recordedIds.has(a.id))); // 記録のある種目を上に(その中の順はそのまま)
        const emptyText = st.part === 'fav' && !st.q.trim()
          ? 'お気に入りはまだありません。各種目の右の ☆ を押すと、ここに入ります。'
          : st.part === 'mine' && !st.q.trim() ? '自分で登録した種目はまだありません。下の「自分で種目を登録」から足せます。'
          : '見つかりません。下の「自分で種目を登録」から足せます。';
        list.replaceChildren(...(rows.length ? rows.map(row) : [h('li', { class: 'empty' }, emptyText)]));
        const n = st.selected.length;
        addBtn.disabled = n === 0;
        addBtn.textContent = n ? `${n}種目を追加` : '追加';
      }

      function row(ex) {
        const sel = st.selected.includes(ex.id);
        const meta = h('span', { class: 'meta' },
          `${ex.equipment} · ${recordTypeLabel(ex.recordType)}`,
          recordedIds?.has(ex.id) ? h('span', { class: 'tag-mini accent' }, '記録あり') : null,
          ex.unilateral ? h('span', { class: 'tag-mini' }, '片側可') : null,
          (ex.swim || []).map((t) => h('span', { class: 'tag-mini swim' }, SWIM_TAGS[t])),
          ex.hidden ? h('span', { class: 'tag-mini' }, '非表示') : null,
          !ex.builtin ? h('span', { class: 'tag-mini' }, '自分で登録') : null);
        const edit = () => openExerciseForm({ exercise: ex, onSaved: refresh });
        const star = h('button', {
          class: `star-btn${ex.favorite ? ' on' : ''}`, type: 'button', 'aria-pressed': String(!!ex.favorite),
          'aria-label': ex.favorite ? `${ex.name}をお気に入りから外す` : `${ex.name}をお気に入りにする`,
          onclick: async () => {
            ex.favorite = !ex.favorite;
            await setExerciseFavorite(ex.id, ex.favorite);
            if (st.part === 'fav' && !ex.favorite) refresh();
            else { star.classList.toggle('on', ex.favorite); star.setAttribute('aria-pressed', String(ex.favorite)); star.replaceChildren(icon(ex.favorite ? 'starFill' : 'star', 22)); }
          },
        }, icon(ex.favorite ? 'starFill' : 'star', 22));
        const toggle = single ? () => { api.close(); onDone?.([ex.id]); } : () => {
          st.selected = sel ? st.selected.filter((x) => x !== ex.id) : [...st.selected, ex.id];
          refresh();
        };
        return h('li', { class: `ex-item${sel ? ' selected' : ''}${ex.hidden ? ' is-hidden' : ''}` },
          h('button', { class: 'info', type: 'button', onclick: manage ? edit : toggle, 'aria-label': manage ? `${ex.name}を編集` : null },
            h('span', { class: 'name' }, ex.name), meta),
          star,
          single
            ? h('button', { class: 'check-btn', type: 'button', 'aria-label': `${ex.name}に変える`, onclick: toggle }, icon('forward', 18, 2.6))
            : manage
            ? h('button', { class: 'check-btn', type: 'button', 'aria-label': `${ex.name}を編集`, onclick: edit }, icon('edit', 18))
            : h('button', { class: 'check-btn', type: 'button', 'aria-pressed': String(sel), 'aria-label': sel ? `${ex.name}を選択解除` : `${ex.name}を選択`, onclick: toggle },
              icon(sel ? 'check' : 'plus', 18, 2.8)));
      }

      const register = () => openExerciseForm({
        defaults: {
          bodyPart: st.part && !st.part.startsWith('swim:') ? st.part : BODY_PARTS[0],
          swim: st.part.startsWith('swim:') ? [st.part.slice(5)] : [],
          equipment: st.equip || 'ダンベル', name: st.q.trim(),
        },
        onSaved: (ex) => {
          if (ex && single) { api.close(); onDone?.([ex.id]); return; }
          if (ex && !manage) st.selected.push(ex.id);
          refresh();
        },
      });

      // ほかのルーティンの全種目を入れる:同じパネルの中身をルーティンの一覧に差し替える
      let pickerBody = null;
      async function showRoutines() {
        const groups = (await listImportableRoutines())
          .map((g) => ({ ...g, routines: g.routines.filter((r) => r.id !== excludeRoutineId) })).filter((g) => g.routines.length);
        api.setTitle('ルーティンから入れる', context);
        api.setBody(h('div', { class: 'form' },
          h('p', { class: 'hint' }, '選んだルーティンの全種目を、セットの予定・PAP・つなぎごと、そのまま入れます。入れたあとで直しても、元のルーティンは変わりません。'),
          groups.length ? groups.map((g) => [
            h('h2', { class: 'month-head', style: { padding: '4px 0 0' } }, g.label),
            h('div', { class: 'stack', style: { padding: 0 } }, g.routines.map((r) => h('button', {
              type: 'button', class: 'preset-row', onclick: () => { api.close(); onRoutine(r.id); },
            },
            h('span', { class: 'info' }, h('span', { class: 'name' }, r.name), h('span', { class: 'meta' }, `${r.items.length}種目`)),
            h('span', { class: 'preset-make' }, '入れる')))),
          ]) : h('p', { class: 'empty' }, '入れられるルーティンがありません。'),
          h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => { api.setTitle(title || '種目を選ぶ', context); api.setBody(pickerBody); } }, '種目を選ぶ画面に戻る')));
      }

      refresh();
      pickerBody = h('div', {},
        onRoutine ? h('div', { style: { padding: '0 var(--gutter) 8px' } },
          h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: showRoutines }, 'ほかのルーティンから入れる(全種目)')) : null,
        h('div', { class: 'search-box' }, icon('search', 18), search),
        tabs,
        chips,
        manage ? h('label', { class: 'switch-row', style: { margin: '8px var(--gutter) 0' } },
          h('span', {}, '非表示の種目も出す'),
          h('span', { class: 'switch' }, h('input', { type: 'checkbox', onchange: (e) => { st.showHidden = e.target.checked; refresh(); } }), h('span', {}))) : null,
        list,
        h('div', { class: 'picker-bar' },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: register }, '+ 自分で種目を登録'),
          manage || single ? null : addBtn));
      return pickerBody;
    },
  });
}

function readPart() {
  try { return sessionStorage.getItem(PART_KEY) || ''; } catch { return ''; }
}
function savePart(p) {
  try { sessionStorage.setItem(PART_KEY, p); } catch { /* 何もしない */ }
}
