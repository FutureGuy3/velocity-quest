// ホームの栄養カード(0.67.0):その日のたんぱく質の合計と目標、クレアチン、プロテイン・主食・おかず・一品もの の入力。
// 設定の「栄養カードを出す」で出す(最初は隠す)
import { h, icon, toast, foldToggle, formatDateShort } from '../dom.js';
import {
  localDate, listIntakes, addIntake, deleteIntake, setCreatine, getLastPowderGrams,
  getLatestBodyweight, getLastEnteredBodyweight, getSettings,
} from '../../db/repo.js';
import { PROTEIN_KINDS, KIND_NAMES, FOOD_GROUPS, proteinTarget, intakeSummary, periodSummary } from '../../domain/nutrition.js';
import { openGuide } from '../screens/guide.js';
import { parseNumber, fmt, shiftDate } from '../../domain/calc.js';

// アプリを開いている間だけ覚えるもの(開閉と、選んだ日付。日付は日が変わったら今日に戻す)
const open = { food: false, list: false, staple: false, dish: false, meal: false };
const picked = { date: null, on: null };

export function nutritionCard() {
  const card = h('section', { class: 'bw-card nutri-card', 'aria-label': '栄養' });
  let turn = 0;
  let busy = false;

  /** 続けて押しても順に1回ずつ処理する書き込み */
  let queue = Promise.resolve();
  const run = (fn) => { queue = queue.then(fn).then(draw).catch((e) => { console.error(e); toast('記録できませんでした'); }); return queue; };

  function setDate(d) { picked.date = d; picked.on = localDate(); draw(); }

  async function draw() {
    const mine = ++turn;
    const today = localDate();
    const date = picked.on === today && picked.date && picked.date <= today ? picked.date : today;
    const isToday = date === today;
    // 今日はまだ途中なので、7日の平均は前の日までで出す
    const to = isToday ? shiftDate(today, -1) : date;
    const [rows, week, bw, last, st] = await Promise.all([
      listIntakes(date), listIntakes(shiftDate(to, -6), to),
      getLatestBodyweight(date).then((b) => b || getLastEnteredBodyweight()), getLastPowderGrams(), getSettings(),
    ]);
    if (mine !== turn) return; // 後から始めた描き直しに任せる
    const sum = intakeSummary(rows);
    const target = proteinTarget(bw?.kg, st.proteinPerKg);
    const wk = periodSummary(week);
    const typed = card.querySelector('#nutri-powder');
    const powderText = typed && typed.dataset.dirty ? typed.value : last != null ? fmt(last) : '';

    const add = (kind, grams, size, label) => run(async () => {
      await addIntake({ date, kind, grams, size });
      toast(`${isToday ? '' : `${formatDateShort(date)} に `}${label} ${fmt(grams)}g を足しました`);
    });

    /* ---------- 日付 ---------- */
    const [, mm, dd] = date.split('-').map(Number);
    const wd = '日月火水木金土'[new Date(`${date}T00:00`).getDay()];
    const top = h('div', { class: 'bw-top' },
      h('span', { class: 'label' }, '栄養'),
      h('div', { class: 'bw-date-row' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '栄養の前の日', onclick: () => setDate(shiftDate(date, -1)) }, icon('back')),
        h('span', { class: `bw-date${isToday ? '' : ' past'}` }, isToday ? `今日 ${mm}/${dd}` : `${mm}/${dd}(${wd})`,
          h('input', {
            class: 'bw-date-input', type: 'date', value: date, max: today, 'aria-label': '栄養の日付を選ぶ',
            onchange: (e) => { if (e.target.value && e.target.value <= today) setDate(e.target.value); },
          })),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '栄養の次の日', disabled: isToday, onclick: () => setDate(shiftDate(date, 1)) }, icon('forward'))),
      isToday ? h('button', { type: 'button', class: 'link-btn nutri-side', 'aria-label': '栄養カードの使い方', onclick: () => openGuide('nutrition') }, '使い方') : h('button', { type: 'button', class: 'link-btn nutri-side', onclick: () => setDate(today) }, '今日に戻す'));

    /* ---------- 合計と目標 ---------- */
    const pct = target && sum.total != null ? Math.min(100, (sum.total / target) * 100) : 0;
    const total = h('div', { class: 'nutri-total' },
      h('span', { class: 'label' }, 'たんぱく質'),
      h('span', { class: 'num nutri-num', id: 'nutri-total' }, sum.total == null ? '—' : fmt(sum.total)),
      h('span', { class: 'muted' }, target ? `/ ${target}g` : 'g'),
      target && sum.total != null ? h('span', { class: 'nutri-left' }, sum.total >= target ? '目標に届いた' : `あと ${fmt(Math.ceil(target - sum.total))}g`) : null);
    const bar = target ? h('div', { class: 'nutri-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${pct}%` } })) : null;
    const parts = sum.total == null
      ? h('p', { class: 'hint' }, `${isToday ? '今日' : 'この日'}の記録はまだありません`)
      : h('p', { class: 'hint', id: 'nutri-parts' }, PROTEIN_KINDS.map(([k, n]) => `${n} ${fmt(sum.by[k])}`).join('・'));

    /* ---------- クレアチンとプロテイン ---------- */
    const creatine = h('button', {
      type: 'button', class: 'nutri-check', 'aria-pressed': String(sum.creatine),
      onclick: () => { if (busy) return; busy = true; run(() => setCreatine(date, !sum.creatine)).finally(() => { busy = false; }); },
    }, sum.creatine ? icon('check', 18, 2.6) : null, sum.creatine ? 'クレアチン 飲んだ' : 'クレアチンを飲んだ');
    const powder = h('input', {
      id: 'nutri-powder', class: 'input num-input', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done',
      value: powderText, placeholder: '20', 'aria-describedby': 'nutri-powder-note',
      oninput: (e) => { e.target.dataset.dirty = '1'; },
    });
    if (typed?.dataset.dirty) powder.dataset.dirty = '1';
    const powderForm = h('form', {
      class: 'nutri-powder',
      onsubmit: (e) => {
        e.preventDefault();
        const v = parseNumber(powder.value);
        if (v == null || v <= 0 || v > 200) { toast('たんぱく質の量は 200 までの数字で入れてください'); powder.focus(); return; }
        delete powder.dataset.dirty;
        powder.blur();
        add('powder', Math.round(v * 10) / 10, null, 'プロテイン');
      },
    },
    h('label', { for: 'nutri-powder' }, 'プロテイン'), powder, h('span', { class: 'muted' }, 'g'),
    h('button', { type: 'submit', class: 'btn btn-light' }, '足す'));

    /* ---------- 食事 ---------- */
    const group = (g) => h('div', { class: 'nutri-group', role: 'group', 'aria-label': g.name },
      h('div', { class: 'nutri-group-head' },
        h('span', { class: 'nutri-name' }, g.name), h('span', { class: 'label' }, g.sub),
        h('button', {
          type: 'button', class: 'nutri-ex-btn', 'aria-expanded': String(open[g.kind]), 'aria-label': `${g.name}の例を${open[g.kind] ? '隠す' : '表示する'}`,
          onclick: () => { open[g.kind] = !open[g.kind]; draw(); },
        }, '例', icon(open[g.kind] ? 'up' : 'down', 16))),
      h('div', { class: `nutri-btns n${g.sizes.length}` }, g.sizes.map(([name, grams]) => h('button', {
        type: 'button', class: 'nutri-btn', 'aria-label': `${g.name} ${name} ${grams}g を足す`,
        onclick: () => add(g.kind, grams, name, `${g.name}(${name})`),
      }, h('span', {}, name), h('span', { class: 'num' }, `${grams}g`)))),
      open[g.kind] ? h('dl', { class: 'nutri-ex' }, g.sizes.map(([name, grams, ex]) => [
        h('dt', {}, `${name}(${grams}g)`), h('dd', {}, ex.map((t) => h('p', {}, t)))])) : null);
    const fold = (key, label, count) => h('div', { class: 'nutri-fold' },
      h('span', {}, label, count != null ? h('span', { class: 'label' }, ` ${count}件`) : null),
      foldToggle({ open: open[key], label, onToggle: () => { open[key] = !open[key]; draw(); } }));

    card.replaceChildren(...[
      top, total, bar, parts, creatine, powderForm,
      h('p', { id: 'nutri-powder-note', class: 'hint' }, '粉の重さではなく、袋の表示の「たんぱく質」の量'),
      fold('food', '食事を入れる'),
      open.food ? h('div', { class: 'nutri-food' },
        h('p', { class: 'hint' }, '麺・丼は「一品もの」を1回。別に食べたものだけ足す。'),
        FOOD_GROUPS.map(group),
        h('p', { class: 'hint' }, '例の量は目安です。袋に表示があれば、その数字を優先してください。')) : null,
      rows.length ? fold('list', isToday ? '今日の記録' : 'この日の記録', rows.length) : null,
      rows.length && open.list ? h('ul', { class: 'nutri-list' }, rows.map((r) => {
        const name = `${KIND_NAMES[r.kind] || r.kind}${r.size ? `(${r.size})` : ''}`;
        return h('li', {}, h('span', {}, name), h('span', { class: 'num' }, r.grams != null ? `${fmt(r.grams)}g` : ''),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${name}を取り消す`, onclick: () => run(async () => { await deleteIntake(r.id); toast(`${name}を取り消しました`); }) }, icon('trash', 18)));
      })) : null,
      wk.proteinDays || wk.creatineDays ? h('p', { class: 'hint nutri-week' },
        `${isToday ? '昨日' : 'この日'}までの7日:`,
        wk.average != null ? `たんぱく質 平均 ${wk.average}g(記録した${wk.proteinDays}日)・` : '',
        `クレアチン ${wk.creatineDays}日`) : null,
      target ? null : h('p', { class: 'hint' }, '体重を記録すると、1日の目標が出ます'),
    ].filter(Boolean));
  }
  return draw().then(() => card);
}
