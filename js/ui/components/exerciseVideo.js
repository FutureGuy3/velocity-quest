// 種目の動画:トレーニング中に「この種目どうするんだっけ?」となったときに、すぐ動きを確かめる
//  ・種目に YouTube のリンクを登録してあれば、アプリの中で再生する(全画面のパネル)
//  ・登録がなければ、YouTube で「種目名 やり方」を探す(リンクの登録のしかたも案内する)
import { h } from '../dom.js';
import { actionSheet, openOverlay } from './overlay.js';

/** YouTube の動画の ID を取り出す(watch?v= / youtu.be / shorts / embed)。YouTube でなければ null */
export function youtubeId(url) {
  if (!url) return null;
  try {
    const u = new URL(String(url).trim());
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(shorts|embed|live)\/([^/?#]+)/);
      return m ? m[2] : null;
    }
  } catch { /* URL でない */ }
  return null;
}

/** 開始位置(t=1m30s や t=90)を秒に */
function startSeconds(url) {
  try {
    const t = new URL(url).searchParams.get('t') || new URL(url).searchParams.get('start');
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
    return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
  } catch { return 0; }
}

export function youtubeSearchUrl(name) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} やり方`)}`;
}

/** 種目の動画を開く。onEdit を渡すと「リンクを登録する」から種目の編集を開ける */
export function openExerciseVideo(ex, { onEdit = null } = {}) {
  const url = ex?.videoUrl;
  const id = youtubeId(url);
  if (id) {
    const start = startSeconds(url);
    openOverlay({
      title: ex.name,
      subtitle: '動き方の動画',
      render() {
        return h('div', { class: 'video-wrap' },
          h('div', { class: 'video-frame' },
            h('iframe', {
              src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?playsinline=1&rel=0${start ? `&start=${start}` : ''}`,
              title: `${ex.name} の動画`, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true,
              referrerpolicy: 'strict-origin-when-cross-origin', frameborder: '0',
            })),
          h('p', { class: 'hint' }, '電波がないときは再生できません。'),
          h('div', { class: 'stack', style: { padding: 0 } },
            h('a', { class: 'btn btn-ghost btn-block', href: url, target: '_blank', rel: 'noopener' }, 'YouTube で開く'),
            h('a', { class: 'btn btn-ghost btn-block', href: youtubeSearchUrl(ex.name), target: '_blank', rel: 'noopener' }, 'ほかの動画を YouTube で探す')));
      },
    });
    return;
  }
  if (url) { window.open(url, '_blank', 'noopener'); return; }
  actionSheet({
    title: `${ex.name}:動画のリンクはまだ登録していません`,
    actions: [
      { label: `YouTube で「${ex.name} やり方」を探す`, onSelect: () => window.open(youtubeSearchUrl(ex.name), '_blank', 'noopener') },
      onEdit ? { label: '動画のリンクを登録する(種目の編集)', onSelect: onEdit } : null,
    ].filter(Boolean),
  });
}
