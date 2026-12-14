{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = v => v == null ? "—" : Number(v).toLocaleString("ja-JP");
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const ub = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function decrypt(box, pass) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: ub(box.salt), iterations: box.iter }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub(box.iv) }, key, ub(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

let BOX = null, D = null;
async function load() {
  try {
    const r = await fetch("data.enc.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw 0;
    BOX = await r.json();
  } catch { $("#gateMsg").textContent = "まだAI社員の作業データが届いていません。"; return; }
  const saved = store.get("boso_pass", null);
  if (saved) unlock(saved, true); else $("#pass").focus();
}
async function unlock(pass, silent) {
  try {
    D = await decrypt(BOX, pass);
    if ($("#remember").checked) store.set("boso_pass", pass);
    $("#gate").hidden = true; $("#app").hidden = false;
    start();
  } catch {
    if (!silent) $("#gateMsg").textContent = "合言葉が違います。";
    store.del("boso_pass");
  }
}
$("#gateForm").addEventListener("submit", e => { e.preventDefault(); unlock($("#pass").value); });
$("#lock").addEventListener("click", () => { store.del("boso_pass"); location.hash = ""; location.reload(); });

// ---------- 文章の整え ----------
// LINEがまだ無いあいだは、LINEへの案内の行をはずして表示・コピーする
const CTA = /プロフ.{0,4}LINE|LINEで「|LINEで『|LINEを追加/;
const AFTER = /^(そのまま届きます。|キットが届きます。|『.+』が届きます。)$/;
function tidy(s) {
  // 【要確認】の行と、DM・コメントへの誘導（BANの原因になりやすい）は、いつもはずす
  let lines = String(s).split("\n").filter(l => !l.includes("【要確認】") && !/DMで|DMください|コメントで「|返信で「|次回|次の投稿で|お楽しみに/.test(l));
  if (!store.get("boso_line_on", false)) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      if (CTA.test(lines[i])) { if (AFTER.test((lines[i + 1] || "").trim())) i++; continue; }
      out.push(lines[i]);
    }
    lines = out;
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
const parts = p => p.segments.map(tidy).filter(Boolean);
const len = s => [...s].length;

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 1800); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
}
// Threadsの投稿画面を、本文を入れた状態で新しいタブに開く（投稿ボタンは自分で押す）
const intent = text => "https://www.threads.com/intent/post?text=" + encodeURIComponent(text);

// ---------- 画面 ----------
const VIEWS = [["today", "◉", "今日"], ["stock", "☰", "作り置き"], ["nums", "▲", "数字"], ["more", "⚙", "その他"]];
let view = "today", filter = "all", sel = null, done = {}, tasks = {};
const picks = () => new Set(D.recommend?.picks || []);
const stockRows = () => {
  const pk = picks();
  return D.posts.filter(p => !pk.has(p.no)).filter(p => filter === "all" || (filter === "list" && p.kind === "list") || (filter === "grow" && p.kind === "grow") || (filter === "todo" && !done[p.no]));
};

function start() {
  done = store.get("boso_done_" + D.date, {});
  tasks = store.get("boso_tasks_" + D.date, {});
  $("#day").textContent = D.day ? `DAY ${D.day} / ${D.goals.days}` : "準備中";
  const next = new Date(); next.setHours(9, 17, 0, 0); if (next < new Date()) next.setDate(next.getDate() + 1);
  $("#runinfo").innerHTML = `最終作業 ${new Date(D.generated_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}<br>次回 ${next.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}ごろ`;
  addEventListener("hashchange", () => go(location.hash.slice(1) || "today", true));
  addEventListener("keydown", keys);
  go(location.hash.slice(1) || "today", true);
}
function nav() {
  const left = D.posts.filter(p => picks().has(p.no) && !done[p.no]).length;
  $("#nav").innerHTML = VIEWS.map(([id, ic, t], i) => `<button type="button" data-v="${id}" class="${view === id ? "cur" : ""}" aria-current="${view === id ? "page" : "false"}"><span class="ic" aria-hidden="true">${ic}</span>${t}${id === "today" && left ? `<span class="badge">${left}</span>` : ""}<kbd>${i + 1}</kbd></button>`).join("");
  $$("#nav button").forEach(b => b.addEventListener("click", () => go(b.dataset.v)));
}
function go(v, fromHash) {
  if (!VIEWS.some(x => x[0] === v)) v = "today";
  view = v;
  if (!fromHash) history.replaceState(null, "", "#" + v);
  draw(); scrollTo(0, 0);
}
function draw() { nav(); $("#main").innerHTML = ({ today, stock, nums, more })[view](); wire(); }

