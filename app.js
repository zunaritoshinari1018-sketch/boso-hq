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
  } catch { $("#gateMsg").textContent = "まだAI社員のデータが届いていません。少し時間をおいて開き直してください。"; return; }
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
    if (!silent) $("#gateMsg").textContent = "パスワードが違います。";
    store.del("boso_pass");
  }
}
$("#gateForm").addEventListener("submit", e => { e.preventDefault(); unlock($("#pass").value); });
$("#lock").addEventListener("click", () => { store.del("boso_pass"); location.hash = ""; location.reload(); });

// ---------- 文章の整え ----------
// LINE公式アカウントは無いので、昔の「プロフのLINEで合言葉」の案内はいつもはずす。
// オープンチャットへの案内は、スイッチがオフのときだけはずす
const OLD = /プロフ.{0,4}LINE|LINEで「|LINEで『|LINEを追加/;
const OC = /オープンチャット/;
const AFTER = /^(そのまま届きます。|キットが届きます。|『.+』が届きます。)$/;
function tidy(s) {
  // 【要確認】の行と、DM・コメントへの誘導（アカウント停止の原因になりやすい）は、いつもはずす
  let lines = String(s).split("\n").filter(l => !l.includes("【要確認】") && !/DMで|DMください|コメントで「|返信で「|次回|次の投稿で|お楽しみに|後ほど|のちほど/.test(l));
  const on = store.get("boso_oc_on", true), cut = l => OLD.test(l) || (!on && OC.test(l));
  if (lines.some(cut)) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      if (cut(lines[i])) { if (AFTER.test((lines[i + 1] || "").trim())) i++; continue; }
      out.push(lines[i]);
    }
    // 案内をはずすと「▼参加はこちら」のような指さしの行が残るので、その行もはずす
    while (out.length && (!out[out.length - 1].trim() || /^(▼|↓|👇)|(はこちら|こちら|↓+|👇)$/.test(out[out.length - 1].trim()))) out.pop();
    lines = out;
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
const parts = p => p.segments.map(tidy).filter(Boolean);
const len = s => [...s].length;

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 2200); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
}
// Threadsの投稿画面を、本文が入った状態で新しいタブに開く（予約・投稿のボタンは自分で押す）
const intent = text => "https://www.threads.com/intent/post?text=" + encodeURIComponent(text);

// ---------- 画面 ----------
const VIEWS = [["today", "◉", "今日の予約"], ["otehon", "✎", "お手本を渡す"], ["nums", "▲", "数字"], ["more", "⚙", "設定"]];
let view = "today", sel = null, done = {}, tasks = {};
const kindName = p => p.kind === "list" ? "オープンチャット向け" : "フォロワー増加向け";
const nextTodo = after => { const ps = D.posts, i = ps.findIndex(p => p.no === after); return [...ps.slice(i + 1), ...ps.slice(0, i + 1)].find(p => !done[p.no])?.no ?? null; };
const hm = d => d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function start() {
  done = store.get("boso_done_" + D.date, {});
  tasks = store.get("boso_tasks_" + D.date, {});
  $("#day").textContent = D.day ? `運用${D.day}日目` : "運用開始前";
  const next = new Date(); next.setHours(9, 17, 0, 0); if (next < new Date()) next.setDate(next.getDate() + 1);
  $("#runinfo").innerHTML = `最後の更新：${hm(new Date(D.generated_at))}<br>次の更新：${hm(next)}ごろ`;
  addEventListener("hashchange", () => go(location.hash.slice(1) || "today", true));
  addEventListener("keydown", keys);
  go(location.hash.slice(1) || "today", true);
}
function nav() {
  const left = D.posts.filter(p => !done[p.no]).length;
  $("#nav").innerHTML = VIEWS.map(([id, ic, t]) => `<button type="button" data-v="${id}" class="${view === id ? "cur" : ""}" aria-current="${view === id ? "page" : "false"}"><span class="ic" aria-hidden="true">${ic}</span>${t}${id === "today" && left ? `<span class="badge" title="まだ予約していない本数">${left}</span>` : ""}</button>`).join("");
  $$("#nav button").forEach(b => b.addEventListener("click", () => go(b.dataset.v)));
}
function go(v, fromHash) {
  if (!VIEWS.some(x => x[0] === v)) v = "today";
  view = v;
  if (!fromHash) history.replaceState(null, "", "#" + v);
  draw(); scrollTo(0, 0);
}
function draw() { nav(); $("#main").innerHTML = ({ today, otehon, nums, more })[view](); wire(); }

