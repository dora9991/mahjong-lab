// 画面
import { tileName, typeOf, isRedId, countsOf } from "./tiles.js";
import { ukeire } from "./shanten.js";
import { parseMjlog, parseLogRefs } from "./parse.js";
import { makeContext, evaluateDiscards, evaluateCall, estimateHan } from "./evaluate.js";
import { analyzeGame, decisionPoints, gameDate } from "./analyze.js";
import { pickScenes, reportComment } from "./report.js";
import { basic, detail, gameSummary, mergeStats, mergeEmpirical, insights, callQuality, byDayOrder, CONDITIONS } from "./stats.js";
import { DEFAULT_RATES, CLASS_LABEL, sujiTrap } from "./danger.js";
import { goalList } from "./goals.js";
import { roundName, overtakeConditions, policy, isAllLast } from "./situation.js";
import { SAMPLE_GAMES } from "./sample-data.js";
import { setupPlay, roomy, syncInGame, gameInProgress, menuSound } from "./play.js";
import { TILE_SPRITE, faceId, tableSvg, replayFrames, resultHtml, drawsAhead } from "./table.js";
import { LEVEL_NAMES, levelRows, danRows, levelComment } from "./levels.js";
import { STYLES, DEFAULT_WEIGHTS, styleShares, styleLabel, leanLabel, blendStyle, styleScore } from "./styles.js";
import { overallComment, agreementComment, compareComment, callComment, dayComment, conditionComment, sectionComment, placeComment, yakuComment, haipaiComment, flagsComment, pickComment } from "./comments.js";
import { TIPS, NOTE_TAGS } from "./tips.js";
import { problemsFrom, scoreDiscards, gradeOf, featuresOf, matchTips, noteTagsOf, actualWaits, practiceSummary } from "./practice.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (v) => (v === null || v === undefined ? "–" : (v * 100).toFixed(1) + "%");
const pts = (v) => (v === null || v === undefined ? "–" : Math.round(v).toLocaleString("ja-JP"));
const signed = (v) => (v === null || v === undefined ? "–" : (v >= 0 ? "+" : "") + pts(v));

const state = {
  logs: new Map(), // id -> {id, xml, seat, game, sample}
  pending: [], // {id, seat}
  me: "",
  rates: { ...DEFAULT_RATES },
  weights: { ...DEFAULT_WEIGHTS },
  styleOpen: false,
  replay: { log: null, kyoku: 0, step: 0, seat: null, open: true, speed: 600, wall: null, timer: null },
  results: [],
  report: null, tour: null,
  view: { log: null, kyoku: 0, point: 0, reveal: false, flagKind: "すべて", flagLimit: 100, level: "すべて" },
  drill: { mode: "気になった局面", list: null, current: null, answer: null },
};

