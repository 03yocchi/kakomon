// 後期試験 過去問演習 — questions/ の txt をブラウザで読んで出題する。正解は緑・不正解は赤。
// 進捗はこのブラウザの localStorage に保存（設定画面から書き出し／読み込み可）。

const K = window.K;
const LS_SET = "kakomon:settings.v1";
const TYPE = { single: "過去問", multi: "過去問", tf: "○×", free: "記述" };

const S = {
  order: [], subjects: {}, listErrors: [],
  prog: {},                                   // 科目ID → {問題ID: {r, n, w, f, t}}
  settings: load(LS_SET, { n: 10, order: "seq", rui: true, lec: {}, yr: {} }),
  session: null, view: "home", cur: null,
};

// ---------------------------------------------------------------- utils
function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const $ = (s, el = document) => el.querySelector(s);
const esc = K.esc;
const app = () => $("#app");
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 2200); }
function setTitle(t) { $("#title").textContent = t; document.title = t + "｜過去問演習"; }
function setHash(h) { try { history.replaceState(null, "", h ? "#" + h : location.pathname + location.search); } catch {} }
const saveSet = () => save(LS_SET, S.settings);

// ---------------------------------------------------------------- 読み込み
async function boot() {
  try {
    const listText = await K.fetchText("questions/科目一覧.txt");
    if (listText === null) { app().innerHTML = `<div class="card">questions/科目一覧.txt が見つかりません。</div>`; return; }
    const { subjects, errors } = K.parseList(listText);
    S.listErrors = errors;
    await Promise.all(subjects.map(async (s) => {
      const sub = { ...s, D: null, state: "wait" };
      S.subjects[s.id] = sub;
      try {
        const text = await K.fetchText(K.fileOf(s.id));
        if (text === null) return;
        sub.D = K.parseQuestions(text);
        sub.D.items.forEach((it) => (it.sid = s.id));
        sub.state = sub.D.items.length ? "ok" : "empty";
      } catch { sub.state = "error"; }
    }));
    S.order = subjects.map((s) => s.id);
    for (const id of S.order) S.prog[id] = K.load(id);
  } catch {
    app().innerHTML = `<div class="card">問題を読み込めませんでした。ページを開き直してください。</div>`;
    return;
  }
  const h = decodeURIComponent(location.hash.slice(1));
  if (S.subjects[h]?.D) renderSubject(h); else renderHome();
}

// ---------------------------------------------------------------- progress
const recOf = (q) => S.prog[q.sid]?.[q.id];
const isDone = (q) => { const r = recOf(q); return !!r && (r.r === 0 || r.r === 1); };
const isRev = (q) => { const r = recOf(q); return !!r && (r.r === 0 || r.f === 1); };
function record(q, ok) {
  const P = S.prog[q.sid] || (S.prog[q.sid] = {});
  const p = P[q.id] || { n: 0, w: 0, f: 0 };
  P[q.id] = { ...p, r: ok ? 1 : 0, n: (p.n || 0) + 1, w: (p.w || 0) + (ok ? 0 : 1), t: Date.now() };
  K.save(q.sid, P);
}
function toggleFlag(q) {
  const P = S.prog[q.sid] || (S.prog[q.sid] = {});
  const p = P[q.id] || { n: 0, w: 0 };
  P[q.id] = { ...p, f: p.f === 1 ? 0 : 1, t: Date.now() };
  K.save(q.sid, P);
}
function summarize(qs) {
  let done = 0, ok = 0, ng = 0, rev = 0;
  for (const q of qs) {
    const r = recOf(q);
    if (r && (r.r === 0 || r.r === 1)) { done++; r.r === 1 ? ok++ : ng++; }
    if (isRev(q)) rev++;
  }
  return { total: qs.length, done, ok, ng, rev };
}
function bar(s) {
  const w = (x) => (s.total ? (100 * x) / s.total : 0);
  return `<div class="bar"><i class="b-ok" style="width:${w(s.ok)}%"></i><i class="b-ng" style="width:${w(s.ng)}%"></i></div>`;
}
function statsLine(s) {
  return `<div class="stats"><span>全 <b>${s.total}</b></span><span>解答済 <b>${s.done}</b>（${s.total ? Math.round((100 * s.done) / s.total) : 0}%）</span>
  <span>正答率 <b>${s.done ? Math.round((100 * s.ok) / s.done) + "%" : "—"}</b></span><span>要復習 <b>${s.rev}</b></span></div>`;
}

