// タイム記録(大会など)の確認の画面 #/pool/:id/record と、入れたタイムを直す画面(パネル)
//  確認:その日のタイムを種目(距離+泳法)ごとに並べる。押すと直す画面。「+ タイムを追加」で入力の画面へ
//  直す:タイム・条件・テンポ・有効/無効を変えて「保存する」。このタイムだけを削除もここ
import { h, icon, mount, toast, formatDateJa } from '../dom.js';
import { openOverlay } from '../components/overlay.js';
import { conditionFields, conditionProblem, tempoField } from '../components/swimConditions.js';
import {
  getPoolSession, listSwimTimes, listSeries, seriesIdOf, updateSwimTime, deleteSwimTime, deletePoolSession, savePoolSession, setPoolSessionDate, localDate,
} from '../../db/repo.js';
import { formatSeconds } from '../../domain/calc.js';
import { parseTime } from '../../domain/timeImport.js';
import {
  normalizeConditions, seriesAutoName, eventKey, eventName, seriesShortName, timesSummary, digitsToSeconds,
} from '../../domain/swim.js';
import { tempoText } from '../../domain/swimPractice.js';
import { navigate, back } from '../../router.js';

/** 日付の見出し。今年でなければ年も付ける(例:2022年11月6日(日)) */
const dayLabel = (date) => (date.slice(0, 4) === localDate().slice(0, 4) ? '' : `${date.slice(0, 4)}年`) + formatDateJa(date);

/** 直す画面のタイムの欄:26.85 / 1:02.34 / 10234(数字だけはストップウォッチの表示どおり)→ 秒 */
export function readTimeInput(text) {
  const v = String(text ?? '').normalize('NFKC').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return digitsToSeconds(v);
  return parseTime(v);
}

/**
 * 入れたタイムを直す画面(全画面のパネル)。保存・削除のあと onChanged() を呼ぶ。
 * time:直すタイム、session:そのタイムのスイム記録(見出しに日付を出す)
 */
export async function openTimeEditor({ time, session, onChanged }) {
  const seriesIds = new Set((await listSeries()).map((s) => s.id));
  let cond = normalizeConditions(time.conditions);
  let tempo = time.tempo ?? null;
  let valid = time.valid !== false;
  let text = formatSeconds(time.seconds);
  const origSeries = time.seriesId;

  openOverlay({
    title: 'タイムを直す',
    subtitle: [dayLabel(session.date), session.memo].filter(Boolean).join(' · '),
    render(api) {
      const build = () => {
        const sid = seriesIdOf(cond);
        const seriesNote = sid === origSeries ? '系統は変わりません。'
          : seriesIds.has(sid) ? `保存すると「${seriesAutoName(cond)}」の系統に移ります。` : `保存すると、新しい系統「${seriesAutoName(cond)}」を作って移ります。`;
        const timeIn = h('input', {
          id: 'te-time', class: 'input num-input', inputmode: 'decimal', value: text, autocomplete: 'off',
          oninput: (e) => { text = e.target.value; },
        });
        return h('div', { class: 'form time-editor' },
          h('div', { class: 'field' },
            h('label', { for: 'te-time' }, 'タイム(秒)'),
            timeIn,
            h('span', { class: 'hint' }, '例:26.85、1:02.34(10234 と打っても 1:02.34 になります)')),
          h('div', { class: 'field' }, h('span', { class: 'label' }, '条件'),
            h('div', { class: 'cond-fields' }, conditionFields(cond, (c) => { cond = c; redraw(); })),
            h('span', { class: `hint${sid === origSeries ? '' : ' warn'}` }, seriesNote)),
          tempoField(tempo, (v) => { tempo = v; redraw(); }),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'このタイムを数えるか'),
            h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'このタイムを数えるか' },
              [[true, '有効'], [false, '無効(フライングなど)']].map(([v, l]) => h('button', {
                type: 'button', role: 'radio', 'aria-checked': String(valid === v), onclick: () => { valid = v; redraw(); },
              }, l))),
            h('span', { class: 'hint' }, '無効にすると、最高・平均・ベストに数えません。')),
          h('button', {
            class: 'btn btn-primary btn-block te-save', type: 'button',
            onclick: async () => {
              const seconds = readTimeInput(text);
              if (seconds == null) { toast('タイムを読めません。26.85 や 1:02.34 の形で入れてください'); return; }
              const problem = conditionProblem(cond);
              if (problem) { toast(problem); return; }
              await updateSwimTime(time, { seconds, conditions: cond, tempo, valid });
              api.close();
              toast('保存しました');
              await onChanged?.();
            },
          }, '保存する'),
          h('button', {
            class: 'btn btn-danger btn-block te-delete', type: 'button',
            onclick: async () => {
              if (!confirm(`このタイム(${formatSeconds(time.seconds)})だけを削除しますか?ほかのタイムは消えません。`)) return;
              await deleteSwimTime(time.id);
              api.close();
              toast('このタイムを削除しました');
              await onChanged?.();
            },
          }, 'このタイムだけを削除'));
      };
      const redraw = () => {
        const y = api.body.scrollTop;
        api.setBody(build());
        api.body.scrollTop = y;
      };
      return build();
    },
  });
}

