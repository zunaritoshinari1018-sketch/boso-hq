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
  } catch {
    $("#gateMsg").textContent = "まだAI社員の作業データが届いていません。";
    return;
  }
  const saved = store.get("boso_pass", null);
  if (saved) unlock(saved, true);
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
  let lines = String(s).split("\n").filter(l => !l.includes("【要確認】"));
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

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 1600); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
}

// ---------- 画面 ----------
const VIEWS = [["today", "◉", "今日"], ["stock", "☰", "作り置き"], ["nums", "▲", "数字"], ["more", "⋯", "その他"]];
let view = "today", filter = "all", done = {}, tasks = {};

function start() {
  done = store.get("boso_done_" + D.date, {});
  tasks = store.get("boso_tasks_" + D.date, {});
  $("#day").textContent = D.day ? `DAY ${D.day}` : "準備中";
  $("#tabbar").innerHTML = VIEWS.map(([id, ic, t]) => `<button type="button" data-v="${id}"><b aria-hidden="true">${ic}</b>${t}</button>`).join("");
  $$("#tabbar button").forEach(b => b.addEventListener("click", () => go(b.dataset.v)));
  addEventListener("hashchange", () => go(location.hash.slice(1) || "today", true));
  go(location.hash.slice(1) || "today", true);
}
function go(v, fromHash) {
  if (!VIEWS.some(x => x[0] === v)) v = "today";
  view = v;
  if (!fromHash) history.replaceState(null, "", "#" + v);
  $$("#tabbar button").forEach(b => { b.classList.toggle("cur", b.dataset.v === v); b.setAttribute("aria-current", b.dataset.v === v ? "page" : "false"); });
  draw();
  scrollTo(0, 0);
}
function draw() {
  $("#main").innerHTML = ({ today, stock, nums, more })[view]();
  wire();
}

const picks = () => new Set(D.recommend?.picks || []);
const meter = (label, v, goal) => `<div class="meter"><div class="row1"><span>${label}</span><span><b>${fmt(v ?? 0)}</b> / ${fmt(goal)}人</span></div><div class="bar"><i style="width:${Math.min(100, (v || 0) / goal * 100)}%"></i></div></div>`;

function postParts(p) {
  const ps = parts(p);
  return ps.map((s, i) => `<div class="part">${ps.length > 1 ? `<span class="lab">${i === 0 ? "1つ目（投稿）" : `${i + 1}つ目（自分の投稿にスレッドでつなげる）`}</span>` : ""}
    <p class="text">${esc(s)}</p>
    <button type="button" class="${i === 0 ? "main" : ""}" data-copy="${p.no}-${i}">${ps.length > 1 ? `${i + 1}つ目をコピー` : "コピー"}</button></div>`).join("");
}
const doneBtn = p => `<button type="button" class="ghost" data-done="${p.no}">${done[p.no] ? "✓ 投稿済み（取り消す）" : "投稿したらタップ"}</button>`;