// ---------------------------------------------------------------- selection
const readyIds = () => S.order.filter((id) => S.subjects[id].D);
const itemsOf = (sid) => S.subjects[sid].D.items.filter((it) => S.settings.rui || !it.parent);
function pool(sid) {
  if (!sid) return readyIds().flatMap(itemsOf);            // 全科目：絞り込みなし
  const L = S.settings.lec[sid] || [], Y = S.settings.yr[sid] || [];
  return itemsOf(sid).filter((it) => (!L.length || L.includes(it.lec)) && (!Y.length || it.years.some((y) => Y.includes(y))));
}
// 演習：まだ解いていない問題から順に。復習：間違えた・印をつけた問題
function pick(items, mode) {
  const n = S.settings.n || items.length, rnd = S.settings.order === "rnd";
  let list;
  if (mode === "review") list = rnd ? shuffle(items.filter(isRev)) : items.filter(isRev);
  else {
    const fresh = items.filter((q) => !isDone(q)), old = items.filter(isDone);
    list = rnd ? [...shuffle(fresh), ...shuffle(old)] : [...fresh, ...old];
  }
  return list.slice(0, n);
}

// ---------------------------------------------------------------- views
function daysHtml(s) {
  const d = K.parseDate(s.date);
  if (!d) return "";
  const left = K.daysLeft(d);
  return `<span class="days">${d.getMonth() + 1}/${d.getDate()} 試験 ${left >= 0 ? `<b>あと${left}日</b>` : "（終了）"}</span>`;
}
function listWarn() {
  if (!S.listErrors.length) return "";
  return `<details class="warnbox" open><summary>科目一覧.txt に直すところが ${S.listErrors.length} 件あります</summary><ul>${S.listErrors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></details>`;
}

function renderHome() {
  S.view = "home"; S.cur = null; setTitle("後期試験 過去問演習"); setHash("");
  $("#nav-home").hidden = true;
  const ids = readyIds();
  let html = listWarn();
  if (ids.length > 1) {
    const sAll = summarize(ids.flatMap(itemsOf));
    html += `<div class="card"><div class="row"><div class="grow"><b>全科目</b>${statsLine(sAll)}</div></div>${bar(sAll)}
      <div class="row" style="margin-top:12px">
        <button class="primary" data-go="quiz" data-s="">全科目から ${S.settings.n || "全"} 問</button>
        <button data-go="review" data-s="" ${sAll.rev ? "" : "disabled"}>復習（${sAll.rev}）</button></div></div>`;
  }
  for (const id of S.order) {
    const s = S.subjects[id];
    const head = `<div class="head"><h3>${esc(s.name)}</h3>${daysHtml(s)}</div>${s.desc ? `<div class="small muted desc">${esc(s.desc)}</div>` : ""}`;
    if (s.D && s.D.items.length) {
      const sum = summarize(itemsOf(id));
      html += `<button class="card subject" data-subj="${esc(id)}">${head}${bar(sum)}${statsLine(sum)}
        ${s.D.errors.length ? `<div class="qhead" style="margin:8px 0 0"><span class="tag warn">ファイルに直すところ ${s.D.errors.length} 件</span></div>` : ""}</button>`;
    } else {
      const why = s.state === "error" ? "読み込めませんでした" : s.state === "empty" ? "出せる問題がありません（書き方を確認）" : `準備中：questions/${esc(id)}.txt を追加すると演習できます`;
      html += `<div class="card subject wait">${head}<div class="qhead" style="margin:0"><span class="tag gray">${why}</span></div></div>`;
    }
  }
  if (!S.order.length) html += `<div class="card">科目一覧.txt に科目がまだありません。</div>`;
  html += `<p class="small muted center">問題・科目の追加は GitHub の questions フォルダで（書き方は README）</p>`;
  app().innerHTML = html;
  app().querySelectorAll("[data-subj]").forEach((b) => (b.onclick = () => renderSubject(b.dataset.subj)));
  bindGo();
}