/** 日付・大会名を直すパネル */
function editHeader(session, onSaved) {
  openOverlay({
    title: '日付・大会名を直す',
    render(api) {
      const dIn = h('input', { id: 'rh-date', class: 'input', type: 'date', value: session.date, max: localDate() });
      const memo = h('input', { id: 'rh-memo', class: 'input', value: session.memo || '', placeholder: '例:県選手権' });
      return h('div', { class: 'form' },
        h('div', { class: 'field' }, h('label', { for: 'rh-date' }, '日付'), dIn),
        h('div', { class: 'field' }, h('label', { for: 'rh-memo' }, '大会名・メモ(なくてもよい)'), memo),
        h('p', { class: 'hint' }, '日付を変えると、この記録のタイムすべての日付が変わります。'),
        h('button', {
          class: 'btn btn-primary btn-block', type: 'button',
          onclick: async () => {
            const date = dIn.value;
            if (!date) { toast('日付を選んでください'); return; }
            if (date !== session.date) await setPoolSessionDate(session.id, date);
            const cur = await getPoolSession(session.id);
            await savePoolSession({ ...cur, memo: memo.value.trim() });
            api.close();
            toast('保存しました');
            await onSaved();
          },
        }, '保存する'));
    },
  });
}

/* ======================= #/pool/:id/record(タイム記録の確認) ======================= */
export async function renderTimeRecord({ params }) {
  const session = await getPoolSession(params.id);
  if (!session) { toast('タイム記録が見つかりません'); navigate('/history', { replace: true }); return; }
  // スイム練習(ブロックのある記録)は練習の画面で見る
  if (session.kind !== 'times') { navigate(`/pool/${session.id}`, { replace: true }); return; }
  const times = await listSwimTimes(session.id);
  const redraw = () => renderTimeRecord({ params });

  // 種目(距離+泳法)ごとにまとめる。並びは入れた順
  const groups = [];
  for (const t of times) {
    const k = eventKey(t.conditions);
    let g = groups.find((x) => x.key === k);
    if (!g) groups.push(g = { key: k, name: eventName(t.conditions), list: [] });
    g.list.push(t);
  }

  const goBack = async () => {
    // タイムを1本も残さなかった記録は残さない
    if (!times.length) await deletePoolSession(session.id);
    back('/history');
  };

  mount(h('div', {},
    h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', 'aria-label': '戻る', onclick: goBack }, icon('back')),
      h('div', { class: 'topbar-title' },
        h('span', { class: 'topbar-sub' }, dayLabel(session.date)),
        h('span', { class: 'topbar-h' }, session.memo || 'タイム記録')),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => editHeader(session, redraw) }, '日付・大会名')),
    h('div', { class: 'stack' },
      groups.length ? groups.map((g) => {
        const inf = timesSummary(g.list);
        return h('section', { class: 'card tr-group', 'aria-label': g.name },
          h('div', { class: 'tr-head' },
            h('h2', {}, g.name),
            h('span', { class: 'hint' }, `${g.list.length}本${inf.best != null && g.list.length > 1 ? ` · 最高 ${formatSeconds(inf.best)}` : ''}`)),
          g.list.map((t) => h('button', {
            type: 'button', class: `tr-row${t.valid === false ? ' invalid' : ''}`, 'aria-label': `${g.name} ${formatSeconds(t.seconds)} を直す`,
            onclick: () => openTimeEditor({ time: t, session, onChanged: redraw }),
          },
          h('span', { class: 'cond' }, [seriesShortName(t.conditions), t.valid === false ? '無効' : '', tempoText(t.tempo)].filter(Boolean).join(' · ')),
          h('span', { class: 'num t' }, formatSeconds(t.seconds)),
          icon('forward', 18))));
      }) : h('p', { class: 'empty' }, 'タイムはまだありません。「+ タイムを追加」から入れてください。'),
      times.length ? h('p', { class: 'hint', style: { padding: '0 4px' } }, 'タイムを押すと、タイムや条件(プール・距離・泳法・計測など)を直せます。') : null,
      h('button', { class: 'btn btn-light btn-block tr-add', type: 'button', onclick: () => navigate(`/pool/${session.id}/time?from=record`) },
        icon('plus', 18), ' タイムを追加'),
      h('button', {
        class: 'btn btn-danger btn-block tr-delete-all', type: 'button',
        onclick: async () => {
          const what = [dayLabel(session.date), session.memo].filter(Boolean).join(' ');
          if (!confirm(`${what} のタイム記録を、入っているタイム ${times.length}本ごと削除しますか?\n(1本だけ消すときは、そのタイムを押して「このタイムだけを削除」)`)) return;
          await deletePoolSession(session.id);
          toast('タイム記録を削除しました');
          back('/history');
        },
      }, `この日のタイム記録をまとめて削除(${times.length}本)`)),
  ), { showNav: false });
}
