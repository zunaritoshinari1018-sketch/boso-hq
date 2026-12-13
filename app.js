{
const $ = s => document.querySelector(s);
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
    $("#gateMsg").textContent = "まだAI社員の初回の作業が終わっていません（設定が終わると毎朝ここにデータが届きます）。";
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
    render();
  } catch {
    if (!silent) $("#gateMsg").textContent = "合言葉が違います。";
    store.del("boso_pass");
  }
}

$("#gateForm").addEventListener("submit", e => { e.preventDefault(); unlock($("#pass").value); });
$("#lock").addEventListener("click", () => { store.del("boso_pass"); location.reload(); });

// ---------- 部品 ----------
function ring(value, goal, label) {
  const p = Math.max(0, Math.min(1, (value || 0) / goal)), R = 80, C = 2 * Math.PI * R;
  return `<svg viewBox="0 0 200 200" role="img" aria-label="${esc(label)} ${fmt(value)} / ${fmt(goal)}">
    <circle cx="100" cy="100" r="${R}" fill="none" stroke="rgba(57,225,255,.12)" stroke-width="12"/>
    <circle cx="100" cy="100" r="${R}" fill="none" stroke="#39e1ff" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${C * p} ${C}" transform="rotate(-90 100 100)" style="filter:drop-shadow(0 0 6px #39e1ff)"/>
    <circle cx="100" cy="100" r="62" fill="none" stroke="rgba(57,225,255,.25)" stroke-dasharray="2 6"/>
    <text x="100" y="96" text-anchor="middle" fill="#8ff3ff" font-family="Orbitron" font-size="26" font-weight="700">${Math.round(p * 100)}%</text>
    <text x="100" y="122" text-anchor="middle" fill="#8fb0c4" font-size="12">${esc(label)}</text></svg>`;
}
const delta = v => v == null ? "" : `<span class="delta ${v < 0 ? "neg" : ""}">${v >= 0 ? "+" : ""}${fmt(v)}（前日比）</span>`;
const bars = (rows, val, unit = "") => {
  const max = Math.max(1, ...rows.map(r => r[val] || 0));
  return rows.map(r => `<div class="bar"><span>${esc(r.k)}</span><span><i style="width:${(r[val] || 0) / max * 100}%"></i></span><span>${fmt(r[val])}${unit}</span></div>`).join("");
};
function line(hist, keys) {
  const pts = hist.filter(h => keys.some(k => h[k] != null));
  if (pts.length < 2) return `<p class="small">2日分以上の記録がたまるとグラフになります。</p>`;
  const W = 600, H = 200, P = 30, max = Math.max(1, ...pts.flatMap(h => keys.map(k => h[k] || 0)));
  const x = i => P + i * (W - 2 * P) / (pts.length - 1), y = v => H - P - (v || 0) / max * (H - 2 * P);
  const colors = ["#39e1ff", "#5dffb1"];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="推移">` +
    keys.map((k, j) => `<polyline fill="none" stroke="${colors[j]}" stroke-width="2.5" points="${pts.map((h, i) => `${x(i)},${y(h[k])}`).join(" ")}"/>` +
      `<text x="${W - P}" y="${y(pts.at(-1)[k]) - 8}" fill="${colors[j]}" font-size="13" text-anchor="end">${k === "followers" ? "フォロワー" : "LINE"} ${fmt(pts.at(-1)[k])}</text>`).join("") +
    `<text x="${P}" y="${H - 8}" fill="#8fb0c4" font-size="12">${esc(pts[0].date)}</text><text x="${W - P}" y="${H - 8}" fill="#8fb0c4" font-size="12" text-anchor="end">${esc(pts.at(-1).date)}</text></svg>`;
}
const segHtml = s => esc(s).split("\n").map(l => l.includes("【要確認】") ? `<span class="need">${l}</span>` : l).join("\n");
const clean = s => s.split("\n").filter(l => !l.includes("【要確認】")).join("\n");

// ---------- 画面 ----------
const SECTIONS = [["now", "司令"], ["drafts", "今日の25本"], ["pdca", "PDCA"], ["nums", "数字"], ["research", "リサーチ"], ["funnel", "売上導線"], ["log", "作業ログ"]];

function render() {
  const d = D, k = d.kpi || {}, g = d.goals;
  const next = new Date(); next.setHours(6, 17, 0, 0); if (next < new Date()) next.setDate(next.getDate() + 1);
  $("#meta").textContent = `最終作業 ${new Date(d.generated_at).toLocaleString("ja-JP")}｜次回 ${next.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}ごろ｜${d.account}`;
  $("#tabs").innerHTML = SECTIONS.map(([id, t]) => `<a href="#${id}">${t}</a>`).join("");
  const dayTxt = d.day ? `DAY ${d.day}<small style="font-size:.5em;display:block">/ ${g.days}</small>` : "STANDBY";
  const miss = Object.entries({ threads: "Threadsの数字", line: "LINEの人数", gemini: "AIの下書き", site_pass: "司令室の合言葉" }).filter(([key]) => !d.setup?.[key]).map(([, v]) => v);
  const done = store.get("boso_done_" + d.date, {});
  const tasks = store.get("boso_tasks_" + d.date, {});

  $("#main").innerHTML = `
  ${miss.length ? `<div class="warnbox">まだつながっていないもの：${miss.map(esc).join("・")}。つながると自動で数字が入ります（手順は「08_AI社員/はじめに.md」）。</div>` : ""}
  ${d.setup?.keyword_search === "own_only" ? `<div class="warnbox">Threadsの公式キーワード検索は、Metaの審査が通るまで「自分の投稿」しか検索できません。審査が通ると、トレンド投稿の収集が自動で始まります。</div>` : ""}

  <section id="now" class="panel">
    <h2>STATUS｜司令</h2>
    <div class="hero">
      <div class="gauge">${ring(k.followers, g.followers, "フォロワー")}<div class="num">${fmt(k.followers)}</div><div class="goal">目標 ${fmt(g.followers)}人</div>${delta(k.followers_delta)}</div>
      <div class="core"><div class="reactor" aria-hidden="true"><i></i><i></i><i></i><b>${dayTxt}</b></div>
        <p class="say" id="say"></p></div>
      <div class="gauge">${ring(k.line, g.line, "LINE登録")}<div class="num">${fmt(k.line)}</div><div class="goal">目標 ${fmt(g.line)}人</div>${delta(k.line_delta)}</div>
    </div>
    <div class="kpis" style="margin-top:16px">
      <div class="kpi"><span class="lbl">VIEWS / 7D</span><span class="num">${fmt(k.views7)}</span></div>
      <div class="kpi"><span class="lbl">反応率</span><span class="num">${k.eng7 == null ? "—" : k.eng7 + "%"}</span></div>
      <div class="kpi"><span class="lbl">返信 / 7D</span><span class="num">${fmt(k.replies7)}</span></div>
      <div class="kpi"><span class="lbl">リンククリック / 7D</span><span class="num">${fmt(k.clicks7)}</span></div>
      <div class="kpi"><span class="lbl">今日出す本数</span><span class="num">${fmt(d.recommend?.posts)}</span></div>
      <div class="kpi"><span class="lbl">今日の返信目標</span><span class="num">${fmt(d.recommend?.replies)}</span></div>
    </div>
    ${d.pdca?.forecast ? `<p class="small" style="margin-top:12px">見込み：${esc(d.pdca.forecast)}</p>` : ""}
  </section>

  <div class="cols">
    <section class="panel tasks"><h2>TODAY｜本人がやること</h2>
      ${[...(d.pdca?.human_tasks || []), `おすすめの${d.recommend?.posts}本を、時間をずらして自分の指で投稿`, `人の投稿に自分の言葉で返信 ${d.recommend?.replies}件`].map((t, i) => `<label><input type="checkbox" data-task="${i}" ${tasks[i] ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}
    </section>
    <section class="panel"><h2>ACT｜今日から直すこと</h2><ul class="clean">${(d.pdca?.act || []).map(a => `<li>${esc(a)}</li>`).join("") || "<li>データがたまると、ここに改善点が出ます。</li>"}</ul>
      ${d.pdca?.plan?.theme ? `<p style="margin-top:10px"><b>今日のテーマ：</b>${esc(d.pdca.plan.theme)}</p>` : ""}
      ${d.pdca?.plan?.focus ? `<p class="small">${esc(d.pdca.plan.focus)}</p>` : ""}</section>
  </div>

  <section id="drafts" class="panel"><h2>DO｜今日の下書き ${d.posts.length}本</h2>
    <p class="small">◎＝今日のおすすめ。AIは下書きまで。読んで直して、自分の指でアプリから投稿します。赤い行はコピーに入りません。</p>
    <div class="filters" role="group" aria-label="絞り込み">${[["all", "全部"], ["pick", "◎おすすめ"], ["list", "リスト獲得"], ["grow", "伸ばす"], ["todo", "未投稿"]].map(([v, t], i) => `<button type="button" data-f="${v}" class="${i ? "ghost" : "on"}">${t}</button>`).join("")}</div>
    <div class="drafts" id="cards"></div>
    ${d.dropped?.length ? `<details style="margin-top:12px"><summary class="small">ルールに引っかかって外した下書き ${d.dropped.length}本</summary><ul class="clean small">${d.dropped.map(x => `<li>${esc(x.head)}… → ${esc(x.why)}</li>`).join("")}</ul></details>` : ""}
  </section>

  <section id="pdca" class="panel"><h2>CHECK｜昨日までの振り返り</h2>
    <div class="cols"><div><h3 class="small">良かった</h3><ul class="clean good">${(d.pdca?.check?.good || []).map(x => `<li>${esc(x)}</li>`).join("") || "<li>—</li>"}</ul></div>
    <div><h3 class="small">悪かった</h3><ul class="clean bad">${(d.pdca?.check?.bad || []).map(x => `<li>${esc(x)}</li>`).join("") || "<li>—</li>"}</ul></div>
    <div><h3 class="small">PLAN｜今日の型の配分</h3>${bars(Object.entries(d.pdca?.plan?.type_mix || {}).filter(([, v]) => v > 0).map(([k, v]) => ({ k, v })), "v", "本")}</div></div>
  </section>

  <section id="nums" class="panel"><h2>NUMBERS｜推移と成績</h2>
    <div class="chart">${line(d.history || [], ["followers", "line"])}</div>
    <div class="cols" style="margin-top:12px">
      <div><h3 class="small">型ごとの平均表示</h3>${bars(d.by_type || [], "views") || '<p class="small">投稿がたまると出ます。</p>'}</div>
      <div><h3 class="small">時間帯ごとの平均表示</h3>${bars((d.by_hour || []).map(r => ({ ...r, k: r.k + "時" })), "views") || '<p class="small">—</p>'}</div>
    </div>
    <h3 class="small" style="margin-top:14px">伸びた投稿 上位</h3>
    <div class="scroll"><table><thead><tr><th>投稿</th><th>型</th><th>表示</th><th>いいね</th><th>返信</th></tr></thead><tbody>
    ${(d.top_posts || []).map(p => `<tr><td>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.text.slice(0, 60))}…</a>` : esc(p.text.slice(0, 60))}</td><td>${esc(p.type)}</td><td>${fmt(p.views)}</td><td>${fmt(p.likes)}</td><td>${fmt(p.replies)}</td></tr>`).join("") || `<tr><td colspan="5">まだありません</td></tr>`}
    </tbody></table></div>
  </section>

  <section id="research" class="panel"><h2>RESEARCH｜伸びている投稿の骨格</h2>
    <ul class="clean">${(d.pdca?.trend_patterns || []).map(t => `<li><b>${esc(t.pattern)}</b><br><span class="small">${esc(t.use)}</span></li>`).join("") || "<li>トレンドの骨格はまだありません。</li>"}</ul>
    ${(d.trend || []).length ? `<h3 class="small" style="margin-top:12px">公式検索で集めた投稿（構造の参考のみ・文章は真似しない）</h3><div class="scroll"><table><thead><tr><th>キーワード</th><th>投稿</th></tr></thead><tbody>${d.trend.map(t => `<tr><td>${esc(t.kw)}</td><td>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.text.slice(0, 90))}…</a>` : esc(t.text.slice(0, 90))}</td></tr>`).join("")}</tbody></table></div>` : ""}
  </section>

  <section id="funnel" class="panel funnel"><h2>FUNNEL｜Threads → LINE → 動画 → 設計会 → 売上</h2>
    ${funnel(d)}
    <p class="small">LINE登録の後ろ（動画・設計会・成約・売上）は、非公開リポジトリの data/manual.json に日付ごとに入れると集計されます。</p>
  </section>

  <section id="log" class="panel"><h2>LOG｜今朝の作業記録</h2><div class="logs">${esc((d.logs || []).join("\n"))}</div></section>`;

  drawCards("all");
  document.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("[data-f]").forEach(x => { x.className = "ghost"; }); b.className = "on"; drawCards(b.dataset.f);
  }));
  document.querySelectorAll("[data-task]").forEach(c => c.addEventListener("change", () => { tasks[c.dataset.task] = c.checked; store.set("boso_tasks_" + d.date, tasks); }));
  type(d.pdca?.message || "おはようございます。今日の準備ができています。");

  function drawCards(f) {
    const picks = new Set(d.recommend?.picks || []);
    const list = d.posts.filter(p => f === "all" || (f === "pick" && picks.has(p.no)) || (f === "list" && p.kind === "list") || (f === "grow" && p.kind === "grow") || (f === "todo" && !done[p.no]));
    $("#cards").innerHTML = list.map(p => `<article class="card ${picks.has(p.no) ? "pick" : ""} ${done[p.no] ? "done" : ""}">
      <div class="hd"><b class="mono">No.${p.no}</b>${picks.has(p.no) ? '<span class="tag pk">◎おすすめ</span>' : ""}<span class="tag">${esc(p.type)}</span><span class="tag ${p.kind === "list" ? "ls" : ""}">${p.kind === "list" ? "リスト獲得" : "伸ばす"}</span><span class="tag">${esc(p.time || "")}</span>${p.keyword ? `<span class="tag">合言葉 ${esc(p.keyword)}</span>` : ""}</div>
      ${p.segments.map((s, i) => `<div class="seg">${segHtml(s)}</div><div class="row"><button type="button" data-copy="${p.no}-${i}">${i + 1}連目をコピー</button></div>`).join("")}
      ${(p.flags || []).map(x => `<div class="flag">⚠ ${esc(x)}</div>`).join("")}
      ${p.why ? `<div class="why">狙い：${esc(p.why)}</div>` : ""}
      <div class="row"><button type="button" class="ghost" data-done="${p.no}">${done[p.no] ? "投稿済み ✓" : "投稿したら押す"}</button></div>
    </article>`).join("") || '<p class="small">該当する下書きはありません。</p>';
    document.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", async () => {
      const [no, i] = b.dataset.copy.split("-").map(Number);
      try { await navigator.clipboard.writeText(clean(d.posts.find(p => p.no === no).segments[i])); b.textContent = "コピーしました"; }
      catch { b.textContent = "コピーできません（長押しで選択）"; }
    }));
    document.querySelectorAll("[data-done]").forEach(b => b.addEventListener("click", () => {
      const no = +b.dataset.done; done[no] = !done[no]; store.set("boso_done_" + d.date, done); drawCards(f);
    }));
  }
}

function funnel(d) {
  const m = d.manual || {}, days = Object.keys(m).sort();
  const sum = key => days.reduce((s, x) => s + (+m[x][key] || 0), 0);
  const rows = [{ k: "LINE登録", v: d.kpi?.line ?? sum("line") }, { k: "動画を見た", v: sum("vsl") }, { k: "設計会の予約", v: sum("booked") }, { k: "成約", v: sum("closed") }];
  const sales = sum("sales");
  return bars(rows, "v", "人") + `<p style="margin-top:10px">売上合計：<b class="mono">${sales ? "¥" + fmt(sales) : "—"}</b></p>`;
}

function type(text) {
  const el = $("#say"); let i = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { el.textContent = text; return; }
  const t = setInterval(() => { el.innerHTML = esc(text.slice(0, ++i)) + '<span class="cursor"></span>'; if (i >= text.length) clearInterval(t); }, 35);
}

load();
}