const meter = (label, v, goal) => `<div class="meter"><div class="row1"><span>${label}</span><span><b>${fmt(v ?? 0)}</b> / ${fmt(goal)}人</span></div><div class="bar"><i style="width:${Math.min(100, (v || 0) / goal * 100)}%"></i></div></div>`;

// 予約1本ぶん：上に時刻と「使う順のボタン」、下に本文
function postCard(p) {
  const ps = parts(p), tree = ps.length > 1, on = !!done[p.no];
  return `<article class="post ${on ? "done" : ""}">
    <div class="when"><b class="bigtime">${esc(p.time || "")}</b><span>に予約</span><span class="k ${p.kind === "list" ? "ls" : ""}">${kindName(p)}</span>${p.img ? `<span class="k ls">画像つき</span>` : ""}<span class="st ${on ? "ok" : ""}">${on ? "✓ 予約済み" : `${p.no} / ${D.posts.length}本目`}</span></div>
    <div class="steps">
      <button type="button" class="main" data-open="${p.no}"><span class="no">1</span>Threadsで開く</button>
      <button type="button" class="donebtn ${on ? "on" : ""}" data-done="${p.no}"><span class="no">2</span>${on ? "予約済み（取り消す）" : "予約した → 次へ"}</button>
    </div>
    <ol class="howto">
      <li>「Threadsで開く」で${tree ? "ツリーの1つ目" : "本文"}が入った投稿画面が開きます（コピーもされるので、入っていなければ貼り付け）</li>
      ${tree ? `<li>「スレッドに追加」を押して、下の2つ目${ps.length > 2 ? `〜${ps.length}つ目` : ""}を順番に貼る（それぞれの「コピー」ボタンを使う）</li>` : ""}
      <li>右上の「…」→「日時を指定」で <b>${esc(p.time || "")}</b> を選び、「予約」を押す</li>
      ${p.img ? `<li><b>着金画像を付ける：</b>投稿画面の画像ボタンから、Macの「06_画像/着金」フォルダの1〜4の画像を4枚まとめて選ぶ（予備フォルダの画像は使わない）</li>` : ""}
      ${p.tag ? `<li>投稿画面の「トピックを追加」に「${esc(p.tag)}」を入れると、検索で見つかりやすくなります<button type="button" class="mini" data-tag="${p.no}">トピックをコピー</button></li>` : ""}
    </ol>
    ${(p.flags || []).map(x => `<p class="note">⚠ ${esc(x)}</p>`).join("")}
    ${ps.map((t, i) => `<div class="part">
      <span class="lab">${tree ? `ツリーの${i + 1}つ目` : "本文"}・${len(t)}字${len(t) > 500 ? "（500字をこえています）" : ""}<button type="button" class="mini" data-copy="${p.no}:${i}">${tree ? `${i + 1}つ目をコピー` : "本文をコピー"}</button></span>
      <p class="text">${esc(t)}</p>
    </div>`).join("")}
    <p class="small" style="margin:0">${p.type && /お手本/.test(p.type) ? `まねた形：${esc(p.type.replace(/^(渡した)?お手本 ?/, ""))}　` : ""}${p.why && !/DM/.test(p.why) ? `ねらい：${esc(p.why)}` : ""}</p>
  </article>`;
}

