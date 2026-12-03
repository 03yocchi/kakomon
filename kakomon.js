/* 過去問演習：トップページと演習ページで共通に使う部品
   - questions/科目一覧.txt と questions/<ID>.txt をブラウザで読んで解析する
   - 記録はこの端末のブラウザ(localStorage)に保存する */
(function(){
const K = window.K = {};

K.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
K.years = s => [...String(s).matchAll(/(20\d\d)(前期|後期)(\(2\))?/g)].map(m => m[1] + m[2] + (m[3] || ''));
const TRUE = /^[○◯〇oO]$/, FALSE = /^[×✕☓xX]$/;
const tfNorm = s => TRUE.test(s) ? '○' : FALSE.test(s) ? '×' : null;

K.fetchText = async url => {
  const r = await fetch(url, {cache: 'no-cache'});
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return (await r.text()).replace(/^﻿/, '');
};
K.fileOf = id => 'questions/' + encodeURIComponent(id) + '.txt';

/* 科目一覧.txt：1行1科目「ID | 科目名 | 試験日 | 説明」。# で始まる行はメモ */
K.parseList = text => {
  const subjects = [], errors = [], seen = new Set();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [id = '', name = '', date = '', desc = ''] = line.split(/[|｜]/).map(s => s.trim());
    if (!/^[A-Za-z0-9_-]+$/.test(id)) { errors.push(`${i + 1}行目：ID「${id}」は半角英数字と _ - だけにしてください`); return; }
    if (seen.has(id)) { errors.push(`${i + 1}行目：ID「${id}」が重複しています`); return; }
    seen.add(id);
    subjects.push({id, name: name || id, date, desc});
  });
  return {subjects, errors};
};