const meter = (label, v, goal) => `<div class="meter"><div class="row1"><span>${label}</span><span><b>${fmt(v ?? 0)}</b> / ${fmt(goal)}人</span></div><div class="bar"><i style="width:${Math.min(100, (v || 0) / goal * 100)}%"></i></div></div>`;

// 投稿1本ぶん：左に本文、右に操作
function postBody(p) {
  const ps = parts(p);
  return ps.map((s, i) => `<div class="part">
    ${ps.length > 1 ? `<span class="lab">${i === 0 ? "① 最初の投稿" : `② ①を投稿したあと、自分の投稿に「スレッドを追加」して貼る`}</span>` : ""}
    <p class="text">${esc(s)}</p>
    <div class="acts">
      ${i === 0 ? `<button type="button" class="main" data-open="${p.no}">Threadsで開く ↗</button>` : ""}
      <button type="button" class="${i === 0 ? "" : "main"}" data-copy="${p.no}-${i}">${ps.length > 1 ? `${i === 0 ? "①" : "②"}をコピー` : "コピー"}</button>
      <span class="hint">${len(s)}字${i === 0 ? "｜「Threadsで開く」で本文入りの投稿画面が開きます。投稿ボタンは自分で押します" : ""}</span>
    </div></div>`).join("");
}
const doneBtn = p => `<button type="button" class="${done[p.no] ? "ghost" : ""}" data-done="${p.no}">${done[p.no] ? "取り消す" : "✓ 投稿した"}</button>`;