function review(p) {
  if (D.day === 1) return "";   // 1日目は、ふりかえる前日がない
  const good = p.check?.good || [], bad = p.check?.bad || [], act = p.act || [];
  if (!good.length && !bad.length && !act.length) return "";
  return `<section class="box"><h2>昨日のふりかえり</h2>
    ${good.length ? `<p class="small" style="margin:0">よかった</p><ul class="clean">${good.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${bad.length ? `<p class="small" style="margin:8px 0 0">いまひとつ</p><ul class="clean">${bad.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${act.length ? `<p class="small" style="margin:8px 0 0">今日からこう変えます</p><ul class="clean">${act.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
  </section>`;
}

function today() {
  const d = D, k = d.kpi || {}, g = d.goals, ps = d.posts;
  const left = ps.filter(p => !done[p.no]).length;
  if (!ps.some(p => p.no === sel)) sel = ps.find(p => !done[p.no])?.no ?? ps[0]?.no ?? null;
  const p = ps.find(x => x.no === sel);
  const list = [...(d.pdca?.human_tasks || []), `ほかの人の投稿に、自分の言葉で返信する（${d.recommend?.replies ?? 0}件）`, "自分の投稿についた返信に、すべて返す"];
  const missing = ["threads", "line"].filter(x => !d.setup?.[x]).length;
  return `
  <div class="pagehead"><h1>今日の予約 ${ps.length}本</h1><span class="small">${ps.length ? `${esc(ps[0].time)}〜${esc(ps.at(-1).time)}　${left ? `あと${left}本` : "今日の分はすべて予約しました"}` : ""}</span></div>
  ${ps.length ? `<div class="prog" role="progressbar" aria-label="予約した本数" aria-valuemin="0" aria-valuemax="${ps.length}" aria-valuenow="${ps.length - left}"><i style="width:${(ps.length - left) / ps.length * 100}%"></i></div>` : ""}
  <div class="sched">
    <div class="listcol">
      <div class="list" role="listbox" aria-label="今日の予約">
        ${ps.map(r => `<button type="button" role="option" aria-selected="${r.no === sel}" class="item slot ${r.no === sel ? "sel" : ""} ${done[r.no] ? "done" : ""}" data-sel="${r.no}"><span class="tm">${esc(r.time)}</span><span class="head">${esc(parts(r)[0] || "")}</span><span class="ck" aria-label="${done[r.no] ? "予約済み" : "まだ"}">${done[r.no] ? "✓" : ""}</span></button>`).join("") || `<p class="small">今日の下書きはまだありません。</p>`}
      </div>
    </div>
    ${p ? postCard(p) : `<div class="box small">今日の下書きはまだありません。毎朝9時すぎに届きます。</div>`}
    <div class="rail stack">
      <section class="box"><h2>AI社員から</h2><p class="say">${esc(d.pdca?.message || "おはようございます。今日の予約分を用意しました。")}</p></section>
      <section class="box tasks"><h2>今日やること<span class="n">${list.filter((_, i) => tasks[i]).length}/${list.length}</span></h2>
        ${list.map((t, i) => `<label><input type="checkbox" data-task="${i}" ${tasks[i] ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}
      </section>
      ${review(d.pdca || {})}
      <section class="box"><h2>目標まで</h2>
        <div class="meters">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div>
        ${missing ? `<p class="note" style="margin-top:12px">ThreadsとLINEの数字は、つなぐと毎朝ここに入ります（いまはまだつないでいません）。</p>` : ""}
      </section>
    </div>
  </div>`;
}

// 伸びている投稿を見つけたら、ここからAI社員に渡す（非公開のGitHubリポジトリに1本ずつファイルを足す）
function otehon() {
  const d = D, oh = d.otehon || [];
  return `
  <div class="pagehead"><h1>お手本を渡す</h1><span class="small">Threadsで伸びている投稿を見つけたら、ここに貼ってAI社員に渡してください。次の朝から、その形をまねた下書きが入ります。</span></div>
  <div class="grid2">
    <section class="box"><h2>伸びている投稿を貼る</h2>
      <form id="ohForm" class="form">
        <label for="ohText" class="lbl">投稿の本文（そのまま貼り付け）</label>
        <textarea id="ohText" rows="12" required placeholder="ここに投稿の本文を貼ります"></textarea>
        <div class="row2">
          <span><label for="ohLikes" class="lbl">いいねの数（わかれば）</label><input id="ohLikes" inputmode="numeric" placeholder="例：1200"></span>
          <span><label for="ohWho" class="lbl">だれの投稿か（わかれば）</label><input id="ohWho" placeholder="例：@xxxx"></span>
        </div>
        <button type="submit" class="main">${d.inbox ? "AI社員に渡す（GitHubが開きます）" : "AI社員に渡す"}</button>
        <ol class="howto">
          <li>押すと、GitHub（AI社員の置き場所・非公開）が新しいタブで開きます。ログインしているブラウザで使ってください</li>
          <li>開いた画面の緑の「Commit changes...」を押し、出てきた画面でもう一度「Commit changes」を押せば完了です</li>
          <li>文章はそのまま使いません。行の数・1行の長さ・記号・書き出しと終わり方の形だけをまねて、中身はぼその実話に入れ替えます</li>
        </ol>
      </form>
    </section>
    <section class="box"><h2>いま使っているお手本 ${oh.length}本<span class="n">いいねが多い順</span></h2>
      ${oh.length ? `<ul class="clean ohlist">${[...oh].sort((a, b) => (b.mine - a.mine) || (b.likes - a.likes)).map(o => `<li><span class="k ${o.mine ? "ls" : ""}">${o.mine ? "あなたが渡した" : "リサーチ"}</span> ${esc(o.who || "")}${o.likes ? `・いいね${fmt(o.likes)}` : ""}<br><span class="small">${esc(o.head)}…</span></li>`).join("")}</ul>` : `<p class="small">まだありません。</p>`}
      <p class="small" style="margin:10px 0 0">あなたが渡したお手本は、25本のうち3本に2本の割合で優先して使います。同じ形は1日2回までにしています（同じ形ばかりだとコピペに見えるため）。</p>
      ${(d.hot || []).length ? `<details class="more" style="margin-top:10px"><summary>今週のAIの話題（投稿に入れている言葉）</summary>${d.hot.map(h => `<p class="small" style="margin:6px 0 0"><b>${esc(h.word)}</b>：${esc(h.fact)}<br><span style="opacity:.7">${esc((h.src || []).join("・"))} が報じたもの</span></p>`).join("")}</details>` : ""}
      ${(d.seo || []).length ? `<details class="more" style="margin-top:10px"><summary>今日、投稿に入れている検索の言葉</summary><p class="small" style="margin:6px 0 0">${d.seo.map(esc).join("／")}</p></details>` : ""}
    </section>
  </div>`;
}

const hbars = (rows, val, unit = "") => {
  const max = Math.max(1, ...rows.map(r => r[val] || 0));
  return rows.map(r => `<div class="hbar"><span>${esc(r.k)}</span><span><i style="width:${(r[val] || 0) / max * 100}%"></i></span><span>${fmt(r[val])}${unit}</span></div>`).join("");
};
function lineChart(hist, keys) {
  const pts = hist.filter(h => keys.some(k => h[k] != null));
  if (pts.length < 2) return `<p class="small">2日分以上の数字がたまると、グラフになります。</p>`;
  const W = 800, H = 220, P = 30, max = Math.max(1, ...pts.flatMap(h => keys.map(k => h[k] || 0)));
  const x = i => P + i * (W - 2 * P) / (pts.length - 1), y = v => H - P - (v || 0) / max * (H - 2 * P);
  const colors = ["#39e1ff", "#5dffb1"];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="フォロワーとLINE登録の推移">` +
    keys.map((k, j) => `<polyline fill="none" stroke="${colors[j]}" stroke-width="2.5" points="${pts.map((h, i) => `${x(i)},${y(h[k])}`).join(" ")}"/>`).join("") +
    `<text x="${P}" y="${H - 8}" fill="#8fa9ba" font-size="12">${esc(pts[0].date)}</text><text x="${W - P}" y="${H - 8}" fill="#8fa9ba" font-size="12" text-anchor="end">${esc(pts.at(-1).date)}</text></svg>`;
}
function nums() {
  const d = D, k = d.kpi || {}, g = d.goals, m = d.manual || {}, days = Object.keys(m).sort();
  const sum = key => days.reduce((s, x) => s + (+m[x][key] || 0), 0);
  return `
  <div class="pagehead"><h1>数字</h1><span class="small">${d.setup?.threads ? "Threadsの数字を毎朝読み取っています。" : "Threadsをつなぐと、表示数・反応・よく見られた投稿がここに出ます。"}</span></div>
  <div class="stack">
    <div class="grid2">
      <section class="box"><h2>目標まで（${g.days}日でフォロワー${fmt(g.followers)}人・LINE登録${fmt(g.line)}人）</h2><div class="meters">${meter("フォロワー", k.followers, g.followers)}${meter("LINE登録", k.line, g.line)}</div></section>
      <section class="box"><h2>この7日間</h2><div class="kpis">
        <div class="kpi"><span>表示された回数</span><b>${fmt(k.views7)}</b></div><div class="kpi"><span>反応した人の割合</span><b>${k.eng7 == null ? "—" : k.eng7 + "%"}</b></div>
        <div class="kpi"><span>返信の数</span><b>${fmt(k.replies7)}</b></div><div class="kpi"><span>リンクが押された回数</span><b>${fmt(k.clicks7)}</b></div></div></section>
    </div>
    <section class="box"><h2>フォロワーとLINE登録の推移</h2><div class="chart">${lineChart(d.history || [], ["followers", "line"])}</div></section>
    <div class="grid3">
      <section class="box"><h2>投稿の型ごとの平均表示数</h2>${hbars(d.by_type || [], "views") || `<p class="small">投稿がたまると出ます。</p>`}</section>
      <section class="box"><h2>時間帯ごとの平均表示数</h2>${hbars((d.by_hour || []).map(r => ({ ...r, k: r.k + "時" })), "views") || `<p class="small">投稿がたまると出ます。</p>`}</section>
      <section class="box"><h2>売上までの流れ</h2>${hbars([{ k: "LINE登録", v: k.line ?? sum("line") }, { k: "動画を見た", v: sum("vsl") }, { k: "設計会の予約", v: sum("booked") }, { k: "成約", v: sum("closed") }], "v", "人")}
        <p style="margin:8px 0 0">売上の合計：<b>${sum("sales") ? fmt(sum("sales")) + "円" : "—"}</b></p></section>
    </div>
    ${(d.top_posts || []).length ? `<section class="box"><h2>よく見られた投稿</h2><ul class="clean">${d.top_posts.map(p => `<li>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.text.slice(0, 70))}…</a>` : esc(p.text.slice(0, 70))}<br><span class="small">表示 ${fmt(p.views)}・いいね ${fmt(p.likes)}・返信 ${fmt(p.replies)}</span></li>`).join("")}</ul></section>` : ""}
  </div>`;
}

function more() {
  const d = D, s = d.setup || {}, p = d.pdca || {};
  const st = (ok, t, ng) => `<div><span>${t}</span><span class="${ok ? "ok" : "ng"}">${ok ? "つながっています" : ng}</span></div>`;
  return `
  <div class="pagehead"><h1>設定</h1></div>
  <div class="grid2">
    <div class="stack">
      <section class="box"><h2>オープンチャットへの案内</h2>
        <div class="setting"><span>投稿にオープンチャットへの案内を入れる<br><span class="small">ふだんはオンのままにします。オフにすると、案内の行をはずして表示・コピーします。</span></span>
        <label class="switch"><input type="checkbox" id="lineOn" aria-label="投稿にオープンチャットへの案内を入れる" ${store.get("boso_oc_on", true) ? "checked" : ""}><span></span></label></div></section>
      <section class="box"><h2>つながっているもの</h2><div class="status">
        ${st(s.ai, "AI（下書き作り）", "今日は使えませんでした")}${st(s.threads, "Threadsの数字", "まだ（はじめに.md の②）")}${st(s.line, "LINEの登録人数", "まだ（はじめに.md の③）")}</div></section>
      <section class="box"><h2>キーボードでも操作できます</h2><ul class="clean small">
        <li>今日の予約で ↑ ↓：投稿を選ぶ</li><li>O：コピーしてThreadsで開く／C：本文をコピー／T：トピックをコピー／D：予約した → 次へ</li></ul></section>
    </div>
    <div class="stack">
      <section class="box"><h2>今日の作戦</h2>
        ${p.plan?.theme ? `<p style="margin:0 0 8px"><b>今日のテーマ：</b>${esc(p.plan.theme)}</p>` : ""}
        ${p.plan?.focus ? `<p class="small" style="margin:0 0 8px">${esc(p.plan.focus)}</p>` : ""}
        ${p.forecast ? `<p class="small" style="margin:0">目標までの見込み：${esc(p.forecast)}</p>` : ""}
        ${(p.trend_patterns || []).length ? `<details class="more" style="margin-top:8px"><summary>よく見られている投稿の組み立て方</summary><ul class="clean">${p.trend_patterns.map(t => `<li>${esc(t.pattern)}<br><span class="small">${esc(t.use)}</span></li>`).join("")}</ul></details>` : ""}
        ${!p.plan?.theme && !p.forecast ? `<p class="small" style="margin:0">数字がたまると、ここにAI社員の作戦が出ます。</p>` : ""}
      </section>
      ${(d.dropped || []).length ? `<section class="box"><details class="more"><summary>ルールに合わず外した下書き ${d.dropped.length}本</summary><ul class="clean small">${d.dropped.map(x => `<li>${esc(x.head)}… → ${esc(x.why)}</li>`).join("")}</ul></details></section>` : ""}
      <section class="box"><details class="more"><summary>AI社員の作業メモ（うまく動かないときに確認）</summary><div class="logs">${esc((d.logs || []).join("\n"))}</div></details></section>
    </div>
  </div>`;
}

// ---------- 操作 ----------
const bodyOf = (no, i = 0) => parts(D.posts.find(p => p.no === no))[i] || "";
async function doCopy(key, btn) {
  const [no, i] = String(key).split(":").map(Number), tree = parts(D.posts.find(p => p.no === no)).length > 1;
  await copy(bodyOf(no, i || 0)); toast(tree ? `ツリーの${(i || 0) + 1}つ目をコピーしました` : "本文をコピーしました");
  if (btn) { const t = btn.innerHTML; btn.textContent = "✓ コピーしました"; setTimeout(() => { btn.innerHTML = t; }, 1500); }
}
async function doTag(no) { const p = D.posts.find(x => x.no === no); if (!p?.tag) return; await copy(p.tag); toast(`トピック「${p.tag}」をコピーしました`); }
function doOpen(no) {
  const text = bodyOf(no), p = D.posts.find(x => x.no === no);
  copy(text);
  window.open(intent(text), "_blank", "noopener");
  toast(`開きました。「…」→「日時を指定」で ${p.time} を選んでください`);
}
function doDone(no) {
  done[no] = !done[no]; store.set("boso_done_" + D.date, done);
  if (done[no]) { const nx = nextTodo(no); if (nx != null) sel = nx; }
  draw();
  if (done[no]) { const nx = D.posts.find(p => p.no === sel); toast(nx && !done[nx.no] ? `予約しました。次は ${nx.time} の投稿です` : "今日の分はすべて予約しました。おつかれさまです"); $(`[data-sel="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }
}
function sendOtehon(e) {
  e.preventDefault();
  const text = $("#ohText").value.trim(), likes = $("#ohLikes").value.replace(/[^\d]/g, ""), who = $("#ohWho").value.trim();
  if ([...text].length < 15) { toast("本文を貼り付けてください"); return; }
  if (!D.inbox) { toast("まだ準備中です。明日の朝の更新後に使えます"); return; }
  const now = new Date(), stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  const body = `いいね: ${likes || "不明"}\nアカウント: ${who || "不明"}\n渡した日: ${stamp.slice(0, 8)}\n---\n${text}\n`;
  const url = `${D.inbox}?filename=${encodeURIComponent(`knowledge/otehon/${stamp}.md`)}&value=${encodeURIComponent(body)}`;
  if (url.length > 8000) { toast("長すぎます。500字以内の投稿を1本ずつ渡してください"); return; }
  window.open(url, "_blank", "noopener");
  $("#ohText").value = ""; $("#ohLikes").value = ""; $("#ohWho").value = "";
  toast("GitHubを開きました。「Commit changes」を2回押せば渡せます");
}
function wire() {
  $$("[data-copy]").forEach(b => b.addEventListener("click", () => doCopy(b.dataset.copy, b)));
  $$("[data-tag]").forEach(b => b.addEventListener("click", () => doTag(+b.dataset.tag)));
  $$("[data-open]").forEach(b => b.addEventListener("click", () => doOpen(+b.dataset.open)));
  $$("[data-done]").forEach(b => b.addEventListener("click", () => doDone(+b.dataset.done)));
  $$("[data-task]").forEach(c => c.addEventListener("change", () => { tasks[c.dataset.task] = c.checked; store.set("boso_tasks_" + D.date, tasks); draw(); }));
  $$("[data-sel]").forEach(b => b.addEventListener("click", () => { sel = +b.dataset.sel; draw(); $(`[data-sel="${sel}"]`)?.focus(); }));
  $("#ohForm")?.addEventListener("submit", sendOtehon);
  $("#lineOn")?.addEventListener("change", e => { store.set("boso_oc_on", e.target.checked); toast(e.target.checked ? "オープンチャットへの案内を入れます" : "オープンチャットへの案内をはずします"); });
}
function keys(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || view !== "today" || sel == null) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const ps = D.posts, i = ps.findIndex(r => r.no === sel), nx = ps[Math.max(0, Math.min(ps.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!nx) return;
    e.preventDefault(); sel = nx.no; draw(); const el = $(`[data-sel="${sel}"]`); el?.focus(); el?.scrollIntoView({ block: "nearest" });
    return;
  }
  const k = e.key.toLowerCase();
  if (k === "c") { e.preventDefault(); doCopy(sel); }
  else if (k === "t") { e.preventDefault(); doTag(sel); }
  else if (k === "o") { e.preventDefault(); doOpen(sel); }
  else if (k === "d") { e.preventDefault(); doDone(sel); }
}

load();
}