// ---------- 保存（使えない環境では黙って省略） ----------
let db = null;
function openDb() {
  return new Promise((done) => {
    try {
      const req = indexedDB.open("mahjong-lab", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("logs", { keyPath: "id" });
      req.onsuccess = () => { db = req.result; done(); };
      req.onerror = () => done();
    } catch { done(); }
  });
}
const store = () => db.transaction("logs", "readwrite").objectStore("logs");
const saveLog = (l) => { if (db && !l.sample) store().put({ id: l.id, xml: l.xml, seat: l.seat }); };
const loadSaved = () => new Promise((done) => {
  if (!db) return done([]);
  const req = store().getAll();
  req.onsuccess = () => done(req.result);
  req.onerror = () => done([]);
});
const pref = {
  get: (k) => { try { return JSON.parse(localStorage.getItem("mahjong-lab." + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem("mahjong-lab." + k, JSON.stringify(v)); } catch { /* 保存できない環境 */ } },
};

// ---------- 読み込み ----------
async function textOf(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }
  return new TextDecoder().decode(buf);
}
function hashId(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 7) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return "file-" + (h >>> 0).toString(16) + "-" + s.length;
}
function addLog(xml, ref = {}, sample = false) {
  const id = ref.id || hashId(xml);
  const game = parseMjlog(xml, id);
  const log = { id, xml, seat: ref.seat ?? null, game, sample };
  state.logs.set(id, log);
  state.pending = state.pending.filter((p) => p.id !== id);
  saveLog(log);
}
async function addFiles(files) {
  const errors = [];
  let n = 0;
  for (const f of files) {
    try {
      addLog(await textOf(f), parseLogRefs(f.name)[0] || {});
      n++;
    } catch (e) { errors.push(`${f.name}: ${e.message}`); }
  }
  dropSample();
  message(`${n}件読み込みました。` + (errors.length ? ` 失敗：${errors.join(" / ")}` : ""));
  await refresh();
}
function dropSample() {
  if ([...state.logs.values()].some((l) => !l.sample)) {
    for (const [k, l] of state.logs) if (l.sample) state.logs.delete(k);
  }
}
const message = (t) => { $("msg").textContent = t; };

async function download() {
  const refs = parseLogRefs($("urls").value).filter((r) => !state.logs.has(r.id) || state.logs.get(r.id).sample);
  if (!refs.length) return message("新しい牌譜のURLが見つかりませんでした。");
  let n = 0;
  state.pending = [];
  for (const ref of refs) {
    message(`ダウンロード中 ${n + state.pending.length + 1}/${refs.length}…`);
    try {
      if (!location.protocol.startsWith("http")) throw new Error("no server");
      const res = await fetch(`api/log?id=${encodeURIComponent(ref.id)}`);
      const text = await res.text();
      if (!res.ok || !text.includes("<mjloggm")) throw new Error("fetch failed");
      addLog(text, ref);
      n++;
      await new Promise((r) => setTimeout(r, 700)); // 相手のサーバーに負荷をかけない
    } catch { state.pending.push(ref); }
  }
  dropSample();
  message(`${n}件ダウンロードしました。` + (state.pending.length ? ` ${state.pending.length}件は下の手順で取り込んでください。` : ""));
  await refresh();
}

function renderPending() {
  $("pending").innerHTML = state.pending.length
    ? `<h3>自動で取れなかった牌譜</h3><p>①リンクを開く ②表示された内容を全部コピー（または保存）③下の欄に貼って「取り込む」。</p>` +
      state.pending.map((p, i) => `<div class="pend"><a href="https://tenhou.net/0/log/?${esc(p.id)}" target="_blank" rel="noopener">${esc(p.id)}</a>
        <textarea data-i="${i}" rows="2" placeholder="&lt;mjloggm ...&gt; から始まる内容を貼り付け"></textarea><button data-paste="${i}">取り込む</button></div>`).join("")
    : "";
}

// ---------- 解析 ----------
function playerNames() {
  const n = new Map();
  for (const l of state.logs.values()) if (!l.game.cpu) for (const name of l.game.names) n.set(name, (n.get(name) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]);
}
function seatOf(log) {
  if (log.game.cpu) return 0; // このアプリで打った対局は、手前の席が自分
  const i = log.game.names.indexOf(state.me);
  return i >= 0 ? i : null;
}
function chooseMe() {
  const names = playerNames();
  if (names.some(([n]) => n === state.me)) return;
  const tw = new Map();
  for (const l of state.logs.values()) if (l.seat !== null && !l.game.cpu) tw.set(l.game.names[l.seat], (tw.get(l.game.names[l.seat]) || 0) + 1);
  const best = [...tw.entries()].sort((a, b) => b[1] - a[1])[0];
  state.me = best ? best[0] : names[0]?.[0] || "";
}

// いちばん新しい牌譜での段位
function danOf(name) {
  for (const l of [...state.logs.values()].sort((a, b) => b.id.localeCompare(a.id))) {
    const i = l.game.names.indexOf(name);
    if (i >= 0 && l.game.dans[i]) return l.game.dans[i];
  }
  return "";
}

const analysisCache = new Map();
let running = 0;
async function refresh() {
  const token = ++running;
  chooseMe();
  $("me").innerHTML = playerNames().map(([n, c]) => `<option value="${esc(n)}" ${n === state.me ? "selected" : ""}>${esc(n || "（名前なし）")}${danOf(n) ? "・" + danOf(n) : ""}（${c}戦）</option>`).join("") || "<option>あなた</option>";
  renderPending();
  const rateKey = JSON.stringify(state.rates);
  const results = [];
  const logs = [...state.logs.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < logs.length; i++) {
    const seat = seatOf(logs[i]);
    if (seat === null) continue;
    const key = `${logs[i].id}|${seat}|${rateKey}`;
    if (!analysisCache.has(key)) {
      $("progress").textContent = `解析中 ${i + 1}/${logs.length}…`;
      await new Promise((r) => setTimeout(r, 0));
      if (token !== running) return;
      try { analysisCache.set(key, analyzeGame(logs[i].game, seat, state.rates)); }
      catch (e) { message(`${logs[i].id} の解析に失敗しました：${e.message}`); continue; }
    }
    results.push(analysisCache.get(key));
  }
  $("progress").textContent = "";
  state.results = results;
  $("samplenote").hidden = !logs.some((l) => l.sample);
  if (!state.logs.has(state.view.log)) Object.assign(state.view, { log: logs[0]?.id ?? null, kyoku: 0, point: 0 });
  renderList();
  renderStats();
  renderFlags();
  renderReview();
  renderSettings();
  state.drill.list = null;
  if (!$("tab-practice").hidden) renderPractice();
  if (!$("tab-home").hidden) renderHome();
  if (!$("tab-report").hidden) renderReport();
}

function renderList() {
  const rows = state.results.map((r) => `<tr><td>${esc(r.game.date || "–")}</td><td>${LEVEL_NAMES[r.game.level]}・${r.game.hanchan ? "東南" : "東風"}</td><td>${r.game.placement ? r.game.placement + "位" : "–"}</td>
    <td class="num">${pts(r.game.score)}</td><td class="num">${r.records.length}局</td>
    <td><button class="primary" data-report="${esc(r.game.id)}">まるごと分析</button> <button data-open="${esc(r.game.id)}">見る</button> <button data-del="${esc(r.game.id)}">削除</button></td></tr>`).join("");
  $("list").innerHTML = state.results.length
    ? `<div class="scroll"><table><tr><th>日付</th><th>卓</th><th>順位</th><th>点数</th><th>局数</th><th></th></tr>${rows}</table></div>`
    : "<p>まだ牌譜がありません。</p>";
}

// ---------- 卓の絞り込み ----------
function shownResults() {
  const present = state.results.some((r) => r.game.level === state.view.level);
  if (!present) state.view.level = "すべて";
  return state.view.level === "すべて" ? tenhouResults() : state.results.filter((r) => r.game.level === state.view.level);
}
// 対CPUは天鳳の成績に混ぜない（天鳳の対局がないときだけ、そのまま出す）
function tenhouResults() {
  const list = state.results.filter((r) => r.game.level !== "練");
  return list.length ? list : state.results;
}
function levelChips() {
  const items = [["すべて", state.results.some((r) => r.game.level !== "練") ? "天鳳の全卓" : "すべて", tenhouResults().length], ...Object.entries(LEVEL_NAMES).map(([k, v]) => [k, v, state.results.filter((r) => r.game.level === k).length])];
  return `<div class="chips" aria-label="卓で絞り込む">${items.map(([k, v, n]) => `<button data-level="${k}" class="${k === state.view.level ? "on" : ""}" ${n ? "" : "disabled"}>${v} ${n}戦</button>`).join("")}</div>`;
}
function levelCards() {
  const cells = (r) => `<td class="num">${r.games}</td><td class="num">${r.place?.toFixed(2) ?? "–"}</td><td class="num">${pct(r.win)}</td><td class="num">${pct(r.deal)}</td><td class="num">${pct(r.riichi)}</td><td class="num">${pct(r.call)}</td><td class="num">${pts(r.winPoints)}</td><td class="num">${signed(r.delta)}</td>`;
  const head = "<th>対局</th><th>平均順位</th><th>和了率</th><th>放銃率</th><th>立直率</th><th>副露率</th><th>和了打点</th><th>局収支</th>";
  const mine = levelRows(state.results);
  const all = danRows([...state.logs.values()].map((l) => l.game));
  return `<div class="card"><h3>卓ごとの成績（自分）</h3><div class="scroll"><table class="cond"><tr><th>卓</th>${head}</tr>${mine.map((r) => `<tr><th>${r.label}</th>${cells(r)}</tr>`).join("")}</table></div>${say(levelComment(mine))}</div>
    <div class="card"><h3>卓×段位の成績（読み込んだ牌譜の全員）</h3><div class="scroll"><table class="cond"><tr><th>卓</th><th>段位</th><th>人数</th>${head}</tr>${all.map((r) => `<tr><th>${r.label}</th><th>${esc(r.dan)}</th><td class="num">${r.people}</td>${cells(r)}</tr>`).join("")}</table></div>
      <p class="muted">相手も含めた集計です。たとえば天鳳位の人が打った牌譜を読み込むと、その卓の「天鳳位」の行に出ます。1人ずつ詳しく見るには、上の「自分」でその人を選びます。対局数は人ごとに数えるので、1半荘で4人分になります。</p></div>`;
}

// ---------- 型の比重 ----------
function styleControl() {
  const shares = styleShares(state.weights);
  return `<div class="chips">${Object.keys(STYLES).map((n) => `<button data-preset="${n}" class="${shares.find((x) => x.name === n).share === 1 ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="weights">${shares.map((x) => `<label><span>${x.name}</span><input type="range" min="0" max="10" step="1" value="${state.weights[x.name] || 0}" data-weight="${x.name}"><em class="num">${Math.round(x.share * 100)}%</em></label>`).join("")}</div>
    <div class="weights lean"><label><span>守り⇔攻め</span><input type="range" min="-5" max="5" step="1" value="${state.weights.lean || 0}" data-weight="lean" aria-label="守り寄りか攻め寄りか"><em class="num">${leanLabel(state.weights).replace("攻守は", "").replace("寄り", "")}</em></label></div>`;
}
async function setWeights(weights) {
  state.weights = weights;
  pref.set("weights", weights);
  renderStats();
  renderReview();
  if (!$("tab-practice").hidden) renderPractice();
}
// 型の配分でいちばん点が高い打牌
const styleBest = (res, scores, mix) => [...res.cands].sort((a, b) => styleScore(scores.get(b.t), mix) - styleScore(scores.get(a.t), mix) || b.ev - a.ev)[0].t;

// ---------- 成績 ----------
const say = (text) => (text ? `<p class="comment"><b>コメント</b> ${esc(text)}</p>` : "");
const tile = (label, value, sub = "") => `<div class="stat"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
const bars = (items) => {
  const max = Math.max(...items.map((i) => i.v), 0.001);
  return `<div class="bars">` + items.map((i) => `<div class="bar" title="${esc(i.label)}：${esc(i.text)}"><span>${esc(i.label)}</span><i><u style="width:${(i.v / max) * 100}%"></u></i><em>${esc(i.text)}</em></div>`).join("") + `</div>`;
};

function renderStats() {
  const shown = shownResults();
  const recs = shown.flatMap((r) => r.records);
  if (!recs.length) { $("stats").innerHTML = emptyHtml("対局の記録があると、成績が表示されます。"); return; }
  const b = basic(recs);
  const g = gameSummary(shown.map((r) => r.game));
  const st = mergeStats(shown.map((r) => r.stat));
  const d = detail(recs);
  const style = blendStyle(state.weights).target, label = styleLabel(state.weights);
  const fmt = (v, u) => (u === "%" ? pct(v) : v === null ? "–" : u === "点" ? pts(v) + "点" : v.toFixed(1) + u);
  const cond = CONDITIONS.map(([name, f]) => {
    const x = basic(recs.filter(f));
    return `<tr><th>${name}</th><td>${x.n}</td><td>${pct(x.win)}</td><td>${pct(x.deal)}</td><td>${pct(x.riichi)}</td><td>${pct(x.call)}</td><td>${pts(x.winPoints)}</td><td>${pts(x.dealPoints)}</td><td>${signed(x.delta)}</td></tr>`;
  }).join("");
  const section = (name) => `<div class="card"><h3>${name}</h3><table>${d[name].map(([l, v, u]) => `<tr><th>${l}</th><td class="num">${fmt(v, u)}</td></tr>`).join("")}</table>${say(sectionComment(name, recs))}</div>`;
  $("stats").innerHTML = `
    ${levelChips()}
    <div class="stats">
      ${tile("対局・局", `${g.games}<small>戦</small> ${b.n}<small>局</small>`)}
      ${tile("平均順位", g.average?.toFixed(2) ?? "–", `トビ率 ${pct(g.tobi)}`)}
      ${tile("和了率", pct(b.win), `平均 ${pts(b.winPoints)}点`)}
      ${tile("放銃率", pct(b.deal), `平均 ${pts(b.dealPoints)}点`)}
      ${tile("立直率", pct(b.riichi))}
      ${tile("副露率", pct(b.call))}
      ${tile("局収支", signed(b.delta), "点／局")}
    </div>
    <div class="card"><h3>総評</h3>${say(overallComment(b, st, g.games, style))}<p class="muted">各コメントは、読み込んだ牌譜の数字から自動で作っています。</p></div>
    <div class="card"><h3>振り返りのヒント</h3><ul class="hints">${insights(b, st, b.n, style).map((i) => `<li class="${i.tone}"><b>${{ good: "✓ 良い", watch: "▲ 確認", note: "ℹ 参考" }[i.tone]}</b>${esc(i.text)}</li>`).join("")}</ul></div>
    <div class="card"><h3>判断の一致率（このアプリの推定との比較）</h3><table>
      <tr><th>牌効率（脅威がない場面で受け入れ最大を選んだ）</th><td class="num">${pct(st.effChecked ? st.effMatch / st.effChecked : null)}</td><td class="num">${st.effChecked}場面</td></tr>
      <tr><th>押し引き</th><td class="num">${pct(st.pushSpots ? st.pushAgree / st.pushSpots : null)}</td><td class="num">${st.pushSpots}場面</td></tr>
      <tr><th>聴牌判断（立直かダマか）</th><td class="num">${pct(st.tenpaiSpots ? st.tenpaiAgree / st.tenpaiSpots : null)}</td><td class="num">${st.tenpaiSpots}場面</td></tr>
      <tr><th>鳴き判断</th><td class="num">${pct(st.callSpots ? st.callAgree / st.callSpots : null)}</td><td class="num">${st.callSpots}場面</td></tr>
      <tr><th>他家立直に現物を切った</th><td class="num">${pct(st.facing ? st.genbutsuCut / st.facing : null)}</td><td class="num">${st.facing}打</td></tr>
      <tr><th>現物以外を切ったときの危険度（平均の目安）</th><td class="num">${pct(st.riskCut ? st.riskSum / st.riskCut : null)}</td><td class="num">${st.riskCut}打</td></tr>
    </table>${say(agreementComment(st))}</div>
    <div class="card"><h3>型と強い人との比較</h3>${styleControl()}<div class="scroll"><table><tr><th></th><th>あなた</th><th>選んだ型</th><th>天鳳位の平均</th><th>鳳凰卓全体</th></tr>
      <tr><th>和了率</th><td class="num">${pct(b.win)}</td><td class="num">${pct(style.win)}</td><td class="num">–</td><td class="num">21.1%</td></tr>
      <tr><th>放銃率</th><td class="num">${pct(b.deal)}</td><td class="num">${pct(style.deal)}</td><td class="num">11%台が多い</td><td class="num">12.4%</td></tr>
      <tr><th>立直率</th><td class="num">${pct(b.riichi)}</td><td class="num">${pct(style.riichi)}</td><td class="num">16.9%</td><td class="num">18.4%</td></tr>
      <tr><th>副露率</th><td class="num">${pct(b.call)}</td><td class="num">${pct(style.call)}</td><td class="num">34.1%</td><td class="num">32.6%</td></tr>
      <tr><th>平均打点</th><td class="num">${pts(b.winPoints)}</td><td class="num">${pts(style.winPoints)}</td><td class="num">–</td><td class="num">5,789</td></tr></table></div>
      <p class="muted">選んだ型（${label}）の数字は、バランス型は鳳凰卓の公開値、ほかの型はこのアプリで決めた目安で、実測ではありません。</p>
      <p class="muted">公開されている集計値です。<a href="https://note.com/u_nada_sasuke/n/n972a30a8580e" target="_blank" rel="noopener">歴代天鳳位（2023年1月時点）</a>／<a href="https://blog.kobalab.net/entry/2024/11/04/215201" target="_blank" rel="noopener">鳳凰卓（2023年）</a>。卓のレベルと時期が違うので目安です。</p>${say(compareComment(b, style, label))}</div>
    <div class="card"><h3>鳴きの場面ごと（1回目の鳴き）</h3><div class="scroll"><table><tr><th>場面</th><th>回数</th><th>和了率</th><th>放銃率</th><th>局収支</th></tr>${callQuality(recs).map((q) => `<tr><th>${q.label}</th><td class="num">${q.n}</td><td class="num">${pct(q.win)}</td><td class="num">${pct(q.deal)}</td><td class="num">${signed(q.delta)}</td></tr>`).join("")}</table></div>
      <p class="muted">近い＝鳴いて1向聴以下。高い＝およそ3翻以上。回数が少ないうちは大きくぶれます。</p>${say(callComment(recs))}</div>
    <div class="card"><h3>その日の何戦目か（疲れの影響）</h3><div class="scroll"><table><tr><th></th><th>対局</th><th>平均順位</th><th>和了率</th><th>放銃率</th></tr>${byDayOrder(shown).map((x) => `<tr><th>${x.label}</th><td class="num">${x.games}</td><td class="num">${x.place?.toFixed(2) ?? "–"}</td><td class="num">${pct(x.win)}</td><td class="num">${pct(x.deal)}</td></tr>`).join("")}</table></div>
      <p class="muted">読み込んだ牌譜の中での順番です。同じ時間帯の対局は順番が入れ替わることがあります。</p>${say(dayComment(shown))}</div>
    ${levelCards()}
    <div class="card"><h3>条件ごとの比較</h3><div class="scroll"><table class="cond"><tr><th>条件</th><th>局数</th><th>和了率</th><th>放銃率</th><th>立直率</th><th>副露率</th><th>和了打点</th><th>放銃点</th><th>局収支</th></tr>${cond}</table></div>${say(conditionComment(recs))}</div>
    <div class="grid">${["和了", "立直", "副露", "守備", "流局"].map(section).join("")}
      <div class="card"><h3>順位の分布</h3>${g.games ? bars(g.places.map((n, i) => ({ label: `${i + 1}位`, v: n, text: `${n}回` }))) : "<p>–</p>"}${say(placeComment(g))}</div>
      <div class="card"><h3>和了した役（目標の形の傾向）</h3>${d.yaku.length ? bars(d.yaku.map((y) => ({ label: y.name, v: y.n, text: `${y.n}回 ${pct(y.share)}` }))) : "<p>–</p>"}${say(yakuComment(d.yaku, recs.filter((r) => r.won).length))}</div>
      <div class="card"><h3>配牌の向聴数ごと</h3><table><tr><th>配牌</th><th>局数</th><th>和了率</th><th>放銃率</th></tr>${d.haipai.map((h) => `<tr><th>${h.s === 0 ? "聴牌" : h.s + (h.s === 6 ? "向聴以上" : "向聴")}</th><td class="num">${h.n}</td><td class="num">${pct(h.win)}</td><td class="num">${pct(h.deal)}</td></tr>`).join("")}</table>${say(haipaiComment(d.haipai))}</div>
    </div>
    <p><button id="csv">局ごとのデータをCSVで出力（欄からコピーもできます）</button></p><textarea id="csvbox" rows="4" hidden></textarea>`;
}

function csvText() {
  const head = ["日付", "牌譜ID", "局", "親", "開始順位", "配牌向聴", "和了", "放銃", "立直", "副露数", "和了点", "放銃点", "収支", "役"];
  const rows = shownResults().flatMap((r) => r.records.map((x) => [r.game.date, x.gameId, x.name, x.dealer ? 1 : 0, x.rank, x.haipai, x.won ? 1 : 0, x.dealt ? 1 : 0, x.riichi ? 1 : 0, x.open, x.winPoints ?? "", x.dealPoints ?? "", x.delta, (x.yaku || []).join(" ")]));
  return [head, ...rows].map((r) => r.join(",")).join("\n");
}

// ---------- 気になる局面 ----------
function renderFlags() {
  const all = shownResults().flatMap((r) => r.flags.map((f) => ({ ...f, date: r.game.date, name: r.records[f.kyoku].name })));
  const kinds = ["すべて", "点数状況", "放銃", "押し引き", "牌効率", "聴牌判断", "鳴き"];
  const list = all.filter((f) => state.view.flagKind === "すべて" || f.kind === state.view.flagKind).sort((a, b) => b.severity - a.severity);
  $("flags").innerHTML = `${levelChips()}<div class="chips">${kinds.map((k) => `<button data-kind="${k}" class="${k === state.view.flagKind ? "on" : ""}">${k} ${k === "すべて" ? all.length : all.filter((f) => f.kind === k).length}</button>`).join("")}</div>
    <p class="muted">影響が大きそうな順です。推定による指摘なので、「なぜそう打ったか」を思い出しながら見てください。</p>
    ${say(flagsComment(list))}
    <ul class="flags">${list.slice(0, state.view.flagLimit).map((f) => `<li><button data-flag="${esc(f.gameId)}|${f.kyoku}|${f.index}"><b>${f.kind}</b><span>${esc(f.date)} ${f.name}</span>${esc(f.text)}</button></li>`).join("")}</ul>
    ${list.length > state.view.flagLimit ? `<button id="more">さらに表示（残り${list.length - state.view.flagLimit}件）</button>` : ""}`;
}

// ---------- 局面検討 ----------
function tileHtml(t, { red = false, cls = "" } = {}) {
  const label = `${red ? "赤" : ""}${tileName(t)}`;
  return `<svg class="tile ${cls}" viewBox="0 0 30 42" role="img" aria-label="${label}"><title>${label}</title><use href="${faceId(t, red)}"/></svg>`;
}
const idHtml = (id, game, cls) => tileHtml(typeOf(id), { red: isRedId(id, game.aka), cls });
const typesHtml = (list) => list.map((t) => tileHtml(t)).join("");

function currentPoints() {
  const log = state.logs.get(state.view.log);
  if (!log) return null;
  const seat = seatOf(log);
  if (seat === null) return null;
  const kyoku = log.game.kyokus[state.view.kyoku];
  const { points } = decisionPoints(kyoku, seat);
  const usable = points.filter((p) => {
    if (p.kind === "discard") return true;
    if (p.preempted) return false;
    return !!evaluateCall(makeContext(log.game, kyoku, p.state, seat, state.rates), p.tile, p.from);
  });
  return { log, seat, kyoku, points: usable };
}

function renderBoard(log, seat, kyoku, p, reveal = state.view.reveal) {
  const st = p.state;
  const notes = [0, 1, 2, 3].map((q) => {
    const hand = st.hands[q];
    if (q === seat || !reveal || hand.length % 3 !== 1) return "";
    const c = countsOf(hand);
    const u = ukeire(c, st.melds[q].length, c);
    return u.shanten === 0 ? `待ち ${u.tiles.map((x) => tileName(x.t)).join(" ")}` : `${u.shanten}向聴`;
  });
  return `<div class="tablebox">${tableSvg(log.game, kyoku, st, seat, { open: reveal, hideOwn: true, notes, actor: p.kind === "discard" ? seat : p.from })}</div>`;
}

function renderDiscardAdvice(ctx, p, game) {
  const res = evaluateDiscards(ctx, { deep: true });
  const chosen = typeOf(p.tile);
  const hasThreat = ctx.threats.length > 0;
  const rows = [...res.cands].sort((a, b) => b.ev - a.ev).map((c) => {
    const tags = [c.t === chosen ? "実戦" : "", c.t === res.best.t ? "推奨" : "", c.t === res.efficiency.t ? "受入最大" : "", hasThreat && c.t === res.safest.t ? "最安全" : ""].filter(Boolean);
    const safety = c.dangerPer?.map((d) => `${["", "下家", "対面", "上家"][(d.seat - ctx.seat + 4) % 4]}:${CLASS_LABEL[d.cls]}`).join(" ") || "";
    return `<tr class="${c.t === chosen ? "chosen" : ""}"><td>${tileHtml(c.t)} ${tags.map((t) => `<span class="tag">${t}</span>`).join("")}</td>
      <td class="num">${c.shanten === 0 ? "聴牌" : c.shanten}</td><td class="num">${c.ukeire}枚</td>
      <td class="num">${hasThreat ? pct(c.danger) : "–"}<small>${safety}</small></td>
      <td class="num">${pct(c.pWin)}</td><td class="num">${pts(Math.round(c.value / 100) * 100)}</td><td class="num">${signed(Math.round(c.ev / 10) * 10)}</td></tr>`;
  }).join("");
  const best = res.best;
  const riichiText = best.modes && best.modes.length > 1
    ? `<div class="card"><h3>聴牌判断（${tileName(best.t)}切りの場合）</h3><table><tr><th></th><th>和了率</th><th>平均打点</th><th>期待値</th></tr>${best.modes.map((m) => `<tr><th>${m.mode === "riichi" ? "立直" : "ダマ"}</th><td class="num">${pct(m.pWin)}</td><td class="num">${pts(Math.round(m.value / 100) * 100)}</td><td class="num">${signed(Math.round(m.ev / 10) * 10)}</td></tr>`).join("")}</table></div>` : "";
  const waits = best.waits?.length
    ? `<div class="card"><h3>待ちと打点（${tileName(best.t)}切り${best.goodShape ? "・良形" : "・愚形"}）</h3><table><tr><th>待ち</th><th>残り</th><th>ロン</th><th>ツモ</th><th>役（立直時は立直込み）</th></tr>${best.waits.map((w) => `<tr><td>${tileHtml(w.t)}</td><td class="num">${w.n}</td><td class="num">${w.ron ? pts(w.ron) : "役なし"}</td><td class="num">${w.tsumo ? pts(w.tsumo) : "役なし"}</td><td>${w.yaku.join("・")}</td></tr>`).join("")}</table></div>` : "";
  const chosenCand = res.cands.find((c) => c.t === chosen);
  const trap = ctx.threats.filter((t) => t.riichi).map((t) => sujiTrap(p.state, t.seat, chosen)).find(Boolean);
  const accept = chosenCand.ukeireTiles.filter((x) => x.n);
  return `<div class="verdict"><div>実戦 ${idHtml(p.tile, game)}${p.riichi ? " <em class='riichi'>立直宣言</em>" : ""}　推奨 ${tileHtml(best.t)}${best.mode === "riichi" ? " で立直" : best.mode === "dama" ? " でダマ" : ""}</div>
      ${res.endsGame ? "<div><b>最終局：和了ればトップで終了。打点より和了りやすさを優先して評価しています。</b></div>" : ""}
      ${res.verdict ? `<div><b class="judge">${res.verdict}</b> ${res.reasons.join("／")}</div>` : ""}
      ${trap ? `<div>▲ ${trap}</div>` : ""}</div>
    ${say(pickComment(res, scoreDiscards(res, hasThreat), chosen, hasThreat))}
    <p class="stylepick">${styleLabel(state.weights)}の配分で選ぶと ${tileHtml(styleBest(res, scoreDiscards(res, hasThreat), blendStyle(state.weights).mix))}</p>
    <div class="card"><h3>打牌の比較</h3><div class="scroll"><table><tr><th>打牌</th><th>向聴</th><th>受け入れ</th><th>放銃率の目安</th><th>和了率</th><th>打点</th><th>期待値</th></tr>${rows}</table></div>
      <p>実戦の受け入れ：${accept.length ? accept.map((x) => `${tileHtml(x.t)}<small>${x.n}</small>`).join("") : "なし"}</p></div>
    ${riichiText}${waits}`;
}

function renderCallAdvice(ctx, p, game) {
  const r = evaluateCall(ctx, p.tile, p.from);
  const label = { call: "鳴き推奨", pass: "スルー推奨", either: "どちらもあり" }[r.rec];
  const rows = r.options.map((o) => `<tr><td>${o.type === "pon" ? "ポン" : "チー"} ${typesHtml(o.meld.type === "chi" ? [o.meld.t, o.meld.t + 1, o.meld.t + 2] : [o.meld.t, o.meld.t, o.meld.t])}</td>
    <td class="num">${r.before} → ${o.after.shanten}</td><td>その後の打牌 ${tileHtml(o.after.x)}</td><td class="num">${o.after.total}枚</td><td>${o.after.yaku || "役なし"}</td></tr>`).join("");
  return `<div class="verdict"><div>${["", "下家", "対面", "上家"][(p.from - ctx.seat + 4) % 4]}の ${idHtml(p.tile, game)}　実戦：${p.actual ? "鳴いた" : "スルー"}</div>
    <div><b class="judge">${label}</b> ${r.reason}</div></div>
    <div class="card"><h3>鳴いた場合</h3><div class="scroll"><table><tr><th>鳴き方</th><th>向聴</th><th>打牌</th><th>受け入れ</th><th>役</th></tr>${rows}</table></div></div>`;
}

function renderSide(ctx, p, kyoku, game, seat) {
  const st = p.state;
  const hand = st.hands[seat];
  const melds = st.melds[seat];
  const c = countsOf(hand);
  const goals = goalList(c, melds.map((m) => ({ type: m.type, t: m.t })), ctx.roundWind, ctx.seatWind).slice(0, 8);
  const sh = ukeire(c, melds.length, ctx.visible).shanten;
  const aka = [...hand, ...melds.flatMap((m) => m.tiles)].filter((id) => isRedId(id, game.aka)).length;
  const est = estimateHan(c, melds, { ...ctx, aka });
  const pol = policy({ game, kyoku, scores: st.scores, seat, shanten: sh, han: est.han, turn: st.rivers[seat].length + 1, threats: ctx.threats });
  const cond = overtakeConditions(st.scores, seat, kyoku.oya, kyoku.honba, st.sticks);
  const who = (q) => ["自分", "下家", "対面", "上家"][(q - seat + 4) % 4];
  return `<div class="card"><h3>方針</h3><p><b>${pol.label}</b></p><p class="muted">${pol.reasons.join("・") || "特に急ぐ理由はなし"}</p></div>
    <div class="card"><h3>目標の形</h3><table><tr><th>役</th><th>聴牌まで</th><th>翻</th></tr>${goals.map((g) => `<tr><td>${g.name}</td><td class="num">${g.shanten <= 0 ? "聴牌" : g.shanten + "向聴"}</td><td class="num">${g.han}</td></tr>`).join("")}</table>
      <p class="muted">ドラ・赤 ${est.dora}枚／打点の見込み 約${est.han.toFixed(1)}翻</p></div>
    <div class="card"><h3>点数状況${isAllLast(game, kyoku) ? "（オーラス）" : ""}</h3><table>${[0, 1, 2, 3].sort((a, b) => st.scores[b] - st.scores[a]).map((q) => `<tr><td>${who(q)}</td><td class="num">${pts(st.scores[q])}</td><td class="num">${q === seat ? "" : signed(st.scores[q] - st.scores[seat])}</td></tr>`).join("")}</table>
      ${cond.map((x) => `<p>${who(x.target)}を抜くには：直撃 <b>${x.direct}</b>／他からロン <b>${x.other}</b>／ツモ <b>${x.tsumo}</b></p>`).join("") || "<p>現在トップ目です。</p>"}</div>`;
}

function renderReview() {
  const box = $("review");
  const logs = [...state.logs.values()].filter((l) => seatOf(l) !== null).sort((a, b) => a.id.localeCompare(b.id));
  if (!logs.length) { box.innerHTML = emptyHtml("対局の記録があると、局面を検討できます。"); return; }
  if (!logs.some((l) => l.id === state.view.log)) Object.assign(state.view, { log: logs[0].id, kyoku: 0, point: 0 });
  const cur = currentPoints();
  const { log, seat, kyoku, points } = cur;
  state.view.point = Math.max(0, Math.min(state.view.point, points.length - 1));
  const p = points[state.view.point];
  const res = state.results.find((r) => r.game.id === log.id);
  const controls = `${tourHtml(log)}<div class="controls">
    <select id="selLog">${logs.map((l, i) => `<option value="${esc(l.id)}" ${l.id === log.id ? "selected" : ""}>${gameDate(l.id) || "対局"} #${i + 1}</option>`).join("")}</select>
    <select id="selKyoku">${log.game.kyokus.map((k, i) => { const r = res?.records[i]; return `<option value="${i}" ${i === state.view.kyoku ? "selected" : ""}>${roundName(k.round)} ${k.honba}本場${r ? (r.won ? "・和了" : r.dealt ? "・放銃" : "") : ""}</option>`; }).join("")}</select>
    <button data-step="-1">◀ 前</button><span class="num">${points.length ? state.view.point + 1 : 0}/${points.length}</span><button data-step="1">次 ▶</button>
    <label><input type="checkbox" id="reveal" ${state.view.reveal ? "checked" : ""}> 相手の手を見る（答え合わせ）</label><button id="toReplay">再生で見る</button></div>`;
  if (!p) { box.innerHTML = controls + "<p>この局には自分の判断場面がありません。</p>"; return; }
  const ctx = makeContext(log.game, kyoku, p.state, seat, state.rates);
  const hand = p.state.hands[seat];
  const handHtml = `<div class="hand">${hand.filter((id) => id !== p.state.draw).map((id) => idHtml(id, log.game)).join("")}${p.state.draw !== null && hand.includes(p.state.draw) ? `<span class="draw">${idHtml(p.state.draw, log.game)}</span>` : ""}${p.state.melds[seat].map((m) => `<span class="meld">${m.tiles.map((id) => idHtml(id, log.game)).join("")}</span>`).join("")}</div>`;
  box.innerHTML = controls + renderBoard(log, seat, kyoku, p) + handHtml +
    `<div class="review"><div>${p.kind === "discard" ? renderDiscardAdvice(ctx, p, log.game) : renderCallAdvice(ctx, p, log.game)}</div><div>${renderSide(ctx, p, kyoku, log.game, seat)}</div></div>`;
}

// ---------- 再生 ----------
const SPEEDS = [["ゆっくり", 1200], ["ふつう", 600], ["はやい", 250]];
function replayData() {
  const logs = [...state.logs.values()].sort((a, b) => a.id.localeCompare(b.id));
  if (!logs.length) return null;
  const r = state.replay;
  if (!logs.some((l) => l.id === r.log)) Object.assign(r, { log: logs[0].id, kyoku: 0, step: 0, seat: null });
  const log = state.logs.get(r.log);
  const kyoku = log.game.kyokus[r.kyoku];
  const frames = replayFrames(kyoku);
  r.step = Math.max(0, Math.min(r.step, frames.length - 1));
  return { logs, log, kyoku, frames, seat: r.seat ?? seatOf(log) ?? 0 };
}
function stopReplay() {
  clearInterval(state.replay.timer);
  state.replay.timer = null;
}
// 卓と位置の表示だけを描き直す（操作欄はそのまま）
function drawReplay(data = replayData()) {
  const { log, kyoku, frames, seat } = data;
  const r = state.replay, f = frames[r.step];
  const notes = [0, 1, 2, 3].map((q) => {
    const hand = f.state.hands[q];
    if (!(r.open || q === seat) || hand.length % 3 !== 1) return "";
    const c = countsOf(hand);
    const u = ukeire(c, f.state.melds[q].length, c);
    return u.shanten === 0 ? `待ち ${u.tiles.map((x) => tileName(x.t)).join(" ")}` : "";
  });
  $("rtable").innerHTML = tableSvg(log.game, kyoku, f.state, seat, { open: r.open, notes, banner: f.banner, actor: f.actor, ahead: r.wall ?? roomy() ? drawsAhead(kyoku, f.index) : null }) +
    (f.type === "end" ? `<div class="result">${resultHtml(log.game, kyoku)}</div>` : "");
  $("rpos").textContent = `${r.step + 1}/${frames.length}`;
  $("rslider").value = r.step;
  $("rplay").textContent = r.timer ? "⏸ 停止" : "▶ 再生";
}
function renderReplay() {
  const box = $("replay");
  const data = replayData();
  if (!data) { box.innerHTML = emptyHtml("対局の記録があると、卓で再生できます。"); return; }
  const { logs, log, frames, seat } = data;
  const r = state.replay;
  box.innerHTML = `<div class="controls">
      <select id="rLog" aria-label="対局">${logs.map((l, i) => `<option value="${esc(l.id)}" ${l.id === log.id ? "selected" : ""}>${gameDate(l.id) || "対局"} #${i + 1} ${LEVEL_NAMES[l.game.level]}</option>`).join("")}</select>
      <select id="rKyoku" aria-label="局">${log.game.kyokus.map((k, i) => `<option value="${i}" ${i === r.kyoku ? "selected" : ""}>${roundName(k.round)} ${k.honba}本場</option>`).join("")}</select>
      <label>手前 <select id="rSeat">${[0, 1, 2, 3].map((q) => `<option value="${q}" ${q === seat ? "selected" : ""}>${esc(log.game.names[q])}</option>`).join("")}</select></label>
      <label><input type="checkbox" id="rOpen" ${r.open ? "checked" : ""}> 全員の手を開く</label>
      <label><input type="checkbox" id="rWall" ${r.wall ?? roomy() ? "checked" : ""}> 牌山を開く</label></div>
    <div class="tablebox" id="rtable"></div>
    <div class="player">
      <input type="range" id="rslider" min="0" max="${frames.length - 1}" value="${r.step}" aria-label="再生の位置">
      <div class="buttons">
        <button data-rp="prevk" title="前の局">⏮ 局</button><button data-rp="prevj" title="前の巡（↑）">⏪ 巡</button><button data-rp="prev" title="1手戻る（←）">◀</button>
        <button data-rp="play" id="rplay" class="primary">▶ 再生</button>
        <button data-rp="next" title="1手進む（→）">▶</button><button data-rp="nextj" title="次の巡（↓）">巡 ⏩</button><button data-rp="nextk" title="次の局">局 ⏭</button>
      </div>
      <div class="controls"><span class="num" id="rpos"></span>
        <label>速さ <select id="rSpeed">${SPEEDS.map(([n, v]) => `<option value="${v}" ${v === r.speed ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        ${seatOf(log) === null ? "" : `<button id="toReview">この場面を検討する</button>`}</div>
      <p class="muted">卓の右半分を押すと進み、左半分で戻ります。キーは ← → が1手、↑ ↓ が1巡、スペースが再生です。暗い捨て牌はツモ切り、薄い牌は鳴かれた牌、橙の牌はドラです。牌山は牌譜の続きから分かる範囲で開き、緑が手前の人の引く牌です。</p>
    </div>`;
  drawReplay(data);
}
function replayMove(how) {
  const r = state.replay;
  const { log, frames, seat } = replayData();
  if (how === "play") {
    if (r.timer) stopReplay();
    else {
      if (r.step >= frames.length - 1) r.step = 0;
      r.timer = setInterval(() => {
        const d = replayData();
        if (!d || r.step >= d.frames.length - 1) stopReplay();
        else r.step++;
        if (d) drawReplay(d);
      }, r.speed);
    }
  } else {
    stopReplay();
    if (how === "prevk" || how === "nextk") {
      const to = r.kyoku + (how === "nextk" ? 1 : -1);
      if (to >= 0 && to < log.game.kyokus.length) { Object.assign(r, { kyoku: to, step: 0 }); renderReplay(); }
      return;
    }
    const mine = (f) => f.actor === seat && (f.type === "discard" || f.type === "call");
    if (how === "next") r.step++;
    else if (how === "prev") r.step--;
    else if (how === "nextj") { const i = frames.findIndex((f, k) => k > r.step && mine(f)); r.step = i < 0 ? frames.length - 1 : i; }
    else if (how === "prevj") { let i = r.step - 1; while (i > 0 && !mine(frames[i])) i--; r.step = i; }
  }
  drawReplay();
}
function openReplay(logId, kyoku, index, before) {
  stopReplay();
  Object.assign(state.replay, { log: logId, kyoku, seat: null });
  const frames = replayFrames(state.logs.get(logId).game.kyokus[kyoku]);
  const i = frames.findIndex((f) => f.index >= index);
  state.replay.step = i < 0 ? frames.length - 1 : before ? Math.max(0, i - 1) : i;
  tab("replay");
  renderReplay();
  window.scrollTo(0, 0);
}

// ---------- 対局のあと ----------
async function savePlayed(xml, id) {
  addLog(xml, { id, seat: 0 });
  dropSample();
  await refresh();
}
// ---------- 1対局のまるごと分析 ----------
/** 場面の手牌。実戦で切った牌と推奨の牌に印を付ける */
function sceneHand(log, seat, scene) {
  const p = decisionPoints(log.game.kyokus[scene.kyoku], seat).points.find((x) => x.index === scene.index);
  if (!p) return { turn: null, html: "" };
  const { state: st } = p, left = { t: scene.kind !== "鳴き", alt: scene.alt !== null };
  const mark = (id) => {
    const t = typeOf(id);
    const cls = left.t && id === p.tile ? "did" : left.alt && t === scene.alt && t !== scene.t ? "rec" : "";
    if (cls === "did") left.t = false;
    if (cls === "rec") left.alt = false;
    return `<span class="mk ${cls}">${idHtml(id, log.game)}</span>`;
  };
  const hand = st.hands[seat], rest = hand.filter((id) => id !== st.draw);
  const html = rest.map(mark).join("") + (st.draw !== null && hand.includes(st.draw) ? `<span class="draw">${mark(st.draw)}</span>` : "") +
    st.melds[seat].map((m) => `<span class="meld">${m.tiles.map((id) => idHtml(id, log.game)).join("")}</span>`).join("") +
    (p.kind === "call" ? `<span class="offer">${scene.called ? "鳴いた" : "見送った"}${idHtml(p.tile, log.game)}</span>` : "");
  return { turn: st.rivers[seat].length + 1, html };
}
function reportHtml(id) {
  const r = state.results.find((x) => x.game.id === id), log = state.logs.get(id);
  if (!r || !log) return "<p>この対局は解析できませんでした。</p>";
  const seat = seatOf(log), rep = pickScenes(r), s = r.stat;
  const spots = r.records.reduce((n, k) => n + k.spots, 0);
  const nameOf = (k) => `${roundName(log.game.kyokus[k].round)} ${log.game.kyokus[k].honba}本場`;
  const open = (f, label, cls = "") => `<button class="${cls}" data-scene="${esc(id)}|${f.kyoku}|${f.index}">${label}</button>`;
  const match = (a, b) => (b ? `${Math.round((100 * a) / b)}%<small>（${a}/${b}）</small>` : "–");
  const card = (f, i) => {
    const { turn, html } = sceneHand(log, seat, f);
    return `<div class="card scene lv${f.level}"><h3><span class="no">${i + 1}</span>${f.title}<span class="lv">影響 ${f.level}</span></h3>
      <p class="muted">${nameOf(f.kyoku)}${turn ? `・${turn}巡目` : ""}・${f.kind}${f.dealPoints && f.kind !== "放銃" ? `　<b class="hit">この牌で${f.dealPoints.toLocaleString("ja-JP")}点の放銃</b>` : ""}</p>
      <div class="hand">${html}</div>
      <p>${esc(f.text)}</p>${f.notes.map((n) => `<p class="muted">${esc(n)}</p>`).join("")}${f.more ? `<p class="muted">同じ局に、同じ種類の場面がほかに${f.more}つあります。</p>` : ""}
      <p>${open(f, "この場面をくわしく見る ▶", "primary")}</p></div>`;
  };
  const line = (f) => `<li><button data-scene="${esc(id)}|${f.kyoku}|${f.index}"><b>${f.kind}</b><span>${nameOf(f.kyoku)}</span>${esc(f.text)}</button></li>`;
  const inPick = (k) => rep.picks.flatMap((p, i) => (p.kyoku === k ? [`<span class="no">${i + 1}</span>`] : [])).join("");
  const result = (k) => (k.won ? `<b class="up">和了</b>` : k.dealt ? `<b class="down">放銃</b>` : k.draw ? "流局" : k.tsumoHit ? "相手のツモ" : "横移動");
  return `<div class="card report"><h2>${esc(r.game.date || "対局")}　${LEVEL_NAMES[r.game.level]}・${r.game.hanchan ? "東南" : "東風"}${r.game.placement ? `　<b>${r.game.placement}位</b> ${pts(r.game.score)}点` : ""}</h2>
      <p class="sum">全<b>${r.records.length}</b>局・<b>${spots}</b>場面の打牌と鳴きを調べて、気になったのは<b class="hit">${rep.picks.length}</b>か所です。</p>
      ${say(reportComment(rep, spots))}
      <div class="rates"><span>牌効率 ${match(s.effMatch, s.effChecked)}</span><span>押し引き ${match(s.pushAgree, s.pushSpots)}</span><span>鳴き ${match(s.callAgree, s.callSpots)}</span></div>
      <p class="muted">一致は、このアプリの推定と比べたものです。正解率ではないので、「自分はなぜそう打ったか」を思い出しながら見てください。</p></div>
    ${rep.picks.map(card).join("")}
    ${rep.good.length ? `<div class="card"><h3>よかった局</h3><ul>${rep.good.map((g) => `<li>${esc(g.text)}</li>`).join("")}</ul></div>` : ""}
    <div class="card"><h3>局ごとの流れ</h3><div class="scroll"><table><tr><th>局</th><th>結果</th><th>収支</th><th>調べた場面</th><th>気になる所</th><th></th></tr>${r.records.map((k) => `<tr><td>${nameOf(k.kyoku)}</td><td>${result(k)}</td><td class="num">${k.delta > 0 ? "+" : ""}${pts(k.delta)}</td><td class="num">${k.spots}</td><td>${inPick(k.kyoku)}</td><td><button data-after="replay" data-k="${k.kyoku}" data-id="${esc(id)}">再生</button></td></tr>`).join("")}</table></div></div>
    ${rep.unlucky.length ? `<div class="card"><h3>避けにくかった放銃</h3><p class="muted">自分の立直後は牌を選べないので、反省の対象から外しました。</p><ul class="flags">${rep.unlucky.map(line).join("")}</ul></div>` : ""}
    ${rep.rest.length ? `<details class="card"><summary>小さな指摘（${rep.rest.length}件）</summary><p class="muted">差が小さいものです。余裕があるときだけで十分です。</p><ul class="flags">${rep.rest.map(line).join("")}</ul></details>` : ""}`;
}
function renderReport() {
  const logs = state.results.map((r) => r.game).sort((a, b) => b.id.localeCompare(a.id));
  if (!logs.length) { $("report").innerHTML = emptyHtml("対局の記録があると、1戦をまるごと分析できます。"); return; }
  if (!logs.some((g) => g.id === state.report)) state.report = logs[0].id;
  $("report").innerHTML = `<div class="controls"><label>対局 <select id="selReport">${logs.map((g, i) => `<option value="${esc(g.id)}" ${g.id === state.report ? "selected" : ""}>${g.date || "対局"} #${logs.length - i} ${LEVEL_NAMES[g.level]}${g.placement ? "・" + g.placement + "位" : ""}</option>`).join("")}</select></label></div>${reportHtml(state.report)}`;
}
function openReport(id) { state.report = id; tab("report"); }
/** まるごと分析から開いた場面を、番号順に見て回る */
function openScene(id, kyoku, index) {
  const r = state.results.find((x) => x.game.id === id);
  const list = r ? pickScenes(r).picks : [];
  const at = list.findIndex((p) => p.kyoku === kyoku && p.index === index);
  openPosition(id, kyoku, index);
  state.tour = at < 0 ? null : { id, list, at };
  renderReview();
}
function tourHtml(log) {
  const t = state.tour;
  if (!t || t.id !== log.id) return "";
  const f = t.list[t.at];
  return `<div class="tour"><b>気になる所 ${t.at + 1}/${t.list.length}</b><span>${f.title}</span><button data-tour="-1" ${t.at ? "" : "disabled"}>◀ 前</button><button data-tour="1" ${t.at < t.list.length - 1 ? "" : "disabled"}>次 ▶</button><button data-report="${esc(t.id)}">一覧へ</button></div>`;
}
const playSummary = reportHtml; // CPUとの対局のあとも、同じまとめを出す

// ---------- 練習 ----------
const DRILL_MODES = ["気になった局面", "押し引き", "牌効率", "解き直し", "ぜんぶ"];
const SEAT_NAMES = ["自分", "下家", "対面", "上家"];

function drillList() {
  if (state.drill.list) return state.drill.list;
  const flagged = new Set(state.results.flatMap((r) => r.flags.filter((f) => f.kind !== "鳴き").map((f) => `${f.gameId}|${f.kyoku}|${f.index}`)));
  state.drill.list = [...state.logs.values()].flatMap((l) => (seatOf(l) === null ? [] : problemsFrom(l.id, l.game, seatOf(l), flagged)));
  return state.drill.list;
}
function drillPool(history) {
  const m = state.drill.mode;
  return drillList().filter((q) => m === "ぜんぶ" || (m === "気になった局面" ? q.flagged : m === "解き直し" ? history[q.id]?.total < 75 : q.category === m));
}
// まだ解いていない問題を優先して、ランダムに選ぶ
function nextProblem() {
  const history = pref.get("practice") || {};
  const pool = drillPool(history).filter((q) => q.id !== state.drill.current?.id);
  const fresh = pool.filter((q) => !history[q.id]);
  const from = fresh.length ? fresh : pool.length ? pool : drillPool(history);
  state.drill.current = from[Math.floor(Math.random() * from.length)] || null;
  state.drill.answer = null;
}
function drillContext(q) {
  const log = state.logs.get(q.logId);
  const kyoku = log.game.kyokus[q.kyoku];
  const p = decisionPoints(kyoku, q.seat).points.find((x) => x.kind === "discard" && x.index === q.index);
  return { log, kyoku, p, ctx: makeContext(log.game, kyoku, p.state, q.seat, state.rates) };
}

const tipHtml = (x) => `<li><span class="tag">${x.tag}</span> ${x.text}<br><small><a href="${x.url}" target="_blank" rel="noopener">${x.who}</a></small></li>`;

function answerHtml(q, ctx, p, game) {
  const res = evaluateDiscards(ctx, { deep: true });
  const scores = scoreDiscards(res, ctx.threats.length > 0);
  const pick = state.drill.answer;
  const mine = scores.get(pick);
  const chosen = typeOf(p.tile);
  const f = featuresOf(ctx, res, pick);
  const mix = blendStyle(state.weights).mix;
  const mineStyle = styleScore(mine, mix);
  const who = (s) => SEAT_NAMES[(s - q.seat + 4) % 4];
  const row = (label, v, note) => `<div class="bar"><span>${label}</span><i><u style="width:${v ?? 0}%"></u></i><em>${v === null ? "攻めなし" : v + "点"}</em></div><small>${note}</small>`;
  const rows = [...res.cands].sort((a, b) => styleScore(scores.get(b.t), mix) - styleScore(scores.get(a.t), mix) || b.ev - a.ev).map((c) => {
    const s = scores.get(c.t);
    const tags = [c.t === pick ? "あなた" : "", c.t === chosen ? "実戦" : ""].filter(Boolean);
    return `<tr class="${c.t === pick ? "chosen" : ""}"><td>${tileHtml(c.t)} ${tags.map((t) => `<span class="tag">${t}</span>`).join("")}</td>
      <td class="num"><b>${styleScore(s, mix)}</b></td><td class="num">${s.total}</td><td class="num">${s.speed}</td><td class="num">${s.value}</td><td class="num">${s.guard ?? "–"}</td>
      <td class="num">${c.shanten === 0 ? "聴牌" : c.shanten}<small>${c.ukeire}枚</small></td><td class="num">${signed(Math.round(c.ev / 10) * 10)}</td></tr>`;
  }).join("");
  const good = res.cands.filter((c) => scores.get(c.t).total >= 93).map((c) => c.t);
  const c = res.cands.find((x) => x.t === pick);
  const riichi = c.modes && c.modes.length > 1 ? `<p>聴牌の取り方：${c.modes.map((m) => `${m.mode === "riichi" ? "立直" : "ダマ"} ${signed(Math.round(m.ev / 10) * 10)}`).join(" ／ ")}（期待値）</p>` : "";
  const waits = actualWaits(ctx).map((w) => w.waits.length
    ? `<p>${who(w.seat)}の実際の待ち ${typesHtml(w.waits)}　${w.waits.includes(pick) ? "<b>あなたの牌は当たりでした</b>" : "あなたの牌は当たりではありません"}</p>`
    : `<p>${who(w.seat)}は、この時点では聴牌していませんでした</p>`).join("");
  const tips = matchTips(f);
  const tags = noteTagsOf(f);
  const notes = (pref.get("notes") || []).filter((n) => tags.includes(n.tag));
  return `<div class="verdict"><div><b class="judge">${gradeOf(mineStyle)} ${mineStyle}点</b> ${tileHtml(pick)} を選びました（実戦は ${idHtml(p.tile, game)}）</div>
      <div>採点の型：<b>${styleLabel(state.weights)}</b>／総合（期待値）は ${mine.total}点／この型なら ${tileHtml(styleBest(res, scores, mix))}</div>
      <div>総合が高いのは ${typesHtml(good)}${good.length > 1 ? "（どちらもあり）" : ""}</div>
      ${res.verdict ? `<div>押し引き：<b>${res.verdict}</b> ${res.reasons.join("／")}</div>` : ""}</div>
    ${say(pickComment(res, scores, pick, ctx.threats.length > 0))}
    <details class="card" id="styleBox" ${state.styleOpen ? "open" : ""}><summary>採点の型を変える</summary>${styleControl()}<p class="muted">型の点は、総合・速さ・打点・守りを型ごとの配分で混ぜたものです。配分はこのアプリで決めた目安です。記録と解き直しは総合の点を使います。</p></details>
    <div class="card"><h3>4つの視点</h3><div class="bars">
      ${res.verdict === "降り" ? row("総合（降り）", mine.total, "降り推奨の場面なので、安全な打牌との放銃率の差で採点") : row("総合（期待値）", mine.total, "いちばん高い打牌との期待値の差。3,000点差で0点")}
      ${row("速さ", mine.speed, "受け入れ枚数の比。向聴戻しは30点以下")}
      ${row("打点", mine.value, "打点の見込みの比")}
      ${row("守り", mine.guard, "放銃率の目安が低いほど高得点")}
    </div></div>
    <div class="card"><h3>打牌ごとの点数</h3><div class="scroll"><table><tr><th>打牌</th><th>型の点</th><th>総合</th><th>速さ</th><th>打点</th><th>守り</th><th>向聴</th><th>期待値</th></tr>${rows}</table></div>
      ${riichi}<p class="muted">点数は簡略化したモデルの推定です。迷ったら「なぜそう打つか」を自分の言葉にするほうが大事です。</p></div>
    ${waits ? `<div class="card"><h3>相手の手の答え合わせ</h3>${waits}<p class="muted">結果の良し悪しと、判断の良し悪しは別です。</p></div>` : ""}
    <div class="card"><h3>プロなどの考え方</h3>${tips.length ? `<ul class="tips">${tips.map(tipHtml).join("")}</ul>` : "<p>この局面に当てはまる項目はありません。</p>"}
      ${notes.length ? `<h3>あなたのノート</h3><ul class="tips">${notes.map((n) => `<li><span class="tag">${esc(n.tag)}</span> ${esc(n.text)}</li>`).join("")}</ul>` : ""}</div>
    <div class="controls"><button class="primary" data-drill="next">次の問題</button><button data-flag="${esc(q.logId)}|${q.kyoku}|${q.index}">局面検討で詳しく見る</button></div>`;
}

function renderPractice() {
  const box = $("practice");
  state.styleOpen = $("styleBox")?.open ?? state.styleOpen;
  if (!drillList().length) { box.innerHTML = emptyHtml("対局の記録があると、その場面が問題になります。"); return; }
  const history = pref.get("practice") || {};
  if (!state.drill.current || !state.logs.has(state.drill.current.logId) || !drillList().some((q) => q.id === state.drill.current.id)) nextProblem();
  const q = state.drill.current;
  const sum = practiceSummary(history);
  const head = `<div class="chips">${DRILL_MODES.map((m) => `<button data-mode="${m}" class="${m === state.drill.mode ? "on" : ""}">${m}</button>`).join("")}</div>
    <p class="muted">${sum.length ? "これまで：" + sum.map((s) => `${s.category} ${s.n}問・平均${Math.round(s.avg)}点`).join(" ／ ") : "解いた点数はこの端末に記録されます。"}</p>`;
  const notes = pref.get("notes") || [];
  const tail = `<details class="card"><summary>考え方ノート（${notes.length}件）</summary>
      <p class="muted">動画や本で学んだことを、自分の言葉で書いておくと、似た場面の解説に出ます。</p>
      <select id="noteTag">${NOTE_TAGS.map((t) => `<option>${t}</option>`).join("")}</select>
      <textarea id="noteText" rows="2" maxlength="300" placeholder="例：親の立直には、安い手なら早めに降りる"></textarea>
      <button data-drill="note">ノートに追加</button>
      <ul class="tips">${notes.map((n, i) => `<li><span class="tag">${esc(n.tag)}</span> ${esc(n.text)} <button data-unnote="${i}">削除</button></li>`).join("")}</ul></details>
    <details class="card"><summary>プロなどの考え方の一覧（${TIPS.length}件）</summary>
      <p class="muted">公開されている記事をこのアプリ向けに短く要約したものです。条件やルールが違うことがあるので、詳しくは出典を読んでください。</p>
      <ul class="tips">${TIPS.map(tipHtml).join("")}</ul></details>`;
  if (!q) { box.innerHTML = head + `<p>「${state.drill.mode}」の問題はありません。ほかの種類を選んでください。</p>` + tail; return; }
  const { log, kyoku, p, ctx } = drillContext(q);
  const answered = state.drill.answer !== null;
  const st = p.state;
  const pickable = (id) => (answered ? idHtml(id, log.game) : `<button class="pick" data-pick="${typeOf(id)}" aria-label="${tileName(typeOf(id))}を切る">${idHtml(id, log.game)}</button>`);
  const hand = st.hands[q.seat];
  const handHtml = `<div class="hand">${hand.filter((id) => id !== st.draw).map(pickable).join("")}${st.draw !== null && hand.includes(st.draw) ? `<span class="draw">${pickable(st.draw)}</span>` : ""}${st.melds[q.seat].map((m) => `<span class="meld">${m.tiles.map((id) => idHtml(id, log.game)).join("")}</span>`).join("")}</div>`;
  box.innerHTML = head + renderBoard(log, q.seat, kyoku, p, answered) + handHtml +
    (answered ? answerHtml(q, ctx, p, log.game) : `<p><b>何を切る？</b> 牌を押してください。<button data-drill="next">別の問題</button></p>`) + tail;
}

function answer(t) {
  const q = state.drill.current;
  const { ctx } = drillContext(q);
  const res = evaluateDiscards(ctx, { deep: true });
  const s = scoreDiscards(res, ctx.threats.length > 0).get(t);
  state.drill.answer = t;
  const history = pref.get("practice") || {};
  history[q.id] = { total: s.total, category: q.category };
  pref.set("practice", history);
  renderPractice();
  document.querySelector("#practice .verdict").scrollIntoView({ block: "start" });
}

// ---------- 設定 ----------
function renderSettings() {
  const emp = mergeEmpirical(tenhouResults().map((r) => r.empirical));
  $("rates").innerHTML = `<div class="scroll"><table><tr><th>牌の種類</th><th>使用中の目安(%)</th><th>読み込んだ牌譜での実測</th></tr>${Object.keys(DEFAULT_RATES).map((k) => {
    const [n, h] = emp[k] || [0, 0];
    return `<tr><th>${CLASS_LABEL[k]}</th><td><input type="number" min="0" max="50" step="0.5" data-rate="${k}" value="${state.rates[k]}"></td><td class="num">${n ? `${pct(h / n)}（${h}/${n}打）` : "–"}</td></tr>`;
  }).join("")}</table></div><button id="resetRates">初期値に戻す</button>`;
}

// ---------- 操作 ----------
const SCREENS = { home: "", load: "牌譜の読み込み", play: "CPUと対局", stats: "成績", report: "まるごと分析", flags: "気になる局面", practice: "練習", replay: "牌譜再生", review: "局面検討", settings: "前提と設定" };
function tab(name, push = true) {
  if (!(name in SCREENS)) name = "home";
  if (name !== "replay") stopReplay();
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== "tab-" + name;
  document.body.classList.toggle("athome", name === "home");
  $("topbar").hidden = name === "home";
  $("screenName").textContent = SCREENS[name];
  $("meBox").hidden = name === "play" || name === "settings";
  if (name === "home") renderHome();
  if (name === "report") renderReport();
  if (name === "practice") renderPractice();
  if (name === "replay") renderReplay();
  syncInGame();
  // 端末の「戻る」でも前の画面に戻れるようにする
  if (push && location.hash.slice(1) !== name) try { history.pushState(null, "", "#" + name); } catch { /* 履歴を使えない環境 */ }
  window.scrollTo(0, 0);
}

// ---------- タイトル画面 ----------
function renderHome() {
  const logs = [...state.logs.values()], cpu = logs.filter((l) => l.game.cpu).length, sample = logs.some((l) => l.sample);
  const icon = (t) => `<span class="micon">${tileHtml(t)}</span>`;
  const item = (name, t, title, note, cls = "") => `<button class="mitem ${cls}" data-tab="${name}">${icon(t)}<span><b>${title}</b><small>${note}</small></span></button>`;
  const resume = gameInProgress();
  const count = sample ? "サンプルの対局を表示中" : [logs.length - cpu ? `天鳳の牌譜 ${logs.length - cpu}戦` : "", cpu ? `CPU対局 ${cpu}戦` : ""].filter(Boolean).join("・");
  $("home").innerHTML = `<div class="title">
    <div class="hero"><div class="fan" aria-hidden="true">${[27, 4, 33, 13, 32].map((t, i) => `<i style="--i:${i - 2};--n:${i}">${tileHtml(t, { red: t === 4 || t === 13 })}</i>`).join("")}</div>
      <h1 class="logo">雀譜ラボ</h1><p class="catch">打つ。振り返る。強くなる。</p></div>
    <nav class="menu" aria-label="メニュー">
      ${item("play", 33, resume ? "対局のつづき" : "対局", resume || "CPU3人と打つ", "big gold")}
      ${item("practice", 4, "練習", "何切る・押し引き・捨て牌読み", "big")}
      <div class="mgroup"><h2>分析</h2>
        ${item("report", 8, "まるごと分析", "1戦の全場面を調べて、気になる所だけ見せる", "wide")}
        ${item("stats", 9, "成績", "数字で見る")}${item("flags", 31, "気になる局面", "見直す場面")}
        ${item("review", 22, "局面検討", "一手ずつ考える")}${item("replay", 27, "牌譜再生", "卓で見返す")}</div>
      ${item("load", 0, "牌譜の読み込み", count || "まだありません", "small")}${item("settings", 32, "設定", "前提と放銃率", "small")}
      ${logs.length ? "" : `<button class="mtry" data-sample>牌譜がなくても、サンプルで分析を試せます ▶</button>`}
    </nav></div>`;
}
const emptyHtml = (text) => `<div class="card empty"><p>${text}</p><p><button class="primary" data-tab="load">牌譜を読み込む</button> <button data-tab="play">CPUと対局する</button> <button data-sample>サンプルで試す</button></p></div>`;
function openPosition(id, kyoku, index) {
  Object.assign(state.view, { log: id, kyoku, point: 0 });
  const cur = currentPoints();
  const i = cur.points.findIndex((p) => p.index >= index);
  state.view.point = i < 0 ? cur.points.length - 1 : i;
  tab("review");
  renderReview();
  window.scrollTo(0, 0);
}

document.addEventListener("click", async (e) => {
  const el = e.target.closest("button");
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { menuSound(); state.tour = null; tab(d.tab); }
  else if (d.rp) replayMove(d.rp);
  else if (d.after === "replay") openReplay(d.id, Number(d.k || 0), -1, false);
  else if (d.scene) { const [id, k, i] = d.scene.split("|"); openScene(id, Number(k), Number(i)); }
  else if (d.tour) { const t = state.tour, f = t.list[t.at + Number(d.tour)]; if (f) openScene(t.id, f.kyoku, f.index); }
  else if (d.report) openReport(d.report);
  else if (d.after === "review") openPosition(d.id, 0, 0);
  else if (el.id === "toReplay") { const p = currentPoints().points[state.view.point]; openReplay(state.view.log, state.view.kyoku, p?.index ?? 0, p?.kind === "discard"); }
  else if (el.id === "toReview") { const d2 = replayData(); stopReplay(); openPosition(d2.log.id, state.replay.kyoku, d2.frames[state.replay.step].index); }
  else if (d.pick !== undefined) answer(Number(d.pick));
  else if (d.preset) await setWeights({ ...Object.fromEntries(Object.keys(STYLES).map((n) => [n, n === d.preset ? 10 : 0])), lean: state.weights.lean || 0 });
  else if (d.mode) { Object.assign(state.drill, { mode: d.mode, current: null }); renderPractice(); }
  else if (d.drill === "next") { nextProblem(); renderPractice(); window.scrollTo(0, 0); }
  else if (d.drill === "note") {
    const text = $("noteText").value.trim();
    if (!text) return;
    pref.set("notes", [...(pref.get("notes") || []), { tag: $("noteTag").value, text }]);
    renderPractice();
  } else if (d.unnote !== undefined) {
    pref.set("notes", (pref.get("notes") || []).filter((_, i) => i !== Number(d.unnote)));
    renderPractice();
  }
  else if (el.id === "download") download();
  else if (d.sample !== undefined) {
    for (const s of SAMPLE_GAMES) addLog(s.xml, { id: s.id, seat: 0 }, true);
    await refresh();
    tab("stats");
  } else if (d.paste !== undefined) {
    const ref = state.pending[Number(d.paste)];
    const text = document.querySelector(`textarea[data-i="${d.paste}"]`).value.trim();
    try { addLog(text, ref); dropSample(); message("取り込みました。"); await refresh(); }
    catch (err) { message(err.message); }
  } else if (d.del) {
    state.logs.delete(d.del);
    if (db) store().delete(d.del);
    await refresh();
  } else if (d.open) openPosition(d.open, 0, 0);
  else if (d.flag) { state.tour = null; const [id, k, i] = d.flag.split("|"); openPosition(id, Number(k), Number(i)); }
  else if (d.level) { state.view.level = d.level; state.view.flagLimit = 100; renderStats(); renderFlags(); }
  else if (d.kind) { state.view.flagKind = d.kind; state.view.flagLimit = 100; renderFlags(); }
  else if (el.id === "more") { state.view.flagLimit += 100; renderFlags(); }
  else if (d.step) { state.view.point += Number(d.step); renderReview(); }
  else if (el.id === "resetRates") { state.rates = { ...DEFAULT_RATES }; pref.set("rates", state.rates); await refresh(); }
  else if (el.id === "csv") {
    const text = csvText();
    const box = $("csvbox");
    box.hidden = false;
    box.value = text;
    box.select();
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" }));
      a.download = "mahjong-lab.csv";
      a.click();
    } catch { /* 保存できない環境では欄からコピー */ }
  }
});
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.id === "files") { await addFiles(el.files); el.value = ""; }
  else if (el.id === "me") { state.me = el.value; pref.set("me", state.me); await refresh(); }
  else if (el.id === "selLog") { Object.assign(state.view, { log: el.value, kyoku: 0, point: 0 }); renderReview(); }
  else if (el.id === "selKyoku") { state.view.kyoku = Number(el.value); state.view.point = 0; renderReview(); }
  else if (el.id === "reveal") { state.view.reveal = el.checked; renderReview(); }
  else if (el.id === "rLog") { stopReplay(); Object.assign(state.replay, { log: el.value, kyoku: 0, step: 0, seat: null }); renderReplay(); }
  else if (el.id === "rKyoku") { stopReplay(); Object.assign(state.replay, { kyoku: Number(el.value), step: 0 }); renderReplay(); }
  else if (el.id === "rSeat") { state.replay.seat = Number(el.value); drawReplay(); }
  else if (el.id === "selReport") { state.report = el.value; renderReport(); window.scrollTo(0, 0); }
  else if (el.id === "rOpen") { state.replay.open = el.checked; drawReplay(); }
  else if (el.id === "rWall") { state.replay.wall = el.checked; drawReplay(); }
  else if (el.id === "rSpeed") { state.replay.speed = Number(el.value); if (state.replay.timer) { stopReplay(); replayMove("play"); } }
  else if (el.dataset.weight) await setWeights({ ...state.weights, [el.dataset.weight]: Number(el.value) });
  else if (el.dataset.rate) { state.rates[el.dataset.rate] = Number(el.value) || 0; pref.set("rates", state.rates); await refresh(); }
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "rslider") return;
  stopReplay();
  state.replay.step = Number(e.target.value);
  drawReplay();
});
document.addEventListener("click", (e) => {
  const table = e.target.closest("#rtable svg.table");
  if (!table) return;
  const box = table.getBoundingClientRect();
  replayMove(e.clientX - box.left > box.width / 2 ? "next" : "prev");
});
document.addEventListener("keydown", (e) => {
  if (!$("tab-replay").hidden && !e.target.matches("input,select,textarea") && state.logs.size) {
    const how = { ArrowLeft: "prev", ArrowRight: "next", ArrowUp: "prevj", ArrowDown: "nextj", " ": "play" }[e.key];
    if (how) { e.preventDefault(); replayMove(how); }
  }
  if ($("tab-review").hidden || e.target.matches("input,select,textarea")) return;
  if (e.key === "ArrowLeft") { state.view.point--; renderReview(); }
  if (e.key === "ArrowRight") { state.view.point++; renderReview(); }
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });

(async () => {
  document.body.insertAdjacentHTML("afterbegin", TILE_SPRITE);
  setupPlay({ pref, esc, tileHtml, idHtml, myName: () => state.me || "あなた", save: savePlayed, summary: playSummary });
  state.me = pref.get("me") || "";
  state.rates = { ...DEFAULT_RATES, ...(pref.get("rates") || {}) };
  state.weights = { ...DEFAULT_WEIGHTS, ...(pref.get("weights") || {}) };
  await openDb();
  for (const l of await loadSaved()) {
    try { state.logs.set(l.id, { ...l, game: parseMjlog(l.xml, l.id), sample: false }); } catch { /* 壊れた保存データは無視 */ }
  }
  $("dl").hidden = !["localhost", "127.0.0.1"].includes(location.hostname);
  addEventListener("popstate", () => tab(location.hash.slice(1), false));
  tab(location.hash.slice(1), false);
  await refresh();
})();