function today() {
  const d = D, k = d.kpi || {}, g = d.goals, pk = d.posts.filter(p => picks().has(p.no));
  const left = pk.filter(p => !done[p.no]).length;
  const list = [...(d.pdca?.human_tasks || []), `人の投稿に、自分の言葉で返信 ${d.recommend?.replies ?? 0}件`, "自分の投稿についた返信に、全部返す"];
  const missing = ["threads", "line"].filter(x => !d.setup?.[x]).length;
  return `
  <div class="pagehead"><h1>今日の投稿 ${pk.length}本</h1><span class="small">${pk.length ? (left ? `あと${left}本` : "今日の分はすべて投稿済みです") : ""}</span></div>
  <div class="today">
    <div class="stack">
      ${pk.map(p => `<article class="post ${done[p.no] ? "done" : ""}">
        <div class="when"><span>投稿の目安</span><b>${esc(p.time || "")}</b><span class="st ${done[p.no] ? "ok" : ""}">${done[p.no] ? "✓ 投稿済み" : ""}</span></div>
        ${postBody(p)}
        <div class="postfoot"><span class="small">投稿したら押してください（明日の振り返りに使います）</span>${doneBtn(p)}</div>
      </article>`).join("") || `<div class="box small">今日のおすすめはありません。「作り置き」から選んでください。</div>`}
      <p class="small">もっと出したい日は、左の「作り置き」から選べます。</p>
    </div>
    <div class="rail stack">
      <section class="box">
        <h2>AI社員より</h2>
        <p class="say">${esc(d.pdca?.message || "おはようございます。今日の準備ができています。")}</p>
      </section>
      <section class="box"><h2>目標まで</h2>
        <div class="meters">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div>
        ${missing ? `<p class="note" style="margin-top:12px">Threads・LINEがまだつながっていないので、数字は0のままです。</p>` : ""}
      </section>
      <section class="box tasks"><h2>今日やること<span class="n">${list.filter((_, i) => tasks[i]).length}/${list.length}</span></h2>
        ${list.map((t, i) => `<label><input type="checkbox" data-task="${i}" ${tasks[i] ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}
      </section>
    </div>
  </div>`;
}

function stock() {
  const rows = stockRows(), total = D.posts.length - picks().size;
  if (!rows.some(p => p.no === sel)) sel = rows[0]?.no ?? null;
  const p = D.posts.find(x => x.no === sel);
  return `
  <div class="pagehead"><h1>作り置き</h1><span class="small">今日のおすすめ以外の下書き ${total}本。ネタに困った日や、追加で出したい日に。</span>
    <span class="keys"><span><kbd>↑</kbd><kbd>↓</kbd> 選ぶ</span><span><kbd>C</kbd> コピー</span><span><kbd>O</kbd> Threadsで開く</span><span><kbd>D</kbd> 投稿した</span></span></div>
  <div class="stock">
    <div class="listcol">
      <div class="chips" role="group" aria-label="絞り込み">${[["all", "全部"], ["list", "LINEに誘う"], ["grow", "フォロワーを増やす"], ["todo", "まだ使ってない"]].map(([v, t]) => `<button type="button" data-f="${v}" class="${filter === v ? "on" : ""}" aria-pressed="${filter === v}">${t}</button>`).join("")}</div>
      <div class="list" id="list" role="listbox" aria-label="下書き">
        ${rows.map(r => `<button type="button" role="option" aria-selected="${r.no === sel}" class="item ${r.no === sel ? "sel" : ""} ${done[r.no] ? "done" : ""}" data-sel="${r.no}"><span class="k ${r.kind === "list" ? "ls" : ""}">${r.kind === "list" ? "LINE" : "伸ばす"}</span><span class="head">${esc(parts(r)[0] || "")}</span></button>`).join("") || `<p class="small">該当する下書きはありません。</p>`}
      </div>
    </div>
    ${p ? `<article class="post ${done[p.no] ? "done" : ""}">
      <div class="meta"><span class="k ${p.kind === "list" ? "ls" : ""}">${p.kind === "list" ? "LINEに誘う" : "フォロワーを増やす"}</span><span>${esc(p.type)}</span>${p.why ? `<span>｜${esc(p.why)}</span>` : ""}<span class="st ok" style="margin-left:auto">${done[p.no] ? "✓ 投稿済み" : ""}</span></div>
      ${postBody(p)}
      ${(p.flags || []).map(x => `<p class="note">⚠ ${esc(x)}</p>`).join("")}
      <div class="postfoot"><span class="small">投稿したら押してください</span>${doneBtn(p)}</div>
    </article>` : `<div class="box small">左の一覧から選んでください。</div>`}
  </div>`;
}

const hbars = (rows, val, unit = "") => {
  const max = Math.max(1, ...rows.map(r => r[val] || 0));
  return rows.map(r => `<div class="hbar"><span>${esc(r.k)}</span><span><i style="width:${(r[val] || 0) / max * 100}%"></i></span><span>${fmt(r[val])}${unit}</span></div>`).join("");
};
function lineChart(hist, keys) {
  const pts = hist.filter(h => keys.some(k => h[k] != null));
  if (pts.length < 2) return `<p class="small">2日分以上の記録がたまるとグラフになります。</p>`;
  const W = 800, H = 220, P = 30, max = Math.max(1, ...pts.flatMap(h => keys.map(k => h[k] || 0)));
  const x = i => P + i * (W - 2 * P) / (pts.length - 1), y = v => H - P - (v || 0) / max * (H - 2 * P);
  const colors = ["#39e1ff", "#5dffb1"];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="フォロワーとLINEの推移">` +
    keys.map((k, j) => `<polyline fill="none" stroke="${colors[j]}" stroke-width="2.5" points="${pts.map((h, i) => `${x(i)},${y(h[k])}`).join(" ")}"/>`).join("") +
    `<text x="${P}" y="${H - 8}" fill="#8fa9ba" font-size="12">${esc(pts[0].date)}</text><text x="${W - P}" y="${H - 8}" fill="#8fa9ba" font-size="12" text-anchor="end">${esc(pts.at(-1).date)}</text></svg>`;
}
function nums() {
  const d = D, k = d.kpi || {}, g = d.goals, m = d.manual || {}, days = Object.keys(m).sort();
  const sum = key => days.reduce((s, x) => s + (+m[x][key] || 0), 0);
  return `
  <div class="pagehead"><h1>数字</h1><span class="small">${d.setup?.threads ? "Threadsの公式APIから、毎朝読み取っています。" : "Threadsがつながると、表示数・反応・伸びた投稿がここに出ます。"}</span></div>
  <div class="stack">
    <div class="grid2">
      <section class="box"><h2>目標まで（${g.days}日でフォロワー${fmt(g.followers)}人・LINE${fmt(g.line)}人）</h2><div class="meters">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div></section>
      <section class="box"><h2>直近7日</h2><div class="kpis">
        <div class="kpi"><span>表示</span><b>${fmt(k.views7)}</b></div><div class="kpi"><span>反応率</span><b>${k.eng7 == null ? "—" : k.eng7 + "%"}</b></div>
        <div class="kpi"><span>返信</span><b>${fmt(k.replies7)}</b></div><div class="kpi"><span>リンクのタップ</span><b>${fmt(k.clicks7)}</b></div></div></section>
    </div>
    <section class="box"><h2>推移</h2><div class="chart">${lineChart(d.history || [], ["followers", "line"])}</div></section>
    <div class="grid3">
      <section class="box"><h2>型ごとの平均表示</h2>${hbars(d.by_type || [], "views") || `<p class="small">投稿がたまると出ます。</p>`}</section>
      <section class="box"><h2>時間帯ごとの平均表示</h2>${hbars((d.by_hour || []).map(r => ({ ...r, k: r.k + "時" })), "views") || `<p class="small">投稿がたまると出ます。</p>`}</section>
      <section class="box"><h2>売上までの流れ</h2>${hbars([{ k: "LINE登録", v: k.line ?? sum("line") }, { k: "動画を見た", v: sum("vsl") }, { k: "設計会予約", v: sum("booked") }, { k: "成約", v: sum("closed") }], "v", "人")}
        <p style="margin:8px 0 0">売上合計：<b>${sum("sales") ? "¥" + fmt(sum("sales")) : "—"}</b></p></section>
    </div>
    ${(d.top_posts || []).length ? `<section class="box"><h2>伸びた投稿</h2><ul class="clean">${d.top_posts.map(p => `<li>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.text.slice(0, 70))}…</a>` : esc(p.text.slice(0, 70))}<br><span class="small">表示 ${fmt(p.views)}・いいね ${fmt(p.likes)}・返信 ${fmt(p.replies)}</span></li>`).join("")}</ul></section>` : ""}
  </div>`;
}

function more() {
  const d = D, s = d.setup || {}, p = d.pdca || {};
  const st = (ok, t, ng) => `<div><span>${t}</span><span class="${ok ? "ok" : "ng"}">${ok ? "OK" : ng}</span></div>`;
  return `
  <div class="pagehead"><h1>その他</h1></div>
  <div class="grid2">
    <div class="stack">
      <section class="box"><h2>LINE</h2>
        <div class="setting"><span>投稿にLINEへの案内を入れる<br><span class="small">LINE公式ができたらONに。OFFのあいだは、案内の行をはずして表示・コピーします。</span></span>
        <label class="switch"><input type="checkbox" id="lineOn" aria-label="投稿にLINEへの案内を入れる" ${store.get("boso_line_on", false) ? "checked" : ""}><span></span></label></div></section>
      <section class="box"><h2>接続状況</h2><div class="status">
        ${st(s.ai, "AIの下書き", "今日は止まっています")}${st(s.threads, "Threadsの数字", "まだ（はじめに.md ②）")}${st(s.line, "LINEの人数", "まだ（はじめに.md ③）")}</div></section>
      <section class="box"><h2>キーボード</h2><div class="keys" style="display:grid;gap:6px">
        <span><kbd>1</kbd>〜<kbd>4</kbd> 画面を切り替え</span><span>作り置きで <kbd>↑</kbd><kbd>↓</kbd> 選ぶ・<kbd>C</kbd> コピー・<kbd>O</kbd> Threadsで開く・<kbd>D</kbd> 投稿した</span></div></section>
    </div>
    <div class="stack">
      <section class="box"><h2>AI社員の振り返り</h2>
        ${p.plan?.theme ? `<p style="margin:0 0 8px"><b>今日のテーマ：</b>${esc(p.plan.theme)}</p>` : ""}
        ${(p.act || []).length ? `<p class="small" style="margin:0">今日から直すこと</p><ul class="clean">${p.act.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
        ${(p.check?.good || []).length ? `<p class="small" style="margin:8px 0 0">良かった</p><ul class="clean">${p.check.good.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
        ${(p.check?.bad || []).length ? `<p class="small" style="margin:8px 0 0">悪かった</p><ul class="clean">${p.check.bad.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
        ${p.forecast ? `<p class="small" style="margin:8px 0 0">見込み：${esc(p.forecast)}</p>` : ""}
        ${(p.trend_patterns || []).length ? `<details class="more" style="margin-top:8px"><summary>伸びている投稿の骨格</summary><ul class="clean">${p.trend_patterns.map(t => `<li>${esc(t.pattern)}<br><span class="small">${esc(t.use)}</span></li>`).join("")}</ul></details>` : ""}
      </section>
      ${(d.dropped || []).length ? `<section class="box"><details class="more"><summary>ルールに引っかかって外した下書き ${d.dropped.length}本</summary><ul class="clean small">${d.dropped.map(x => `<li>${esc(x.head)}… → ${esc(x.why)}</li>`).join("")}</ul></details></section>` : ""}
      <section class="box"><details class="more"><summary>今朝の作業記録</summary><div class="logs">${esc((d.logs || []).join("\n"))}</div></details></section>
    </div>
  </div>`;
}

// ---------- 操作 ----------
async function doCopy(no, i, btn) {
  const text = parts(D.posts.find(p => p.no === no))[i];
  if (!text) { toast("この投稿は1つだけです"); return; }
  await copy(text);
  toast(i === 0 ? "コピーしました" : "②をコピーしました");
  if (btn) { const t = btn.textContent; btn.textContent = "✓ コピーしました"; setTimeout(() => { btn.textContent = t; }, 1500); }
}
function doOpen(no) {
  const p = D.posts.find(x => x.no === no), first = parts(p)[0];
  copy(first);
  window.open(intent(first), "_blank", "noopener");
  toast(parts(p).length > 1 ? "Threadsを開きました。投稿したら②をコピーしてつなげます" : "Threadsを開きました");
}
function doDone(no) {
  done[no] = !done[no]; store.set("boso_done_" + D.date, done);
  draw(); if (done[no]) toast("おつかれさまです");
}
function wire() {
  $$("[data-copy]").forEach(b => b.addEventListener("click", () => { const [no, i] = b.dataset.copy.split("-").map(Number); doCopy(no, i, b); }));
  $$("[data-open]").forEach(b => b.addEventListener("click", () => doOpen(+b.dataset.open)));
  $$("[data-done]").forEach(b => b.addEventListener("click", () => doDone(+b.dataset.done)));
  $$("[data-task]").forEach(c => c.addEventListener("change", () => { tasks[c.dataset.task] = c.checked; store.set("boso_tasks_" + D.date, tasks); draw(); }));
  $$("[data-f]").forEach(b => b.addEventListener("click", () => { filter = b.dataset.f; draw(); }));
  $$("[data-sel]").forEach(b => b.addEventListener("click", () => { sel = +b.dataset.sel; draw(); $(`[data-sel="${sel}"]`)?.focus(); }));
  $("#lineOn")?.addEventListener("change", e => { store.set("boso_line_on", e.target.checked); toast(e.target.checked ? "LINEの案内を入れます" : "LINEの案内をはずします"); });
}
function keys(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const n = "1234".indexOf(e.key);
  if (n >= 0) { go(VIEWS[n][0]); return; }
  const target = view === "stock" ? sel : view === "today" ? D.posts.find(p => picks().has(p.no) && !done[p.no])?.no ?? D.recommend?.picks?.[0] : null;
  if (view === "stock" && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "j" || e.key === "k")) {
    const rows = stockRows(), i = rows.findIndex(r => r.no === sel), d = (e.key === "ArrowDown" || e.key === "j") ? 1 : -1;
    const nx = rows[Math.max(0, Math.min(rows.length - 1, i + d))]; if (!nx) return;
    e.preventDefault(); sel = nx.no; draw(); const el = $(`[data-sel="${sel}"]`); el?.focus(); el?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (target == null) return;
  if (e.key === "c" || e.key === "C") { e.preventDefault(); doCopy(target, e.shiftKey ? 1 : 0); }
  else if (e.key === "o" || e.key === "O") { e.preventDefault(); doOpen(target); }
  else if (e.key === "d" || e.key === "D") { e.preventDefault(); doDone(target); }
}

load();
}
