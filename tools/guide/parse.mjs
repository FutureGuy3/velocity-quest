// 依頼者のテキスト(■□◇★☆《注文》)を、記事の木構造に変換する
// main: ■=章(1) □=中(2) ◇=小(3)。別記事集: ■=記事名、□=大(2)、◇=小(3)
export function parseText(text, { mode }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const log = { orders: [], joins: [], links: [], stars: [], math: [] };
  const docs = []; // mode=articles のときの記事
  let doc = { title: null, lead: [], root: { level: 0, children: [] } };
  if (mode === 'main') docs.push(doc);
  const stack = [doc.root];
  let pendingTitle = false;
  let pendingTable = null; // 《注文》で表を頼まれたとき

  const cur = () => stack[stack.length - 1];
  const push = (b) => cur().children.push(b);
  const last = () => cur().children[cur().children.length - 1];

  // 改行のずれを直す(次の行が「、」で始まる/前の行が語の途中で切れて助詞で続く)
  const fixed = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const prev = fixed[fixed.length - 1];
    if (prev != null && prev.trim() && l.trim() && !/^[■□◇\-⇒《(（0-9【　]/.test(l) && !/^[■□◇]/.test(prev) &&
      (/^[、。]/.test(l) || (/[一-龯ァ-ヶ]$/.test(prev.trim()) && /^(でも|では|を|に|が|は|と|の|で)/.test(l)))) {
      log.joins.push({ before: prev.trim().slice(-16), after: l.trim().slice(0, 16), where: doc.title || '' });
      fixed[fixed.length - 1] = prev.replace(/\s+$/, '') + l.trim();
      continue;
    }
    fixed.push(l);
  }

  let where = '';
  for (let raw of fixed) {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim();
    if (!t) { pendingTable = pendingTable && pendingTable.rows.length ? null : pendingTable; continue; }

    if (t.startsWith('《注文》')) {
      const body = t.slice(4).trim();
      const o = { text: body, where: where || '(冒頭)', did: '' };
      if (/タイトル/.test(body)) { pendingTitle = true; o.did = '次の行を記事の題名にした'; }
      else if (/表/.test(body)) { pendingTable = { table: true, head: null, rows: [] }; o.did = '続く「|」区切りの行を表にした'; o.table = pendingTable; }
      else if (/箇条書き/.test(body)) o.did = '箇条書きにした(「-」の直後が数字でも箇条書きになるよう読み取りを直したので、この注文がなくても同じ結果)';
      else o.did = '(扱いを確認)';
      log.orders.push(o);
      continue;
    }
    if (pendingTitle) { doc.title = t; pendingTitle = false; continue; }

    // 見出し
    const hm = /^([■□◇])\s*(.*)$/.exec(t);
    if (hm) {
      let title = hm[2].trim();
      const star = /★$/.test(title);
      title = title.replace(/★$/, '').trim();
      if (mode === 'articles' && hm[1] === '■') {
        doc = { title, lead: [], root: { level: 0, children: [] } };
        docs.push(doc);
        stack.length = 0; stack.push(doc.root);
        where = title;
        continue;
      }
      const level = { '■': 1, '□': 2, '◇': 3 }[hm[1]];
      while (stack.length > 1 && cur().level >= level) stack.pop();
      const sec = { level, title, star, children: [] };
      cur().children.push(sec);
      stack.push(sec);
      where = (mode === 'articles' ? doc.title + ' › ' : '') + title;
      if (star) log.stars.push({ level, title, where: mode === 'articles' ? doc.title : '' });
      continue;
    }

    // 表
    if (pendingTable && t.includes('|')) {
      if (!pendingTable.rows.length) push(pendingTable);
      pendingTable.rows.push(t.split('|').map((x) => x.trim()));
      continue;
    }

    // 別記事へのリンク
    if (/☆$/.test(t)) {
      const name = t.replace(/☆$/, '').trim();
      log.links.push({ name, where });
      const lb = last();
      if (lb && lb.links) lb.links.push(name); else push({ links: [name] });
      continue;
    }

    // 箇条書き
    const bm = /^(--|-|⇒)\s*(.*)$/.exec(t);
    if (bm) {
      const depth = bm[1] === '--' ? 2 : 1;
      const text = bm[1] === '⇒' ? '⇒ ' + bm[2].trim() : bm[2].trim();
      let lb = last();
      if (!lb || !lb.ul) { lb = { ul: [] }; push(lb); }
      if (depth === 2 && lb.ul.length) {
        const parent = lb.ul[lb.ul.length - 1];
        (parent.sub ||= []).push({ text });
      } else lb.ul.push({ text });
      continue;
    }
    // 箇条書きの続き(全角スペースで字下げした行)
    if (/^　/.test(line)) {
      const lb = last();
      if (lb && lb.ul && lb.ul.length) { lb.ul[lb.ul.length - 1].more = (lb.ul[lb.ul.length - 1].more || []).concat(t); continue; }
    }
    // 番号の行(1.xxx)
    const nm = /^(\d+)\.\s*(.*)$/.exec(t);
    if (nm) {
      const lb = last();
      if (lb && lb.ol) { lb.ol.push(nm[2]); continue; }
      push({ ol: [nm[2]], start: Number(nm[1]), maybeHeading: true });
      continue;
    }
    // 【…】だけの行は小見出し
    if (/^【[^】]+】$/.test(t)) { push({ h4: t.replace(/^【|】$/g, '') }); continue; }

    if (mode === 'main' && stack.length === 1 && !doc.root.children.length) { doc.lead.push(t); continue; }
    push({ p: t });
  }
  // 1行だけの「1.xxx」は小見出しにする
  const fixOl = (node) => {
    node.children = node.children.map((b) => {
      if (b.ol && b.maybeHeading && b.ol.length === 1) return { h4: `${b.start}. ${b.ol[0]}` };
      if (b.children) fixOl(b);
      return b;
    });
  };
  for (const d of docs) fixOl(d.root);
  return { docs, log };
}