/* 試験日：2027-01-20 / 2027/1/20 / 1/20(次に来るその日) */
K.parseDate = s => {
  let m = String(s || '').match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return new Date(+m[1], m[2] - 1, +m[3]);
  m = String(s || '').match(/^(\d{1,2})[/月](\d{1,2})日?$/);
  if (!m) return null;
  const now = new Date(), d = new Date(now.getFullYear(), m[1] - 1, +m[2]);
  if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate()) - 60 * 864e5) d.setFullYear(d.getFullYear() + 1);
  return d;
};
K.daysLeft = d => { const n = new Date(); return Math.round((d - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); };

/* 問題ファイルの解析。書式は README.md を参照 */
K.parseQuestions = text => {
  const lectures = [], raw = [], errors = [];
  let cur = null;
  text.split(/\r?\n/).forEach((src, i) => {
    const n = i + 1, line = src.replace(/\s+$/, '');
    if (!line.trim() || line.startsWith('//')) return;
    if (line[0] === '@') {
      const [code = '', name = '', info = ''] = line.slice(1).split(/[|｜]/).map(s => s.trim());
      if (!code) errors.push(`${n}行目：@ の後に講義コードがありません`);
      lectures.push({code, name: name || code, info});
      cur = null; return;
    }
    if (line[0] === '#') {
      const [id = '', topic = '', s = ''] = line.slice(1).split(/[|｜]/).map(x => x.trim());
      if (!id) { errors.push(`${n}行目：# の後に問題IDがありません`); cur = null; return; }
      if (!lectures.length) lectures.push({code: '-', name: 'その他', info: ''});
      cur = {id, lec: lectures[lectures.length - 1].code, topic, src: s, slide: '', img: '', q: [], opts: [], ans: [], exp: [], rel: [], note: [], line: n};
      raw.push(cur); return;
    }
    if (!cur) { errors.push(`${n}行目：問題(# の行)の外に書かれています`); return; }
    const m = line.match(/^([-SIQAENRX])[ 　]+(.*)$/);
    if (!m) { errors.push(`${n}行目：行の始まりが分かりません(Q・A・E・- など)`); return; }
    const [, tag, body] = m;
    if (tag === '-') {
      const o = body.match(/^([a-zA-Z])[.．][ 　]*(.*)$/);
      if (!o) { errors.push(`${n}行目：選択肢は「- a. 本文」の形にしてください`); return; }
      cur.opts.push([o[1].toLowerCase(), o[2]]);
    } else if (tag === 'S') cur.slide = body;
    else if (tag === 'I') cur.img = body;
    else if (tag === 'Q') cur.q.push(body);
    else if (tag === 'A') cur.ans.push(body);
    else if (tag === 'E') cur.exp.push(body);
    else if (tag === 'N') cur.note.push(body);
    else {
      const p = body.split(/[|｜]/).map(x => x.trim());
      if (p.length < 3) { errors.push(`${n}行目：${tag} は「出典|問題文|正解|コメント」の形にしてください`); return; }
      cur.rel.push({tf: tag === 'X', src: p[0], q: p[1], a: tag === 'X' ? (tfNorm(p[2]) || p[2]) : p[2], n: p.slice(3).join('|')});
    }
  });

  const items = [], ids = new Set();
  for (const it of raw) {
    const bad = m => errors.push(`${it.line}行目(${it.id})：${m}`);
    if (ids.has(it.id)) { bad('問題IDが重複しています'); continue; }
    if (!it.q.length) { bad('問題文(Q)がありません'); continue; }
    if (!it.ans.length) { bad('正解(A)がありません'); continue; }
    let type, ans;
    if (it.opts.length) {
      ans = it.ans[0].split(/[\s,、，]+/).filter(Boolean).map(s => s.toLowerCase());
      const ok = new Set(it.opts.map(o => o[0])), miss = ans.filter(a => !ok.has(a));
      if (miss.length) { bad(`正解「${miss.join(', ')}」が選択肢にありません`); continue; }
      type = ans.length === 1 ? 'single' : 'multi';
    } else if (it.ans.length === 1 && tfNorm(it.ans[0])) { type = 'tf'; ans = tfNorm(it.ans[0]); }
    else { type = 'free'; ans = it.ans; }
    ids.add(it.id);
    const all = [...it.exp, ...it.note, ...it.rel.map(r => r.n)].join(' ');
    const years = new Set([...K.years(it.src), ...it.rel.flatMap(r => K.years(r.src))]);
    items.push({id: it.id, lec: it.lec, topic: it.topic, src: it.src, years: [...years], slide: it.slide, img: it.img,
      q: it.q.join('\n'), opts: it.opts, type, ans, exp: it.exp, rel: it.rel, note: it.note, check: all.includes('要確認')});
    // ○×の類題は文がそろっているので、1問としても出す
    let k = 0;
    for (const r of it.rel) {
      if (!r.tf || !tfNorm(r.a)) continue;
      k++;
      items.push({id: `${it.id}-類${k}`, lec: it.lec, topic: it.topic, src: r.src, years: K.years(r.src), slide: it.slide, img: '',
        q: r.q, opts: [], type: 'tf', ans: r.a,
        exp: [...(r.n ? [r.n] : []), `元の問題 ${it.id}：${it.q[0]} → ${it.ans.join('／')}`, ...it.exp],
        rel: [], note: [], parent: it.id, check: r.n.includes('要確認')});
    }
  }
  return {lectures, items, errors, main: items.filter(i => !i.parent).length};
};

/* 記録：{問題ID: {r:最後の結果1/0, n:回数, w:間違えた回数, f:要復習の印, t:時刻}} */
const key = id => 'kakomon:v1:' + id;
K.load = id => { try { return JSON.parse(localStorage.getItem(key(id)) || '{}'); } catch (e) { return {}; } };
K.save = (id, P) => { try { localStorage.setItem(key(id), JSON.stringify(P)); return true; } catch (e) { return false; } };
K.isRev = (P, id) => !!P[id] && (P[id].r === 0 || P[id].f === 1);
K.merge = (a, b) => { const o = {...a}; for (const k in b) if (!o[k] || (b[k].t || 0) > (o[k].t || 0)) o[k] = b[k]; return o; };
K.allKeys = () => { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('kakomon:v1:')) out.push(k.slice(11)); } } catch (e) {} return out; };
})();