function today() {
  const d = D, k = d.kpi || {}, g = d.goals, pk = d.posts.filter(p => picks().has(p.no));
  const left = pk.filter(p => !done[p.no]).length;
  const list = [...(d.pdca?.human_tasks || []), `人の投稿に、自分の言葉で返信 ${d.recommend?.replies ?? 0}件`, "自分の投稿についた返信に、全部返す"];
  const missing = ["threads", "line"].filter(x => !d.setup?.[x]).length;
  return `
  <section class="box">
    <p class="say">${esc(d.pdca?.message || "おはようございます。今日の準備ができています。")}</p>
    <div class="meters" style="margin-top:14px">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div>
    ${missing ? `<p class="note" style="margin-top:12px">Threads・LINEがまだつながっていないので、数字は0のままです（その他 › 接続状況）</p>` : ""}
  </section>

  <section>
    <h2 style="font-size:15px;color:var(--cy);margin:0 0 10px 4px">今日の投稿 ${pk.length}本 ${pk.length ? `<span class="small">（あと${left}本）</span>` : ""}</h2>
    <div style="display:grid;gap:14px">
    ${pk.map(p => `<article class="post ${done[p.no] ? "done" : ""}">
      <div class="when"><span>目安</span><b>${esc(p.time || "")}</b><span class="st">${done[p.no] ? "✓ 投稿済み" : ""}</span></div>
      ${postParts(p)}
      ${doneBtn(p)}
    </article>`).join("") || `<p class="box small">今日のおすすめはありません。</p>`}
    </div>
  </section>

  <section class="box tasks"><h2>今日やること<span class="n">${list.filter((_, i) => tasks[i]).length}/${list.length}</span></h2>
    ${list.map((t, i) => `<label><input type="checkbox" data-task="${i}" ${tasks[i] ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}
  </section>`;
}

function stock() {
  const pk = picks();
  const all = D.posts.filter(p => !pk.has(p.no));
  const rows = all.filter(p => filter === "all" || (filter === "list" && p.kind === "list") || (filter === "grow" && p.kind === "grow") || (filter === "todo" && !done[p.no]));
  return `
  <section class="box"><p class="say">今日のおすすめ以外の下書きです。<b>ネタに困った日や、追加で出したい日</b>に使ってください。タップで全文が開きます。</p></section>
  <div class="chips" role="group" aria-label="絞り込み">${[["all", `全部 ${all.length}`], ["list", "LINEに誘う"], ["grow", "フォロワーを増やす"], ["todo", "まだ使ってない"]].map(([v, t]) => `<button type="button" data-f="${v}" class="${filter === v ? "on" : ""}" aria-pressed="${filter === v}">${t}</button>`).join("")}</div>
  <div class="list">
  ${rows.map(p => `<details class="item ${done[p.no] ? "done" : ""}">
    <summary><span class="k ${p.kind === "list" ? "ls" : ""}">${p.kind === "list" ? "LINE" : "伸ばす"}</span><span class="head">${esc(parts(p)[0] || "")}</span><span class="chev" aria-hidden="true">›</span></summary>
    <div class="body">${postParts(p)}${(p.flags || []).map(x => `<p class="note">⚠ ${esc(x)}</p>`).join("")}${doneBtn(p)}
      <p class="small" style="margin:0">${esc(p.type)}${p.why ? `｜${esc(p.why)}` : ""}</p></div>
  </details>`).join("") || `<p class="small">該当する下書きはありません。</p>`}
  </div>`;
}

const hbars = (rows, val, unit = "") => {
  const max = Math.max(1, ...rows.map(r => r[val] || 0));
  return rows.map(r => `<div class="hbar"><span>${esc(r.k)}</span><span><i style="width:${(r[val] || 0) / max * 100}%"></i></span><span>${fmt(r[val])}${unit}</span></div>`).join("");
};
function lineChart(hist, keys) {
  const pts = hist.filter(h => keys.some(k => h[k] != null));
  if (pts.length < 2) return `<p class="small">2日分以上の記録がたまるとグラフになります。</p>`;
  const W = 600, H = 200, P = 30, max = Math.max(1, ...pts.flatMap(h => keys.map(k => h[k] || 0)));
  const x = i => P + i * (W - 2 * P) / (pts.length - 1), y = v => H - P - (v || 0) / max * (H - 2 * P);
  const colors = ["#39e1ff", "#5dffb1"];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="フォロワーとLINEの推移">` +
    keys.map((k, j) => `<polyline fill="none" stroke="${colors[j]}" stroke-width="2.5" points="${pts.map((h, i) => `${x(i)},${y(h[k])}`).join(" ")}"/>`).join("") +
    `<text x="${P}" y="${H - 8}" fill="#8fa9ba" font-size="12">${esc(pts[0].date)}</text><text x="${W - P}" y="${H - 8}" fill="#8fa9ba" font-size="12" text-anchor="end">${esc(pts.at(-1).date)}</text></svg>`;
}
function nums() {
  const d = D, k = d.kpi || {}, g = d.goals, m = d.manual || {}, days = Object.keys(m).sort();
  const sum = key => days.reduce((s, x) => s + (+m[x][key] || 0), 0);
  const empty = !d.setup?.threads;
  return `
  <section class="box"><h2>目標まで</h2><div class="meters">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div>
    <div class="chart" style="margin-top:12px">${lineChart(d.history || [], ["followers", "line"])}</div></section>
  ${empty ? `<p class="note">Threadsがつながると、ここに表示数・反応・伸びた投稿が出ます。</p>` : ""}
  <section class="box"><h2>直近7日</h2><div class="kpis">
    <div class="kpi"><span>表示</span><b>${fmt(k.views7)}</b></div>
    <div class="kpi"><span>反応率</span><b>${k.eng7 == null ? "—" : k.eng7 + "%"}</b></div>
    <div class="kpi"><span>返信</span><b>${fmt(k.replies7)}</b></div>
    <div class="kpi"><span>リンクのタップ</span><b>${fmt(k.clicks7)}</b></div></div></section>
  ${(d.top_posts || []).length ? `<section class="box"><h2>伸びた投稿</h2><ul class="clean">${d.top_posts.map(p => `<li>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.text.slice(0, 50))}…</a>` : esc(p.text.slice(0, 50))}<br><span class="small">表示 ${fmt(p.views)}・いいね ${fmt(p.likes)}・返信 ${fmt(p.replies)}</span></li>`).join("")}</ul></section>` : ""}
  ${(d.by_type || []).length ? `<section class="box"><h2>型ごとの平均表示</h2>${hbars(d.by_type, "views")}</section>` : ""}
  ${(d.by_hour || []).length ? `<section class="box"><h2>時間帯ごとの平均表示</h2>${hbars(d.by_hour.map(r => ({ ...r, k: r.k + "時" })), "views")}</section>` : ""}
  <section class="box"><h2>売上までの流れ</h2>${hbars([{ k: "LINE登録", v: k.line ?? sum("line") }, { k: "動画を見た", v: sum("vsl") }, { k: "設計会予約", v: sum("booked") }, { k: "成約", v: sum("closed") }], "v", "人")}
    <p style="margin:8px 0 0">売上合計：<b>${sum("sales") ? "¥" + fmt(sum("sales")) : "—"}</b></p></section>`;
}

function more() {
  const d = D, s = d.setup || {}, p = d.pdca || {};
  const next = new Date(); next.setHours(9, 17, 0, 0); if (next < new Date()) next.setDate(next.getDate() + 1);
  const st = (ok, t, ng) => `<div><span>${t}</span><span class="${ok ? "ok" : "ng"}">${ok ? "OK" : ng}</span></div>`;
  return `
  <section class="box"><h2>LINE</h2>
    <div class="setting"><span>投稿にLINEへの案内を入れる<br><span class="small">LINE公式ができたらONにしてください。OFFのあいだは、案内の行をはずしてコピーします。</span></span>
    <label class="switch"><input type="checkbox" id="lineOn" aria-label="投稿にLINEへの案内を入れる" ${store.get("boso_line_on", false) ? "checked" : ""}><span></span></label></div></section>

  <section class="box"><h2>接続状況</h2><div class="status">
    ${st(s.ai, "AIの下書き", "止まっています")}${st(s.threads, "Threadsの数字", "まだ（はじめに.md ②）")}${st(s.line, "LINEの人数", "まだ（はじめに.md ③）")}</div>
    <p class="small" style="margin:10px 0 0">最終作業 ${new Date(d.generated_at).toLocaleString("ja-JP")}｜次回 ${next.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}ごろ</p></section>

  <section class="box"><h2>AI社員の振り返り</h2>
    ${p.plan?.theme ? `<p style="margin:0 0 8px"><b>今日のテーマ：</b>${esc(p.plan.theme)}</p>` : ""}
    ${(p.act || []).length ? `<p class="small" style="margin:0">今日から直すこと</p><ul class="clean">${p.act.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${(p.check?.good || []).length ? `<p class="small" style="margin:8px 0 0">良かった</p><ul class="clean">${p.check.good.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${(p.check?.bad || []).length ? `<p class="small" style="margin:8px 0 0">悪かった</p><ul class="clean">${p.check.bad.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${p.forecast ? `<p class="small" style="margin:8px 0 0">見込み：${esc(p.forecast)}</p>` : ""}
    ${(p.trend_patterns || []).length ? `<details class="more" style="margin-top:8px"><summary>伸びている投稿の骨格</summary><ul class="clean">${p.trend_patterns.map(t => `<li>${esc(t.pattern)}<br><span class="small">${esc(t.use)}</span></li>`).join("")}</ul></details>` : ""}
  </section>

  ${(d.dropped || []).length ? `<section class="box"><details class="more"><summary>ルールに引っかかって外した下書き ${d.dropped.length}本</summary><ul class="clean small">${d.dropped.map(x => `<li>${esc(x.head)}… → ${esc(x.why)}</li>`).join("")}</ul></details></section>` : ""}
  <section class="box"><details class="more"><summary>今朝の作業記録</summary><div class="logs" style="margin-top:8px">${esc((d.logs || []).join("\n"))}</div></details></section>`;
}

function wire() {
  $$("[data-copy]").forEach(b => b.addEventListener("click", async () => {
    const [no, i] = b.dataset.copy.split("-").map(Number);
    await copy(parts(D.posts.find(p => p.no === no))[i]);
    toast("コピーしました"); const t = b.textContent; b.textContent = "✓ コピーしました"; setTimeout(() => { b.textContent = t; }, 1500);
  }));
  $$("[data-done]").forEach(b => b.addEventListener("click", () => {
    const no = +b.dataset.done; done[no] = !done[no]; store.set("boso_done_" + D.date, done);
    const open = $$("details.item[open] [data-done]").map(x => x.dataset.done);
    draw(); open.forEach(n => { const el = document.querySelector(`[data-done="${n}"]`)?.closest("details"); if (el) el.open = true; });
    if (done[no]) toast("おつかれさまです");
  }));
  $$("[data-task]").forEach(c => c.addEventListener("change", () => { tasks[c.dataset.task] = c.checked; store.set("boso_tasks_" + D.date, tasks); draw(); }));
  $$("[data-f]").forEach(b => b.addEventListener("click", () => { filter = b.dataset.f; draw(); }));
  $("#lineOn")?.addEventListener("change", e => { store.set("boso_line_on", e.target.checked); toast(e.target.checked ? "LINEの案内を入れます" : "LINEの案内をはずします"); });
}

load();
}