function bindGo() {
  app().querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => {
    const sid = b.dataset.s || null, go = b.dataset.go;
    const qs = pick(pool(sid), go === "review" ? "review" : "quiz");
    startQuiz(qs, sid, go);
  }));
}

function renderSubject(sid) {
  S.view = "subject"; S.cur = sid; setHash(sid);
  const sub = S.subjects[sid], D = sub.D, st = S.settings;
  setTitle(sub.name); $("#nav-home").hidden = false;
  const selL = st.lec[sid] || [], selY = st.yr[sid] || [];
  const all = itemsOf(sid);
  const years = [...new Set(D.items.flatMap((i) => i.years))].sort((a, b) => b.localeCompare(a, "ja"));
  const p = pool(sid), sp = summarize(p);
  const lecRows = D.lectures.map((l) => {
    const s = summarize(all.filter((q) => q.lec === l.code));
    return `<tr><td>${esc(l.code)}</td><td>${esc(l.name)}</td><td class="num">${s.done}/${s.total}</td>
      <td class="num">${s.done ? Math.round((100 * s.ok) / s.done) + "%" : "-"}</td><td class="num">${s.rev || ""}</td></tr>`;
  }).join("");
  app().innerHTML = `
  ${D.errors.length ? `<details class="warnbox"><summary>問題ファイルに直すところが ${D.errors.length} 件あります（その問題は出ません）</summary><ul>${D.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></details>` : ""}
  <div class="card">
    ${sub.desc ? `<p class="small muted" style="margin-top:0">${esc(sub.desc)}</p>` : ""}
    <label class="field">講義（未選択＝すべて）</label>
    <div class="chips">${D.lectures.map((l) => `<button class="chip ${selL.includes(l.code) ? "on" : ""}" data-l="${esc(l.code)}" title="${esc(l.info)}">${esc(l.code)} ${esc(l.name)}（${all.filter((q) => q.lec === l.code).length}）</button>`).join("")}</div>
    <label class="field">出題年度（未選択＝すべて・類題として出た年度も含む）</label>
    <div class="chips">${years.map((y) => `<button class="chip ${selY.includes(y) ? "on" : ""}" data-y="${esc(y)}">${esc(y)}</button>`).join("") || `<span class="small muted">出典に年度がありません</span>`}</div>
    <div class="row" style="margin-top:6px">
      <div><label class="field" for="n">1回の問題数</label><select id="n">${[5, 10, 20, 50, 0].map((x) => `<option value="${x}" ${x === st.n ? "selected" : ""}>${x || "全部"}</option>`).join("")}</select></div>
      <div><label class="field" for="order">順番</label><select id="order"><option value="seq" ${st.order === "seq" ? "selected" : ""}>番号順</option><option value="rnd" ${st.order === "rnd" ? "selected" : ""}>ランダム</option></select></div>
    </div>
    <label class="small row" style="margin-top:10px"><input type="checkbox" id="rui" ${st.rui ? "checked" : ""}> ○×の類題（別年度の言い換え・正誤が逆の文）も1問として出す</label>
    <div style="margin-top:14px">${bar(sp)}${statsLine(sp)}</div>
    <div class="row" style="margin-top:12px">
      <button class="primary" data-go="quiz" data-s="${esc(sid)}" ${p.length ? "" : "disabled"}>演習スタート</button>
      <button data-go="review" data-s="${esc(sid)}" ${sp.rev ? "" : "disabled"}>復習（${sp.rev}）</button>
    </div>
    <p class="small muted" style="margin-bottom:0">演習スタートは、まだ解いていない問題から出します。</p>
  </div>
  <div class="card"><b>講義ごとの進捗</b>
    <table><tr><th>講義</th><th>タイトル</th><th class="num">解答済</th><th class="num">正答率</th><th class="num">要復習</th></tr>${lecRows}</table></div>`;
  const toggle = (obj, val) => { const a = obj[sid] || (obj[sid] = []); const i = a.indexOf(val); i < 0 ? a.push(val) : a.splice(i, 1); saveSet(); renderSubject(sid); };
  app().querySelectorAll("[data-l]").forEach((x) => (x.onclick = () => toggle(st.lec, x.dataset.l)));
  app().querySelectorAll("[data-y]").forEach((x) => (x.onclick = () => toggle(st.yr, x.dataset.y)));
  $("#n").onchange = (e) => { st.n = +e.target.value; saveSet(); };
  $("#order").onchange = (e) => { st.order = e.target.value; saveSet(); };
  $("#rui").onchange = (e) => { st.rui = e.target.checked; saveSet(); renderSubject(sid); };
  bindGo();
}

// ---------------------------------------------------------------- quiz
function startQuiz(qs, sid, go) {
  if (!qs.length) { toast("該当する問題がありません"); return; }
  S.session = { qs, i: 0, results: [], sid, go, picked: new Set(), answered: false, hint: false };
  $("#nav-home").hidden = false;
  renderQuestion();
}
const optsOf = (q) => (q.type === "tf" ? [["○", "正しい"], ["×", "誤り"]] : q.opts);
const ansOf = (q) => (q.type === "tf" ? [q.ans] : q.ans);
const lecName = (q) => S.subjects[q.sid].D.lectures.find((l) => l.code === q.lec)?.name || "";

function tags(q) {
  const t = [`<span class="tag">${TYPE[q.type]}</span>`];
  if (!S.session?.sid) t.push(`<span class="tag gray">${esc(S.subjects[q.sid].name)}</span>`);
  t.push(`<span class="tag gray">${esc(q.lec)}</span>`);
  if (q.src) t.push(`<span class="tag gray">${esc(q.src)}</span>`);
  if (q.parent) t.push(`<span class="tag gray">類題</span>`);
  if (q.check) t.push(`<span class="tag warn">要確認</span>`);
  if (q.img) t.push(`<span class="tag warn">画像あり（Ankiで確認）</span>`);
  return t.join("");
}
function hintOf(q) {
  const parts = [`${q.lec} ${lecName(q)}`.trim(), q.topic].filter(Boolean);
  return parts.length ? "関連する講義・論点: " + parts.join(" ／ ") : "";
}
function dots() {
  const s = S.session;
  if (s.qs.length > 60) return "";
  return `<div class="progress-dots">${s.qs.map((_, k) => `<i class="${k < s.results.length ? (s.results[k].ok ? "ok" : "ng") : k === s.i ? "cur" : ""}"></i>`).join("")}</div>`;
}
function explainHtml(q) {
  let h = `<div class="explain">`;
  if (q.type === "free") {
    const memo = (S.session?.memo || "").trim();
    if (memo) h += `<div class="sub-label">あなたの答え</div><div class="pre small" style="margin-bottom:10px">${esc(memo)}</div><div class="sub-label">正解</div>`;
    h += `<div class="answer-big pre">${esc(q.ans.join("\n"))}</div>`;
  }
  h += q.exp.map((p) => `<p class="pre">${esc(p)}</p>`).join("");
  if (q.rel.length) h += `<div class="sub-label">類題</div>` + q.rel.map((r) => `<div class="rel"><span class="tag gray">${esc(r.src)}</span> ${esc(r.q)}<br>→ <b>${esc(r.a)}</b>${r.n ? `　<span class="muted">${esc(r.n)}</span>` : ""}</div>`).join("");
  if (q.slide) h += `<div class="sub-label">授業スライド</div><div class="small">${esc(q.slide)}</div>`;
  for (const n of q.note) h += `<div class="note pre">${esc(n)}</div>`;
  h += `<div class="note">正解・解説は AI 作成です。</div></div>`;
  return h;
}

function renderQuestion() {
  const s = S.session, q = s.qs[s.i];
  S.view = "quiz"; setTitle(`${s.i + 1} / ${s.qs.length}`);
  const ans = ansOf(q), multi = q.type === "multi";
  const optHtml = q.type === "free" ? "" : optsOf(q).map(([id, text]) => {
    let cls = "opt", mark = "";
    if (s.picked.has(id)) cls += " sel";
    if (s.answered) {
      if (ans.includes(id)) { cls += " correct"; mark = "○"; }
      else if (s.picked.has(id)) { cls += " wrong"; mark = "×"; }
    }
    return `<button class="${cls}" data-o="${esc(id)}" ${s.answered ? "disabled" : ""}>
      <span class="lab">${esc(id)}</span><span class="optbody"><span class="pre">${esc(text)}</span></span><span class="mark">${mark}</span></button>`;
  }).join("");

  let after = "";
  if (s.answered && q.type !== "free") {
    const r = s.results[s.i];
    after = `<div class="verdict ${r.ok ? "ok" : "ng"}">${r.ok ? "○ 正解" : "× 不正解"}<span class="vans">正解：${esc(ans.join(", "))}</span></div>`;
  }
  const hint = hintOf(q);
  const flagged = recOf(q)?.f === 1;
  let buttons;
  if (q.type === "free") {
    buttons = s.answered
      ? `<button data-self="0">できなかった</button><button class="primary" data-self="1">できた</button>`
      : `<button class="primary" id="reveal">答えを見る <kbd>Enter</kbd></button>`;
  } else {
    buttons = s.answered
      ? `<button class="primary" id="next">${s.i + 1 < s.qs.length ? "次へ" : "結果を見る"} <kbd>Enter</kbd></button>`
      : `<button class="primary" id="submit" ${s.picked.size ? "" : "disabled"}>回答する <kbd>Enter</kbd></button>`;
  }

  app().innerHTML = `
    <div class="row" style="margin-bottom:10px">${dots()}</div>
    <div class="card">
      <div class="qhead">${tags(q)}</div>
      <div class="stem pre">${esc(q.q)}</div>
      ${q.type === "tf" ? `<p class="small muted">この文は正しいか</p>` : ""}
      ${multi && !s.answered ? `<p class="small muted">${ans.length}つ選んでください</p>` : ""}
      ${q.type === "free" && !s.answered ? `<textarea id="memo" placeholder="答えを書く（任意・採点はしません）"></textarea>` : ""}
      ${optHtml ? `<div class="opts">${optHtml}</div>` : ""}
      ${after}
      ${s.answered && hint ? `<div class="small muted">${esc(hint)}</div>` : ""}
      ${s.answered ? explainHtml(q) : ""}
    </div>
    <div class="actions row end">
      <button class="ghost ${flagged ? "flag-on" : ""}" id="flag">${flagged ? "要復習から外す" : "要復習に入れる"}</button>
      <span class="grow"></span>${buttons}
    </div>`;

  app().querySelectorAll("[data-o]").forEach((b) => (b.onclick = () => choose(b.dataset.o)));
  $("#submit") && ($("#submit").onclick = submit);
  $("#next") && ($("#next").onclick = next);
  $("#reveal") && ($("#reveal").onclick = () => { s.answered = true; renderQuestion(); });
  $("#memo") && ($("#memo").value = s.memo || "", $("#memo").oninput = (e) => (s.memo = e.target.value));
  $("#flag").onclick = () => { toggleFlag(q); renderQuestion(); };
  app().querySelectorAll("[data-self]").forEach((b) => (b.onclick = () => {
    const ok = b.dataset.self === "1";
    s.results[s.i] = { q, ok }; record(q, ok); next();
  }));
  window.scrollTo({ top: 0 });
}

function choose(id) {
  const s = S.session, q = s.qs[s.i];
  if (s.answered) return;
  if (q.type === "multi") s.picked.has(id) ? s.picked.delete(id) : s.picked.add(id);
  else { s.picked.clear(); s.picked.add(id); }
  renderQuestion();
}
function submit() {
  const s = S.session, q = s.qs[s.i], ans = ansOf(q);
  if (!s.picked.size || q.type === "free") return;
  const ok = s.picked.size === ans.length && ans.every((a) => s.picked.has(a));
  s.results[s.i] = { q, ok };
  s.answered = true; record(q, ok); renderQuestion();
}
function next() {
  const s = S.session;
  s.i++; s.picked = new Set(); s.answered = false; s.hint = false; s.memo = "";
  if (s.i >= s.qs.length) renderResult(); else renderQuestion();
}

function renderResult() {
  const s = S.session, ok = s.results.filter((r) => r.ok).length;
  S.view = "result"; setTitle("結果");
  const wrong = s.results.filter((r) => !r.ok).map((r) => r.q);
  const back = s.sid ? S.subjects[s.sid].name : "ホーム";
  app().innerHTML = `<div class="card center"><div class="score">${ok} <span class="muted">/ ${s.results.length}</span></div><div class="small muted">正解 <b class="ok-t">${ok}</b>　不正解 <b class="ng-t">${s.results.length - ok}</b></div></div>
  <div class="card"><ol class="result-list">${s.results.map((r) => `<li><span class="${r.ok ? "ok-t" : "ng-t"}">${r.ok ? "○" : "×"}</span>
     <span class="small">${esc(r.q.q.slice(0, 50))}${r.q.q.length > 50 ? "…" : ""}</span> <span class="small muted">（${esc(r.q.id)}）</span></li>`).join("")}</ol></div>
  <div class="row">
    <button class="primary" id="again">次の ${S.settings.n || "全"} 問</button>
    <button id="wrong" ${wrong.length ? "" : "disabled"}>間違えた問題をもう一度</button>
    <button id="back">${esc(back)}に戻る</button>
  </div>`;
  $("#again").onclick = () => startQuiz(pick(pool(s.sid), s.go === "review" ? "review" : "quiz"), s.sid, s.go);
  $("#wrong").onclick = () => startQuiz(shuffle([...wrong]), s.sid, "wrong");
  $("#back").onclick = () => (s.sid ? renderSubject(s.sid) : renderHome());
}

// ---------------------------------------------------------------- settings
function renderSettings() {
  S.view = "settings"; setTitle("設定"); $("#nav-home").hidden = false;
  const n = S.order.reduce((a, id) => a + Object.keys(S.prog[id] || {}).length, 0);
  app().innerHTML = `<div class="card"><b>進捗データ</b><p class="small muted">記録 ${n} 問。進捗はこのブラウザだけに保存されます。別の端末に移すときは書き出して読み込んでください（新しい方の記録が残ります）。</p>
    <div class="row"><button id="exp">書き出す（JSON）</button><button id="impb">読み込む</button><input type="file" id="imp" accept=".json,application/json" hidden></div></div>
    <div class="card"><b>その他</b><div class="row" style="margin-top:8px"><button id="reset">進捗を全消去</button></div></div>
    <p class="small muted">科目一覧：questions/科目一覧.txt ／ 問題：questions/科目ID.txt（GitHub で追加・差し替え）</p>`;
  $("#exp").onclick = () => {
    const subjects = {};
    for (const id of new Set([...S.order, ...K.allKeys()])) subjects[id] = S.prog[id] || K.load(id);
    const blob = new Blob([JSON.stringify({ kakomon: 1, at: Date.now(), subjects }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `kakomon-progress-${new Date().toLocaleDateString("sv")}.json`; a.click();
  };
  $("#impb").onclick = () => $("#imp").click();
  $("#imp").onchange = async (e) => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!d || d.kakomon !== 1 || typeof d.subjects !== "object") throw 0;
      for (const [id, P] of Object.entries(d.subjects)) {
        const merged = K.merge(K.load(id), P || {});
        K.save(id, merged); S.prog[id] = merged;
      }
      toast("読み込みました"); renderSettings();
    } catch { toast("読み込めませんでした"); }
  };
  $("#reset").onclick = () => {
    if (confirm("このブラウザの進捗をすべて消去します。よろしいですか？")) {
      for (const id of new Set([...S.order, ...K.allKeys()])) { S.prog[id] = {}; K.save(id, {}); }
      toast("消去しました"); renderHome();
    }
  };
}

// ---------------------------------------------------------------- keys & nav
$("#nav-home").onclick = renderHome;
$("#nav-settings").onclick = renderSettings;
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
  const s = S.session;
  if (S.view !== "quiz" || !s) return;
  const q = s.qs[s.i], k = e.key.toLowerCase();
  if (e.key === "Enter") {
    e.preventDefault();
    if (q.type === "free") { if (!s.answered) { s.answered = true; renderQuestion(); } }
    else s.answered ? next() : submit();
    return;
  }
  if (q.type === "tf") {
    if (k === "o" || k === "1") choose("○");
    if (k === "x" || k === "2") choose("×");
    return;
  }
  const opts = optsOf(q);
  const ia = opts.findIndex((o) => o[0] === k);
  const idx = ia >= 0 ? ia : "123456789".indexOf(k);
  if (idx >= 0 && opts[idx]) choose(opts[idx][0]);
});

boot();
