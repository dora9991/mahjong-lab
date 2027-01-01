// 対局の画面。進行は game.js、相手の判断は ai.js
import { playGame, makeRng } from "./game.js";
import { aiTurn, aiReact, STRENGTHS, AI_STYLES } from "./ai.js";
import { tableSvg, resultHtml, isDoraId, joinedTile } from "./table.js";
import { roundName } from "./situation.js";
import { fxUnlock, fxSound, fxCutIn, fxBurst, fxShake, fxRank } from "./fx.js";

const PLAY_SEATS = ["下家", "対面", "上家"];
const PLAY_SPEEDS = [["ゆっくり", 900], ["ふつう", 500], ["はやい", 200], ["待たない", 0]];
const CALL_SHOUT = { chi: "チー", pon: "ポン", daiminkan: "カン", ankan: "カン", kakan: "カン" };

let playHooks = null;
let playing = null; // 進行中の対局
let playCfg = null;

export function setupPlay(hooks) {
  playHooks = hooks;
  const saved = hooks.pref.get("play") || {};
  playCfg = {
    hanchan: false, speed: 500, fx: true, sound: true, autoWin: false, noCall: false, tsumogiri: false,
    twice: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
    ...saved,
    cpus: saved.cpus || [{ strength: 1, style: "バランス型" }, { strength: 1, style: "面前型" }, { strength: 1, style: "鳴き型" }],
  };
  document.addEventListener("click", onPlayClick);
  document.addEventListener("change", onPlayChange);
  // touch-action が効かない場面への備え：連打を「2回タップで拡大」と受け取らせない
  document.addEventListener("dblclick", (e) => { if (e.target.closest(".arena, .tablebox, button")) e.preventDefault(); }, { passive: false });
  renderPlay();
}

const el = (id) => document.getElementById(id);
/** 横長の画面では、牌山も並べる */
export const roomy = () => matchMedia("(min-width:761px),(orientation:landscape)").matches;
const savePlayCfg = () => playHooks.pref.set("play", playCfg);
const options = (list, value) => list.map(([label, v]) => `<option value="${v}" ${String(v) === String(value) ? "selected" : ""}>${label}</option>`).join("");

function setupHtml() {
  const rows = playCfg.cpus.map((c, i) => `<tr><th>${PLAY_SEATS[i]}</th>
    <td><select data-cpu="${i}" data-key="strength" aria-label="${PLAY_SEATS[i]}の強さ">${options(STRENGTHS.map((n, v) => [n, v]), c.strength)}</select></td>
    <td><select data-cpu="${i}" data-key="style" aria-label="${PLAY_SEATS[i]}の打ち方">${options(AI_STYLES.map((n) => [n, n]), c.style)}</select></td></tr>`).join("");
  return `<div class="card"><h2>CPUと対局する</h2>
    <p><label>長さ <select data-opt="hanchan">${options([["東風戦", false], ["東南戦", true]], playCfg.hanchan)}</select></label>
      <label>進む速さ <select data-opt="speed">${options(PLAY_SPEEDS, playCfg.speed)}</select></label>
      <label><input type="checkbox" data-opt="fx" ${playCfg.fx ? "checked" : ""}> 演出</label>
      <label><input type="checkbox" data-opt="sound" ${playCfg.sound ? "checked" : ""}> 効果音</label></p>
    <table><tr><th>相手</th><th>強さ</th><th>打ち方</th></tr>${rows}</table>
    <p><button class="primary" data-play="start">対局を始める</button></p>
    <p class="muted">四人麻雀・喰いタンあり・赤ドラ3枚。終わった対局は自動で保存され、成績では天鳳の対局と分けて「対CPU」に集計します。CPU同士の対戦では上級・中級・初級の順に強く、初級との差は大きく、上級と中級の差は小さめです。天鳳の段位とは対応しません。CPUは自分の手牌と公開されている情報だけを見て打ちます。包（パオ）の支払いには対応していません。</p></div>`;
}

/** 対局中は、卓だけの画面にする */
export function syncInGame() {
  document.body.classList.toggle("ingame", !!playing && playing.phase !== "over" && !el("tab-play").hidden);
}
/** 途中の対局があれば、その局の名前 */
export const gameInProgress = () => (playing?.kyoku && playing.phase !== "over" ? `${roundName(playing.kyoku.round)} ${playing.kyoku.honba}本場から` : "");
export function menuSound() {
  if (!playCfg?.sound) return;
  fxUnlock();
  fxSound("tile");
}

export function renderPlay() {
  const box = el("play");
  syncInGame();
  if (!playing) { box.innerHTML = `<div class="battle lobby">${setupHtml()}</div>`; return; }
  if (playing.phase === "over") return;
  if (!el("ptable")) {
    box.innerHTML = `<div class="battle arena"><div class="pbar"><button data-tab="home">◀ メニュー</button><span id="pstatus"></span><button data-play="quit">中断する</button></div>
      <div class="tabletop"><div class="stage"><div class="tablebox" id="ptable"></div><div class="fx" id="pfx" aria-hidden="true"></div></div>
        <div class="phand" id="phand"></div></div>
      <div class="pdeck"><div class="pactions" id="pactions"></div>
      <div class="pcut" id="pcut"></div>
      <div class="ptoggles">${[["autoWin", "自動で和了"], ["noCall", "鳴かない"], ["tsumogiri", "自動でツモ切り"], ["twice", "2回押して切る"], ["fx", "演出"], ["sound", "効果音"]]
        .map(([k, n]) => `<label><input type="checkbox" data-opt="${k}" ${playCfg[k] ? "checked" : ""}> ${n}</label>`).join("")}</div></div></div>`;
  }
  drawTable();
  drawActions();
  drawHand();
}

function drawTable() {
  const { y, game, kyoku, st, phase } = playing;
  if (!st) return;
  const open = new Set();
  if (phase === "kyokuEnd") {
    for (const a of kyoku.agari) open.add(a.who);
    kyoku.ryuukyoku?.hands.forEach((h, i) => h && open.add(i));
  }
  const actor = y.type === "show" ? y.seat : y.type === "turn" ? y.seat : y.type === "react" ? y.from : null;
  const fresh = playCfg.fx && y.type === "show" && (y.what === "discard" || y.what === "riichi") ? y.seat : null;
  el("ptable").innerHTML = tableSvg(game, kyoku, st, 0, { open, hideOwn: true, actor, fresh, wall: roomy() }) +
    (phase === "kyokuEnd" ? resultPanel() : "");
  el("ptable").parentElement.classList.toggle("tense", phase === "play" && st.riichi.some(Boolean));
  el("pstatus").textContent = `${roundName(kyoku.round)} ${kyoku.honba}本場　残り${st.wall}枚`;
}
function resultPanel() {
  const { game, kyoku } = playing;
  const rank = kyoku.agari.map(fxRank).find(Boolean);
  return `<div class="result${playCfg.fx ? " reveal" : ""}">${rank ? `<p class="rankname">${rank}</p>` : ""}${resultHtml(game, kyoku)}<p><button class="primary" data-play="next">${playing.final ? "終局へ" : "次の局へ"}</button> <button data-play="peek">卓を見る</button></p></div>`;
}

// ---------- 演出と音 ----------
const sound = (name) => playCfg.sound && !el("tab-play").hidden && fxSound(name);
function showEffect(y) {
  const box = el("pfx");
  if (y.what === "discard") return sound("tile");
  if (y.what !== "call" && y.what !== "riichi") return;
  const last = [...playing.kyoku.events].reverse().find((e) => e.type === "call");
  const kind = y.what === "riichi" ? "riichi" : last.meld.type;
  const word = y.what === "riichi" ? "立直" : CALL_SHOUT[kind];
  sound(y.what === "riichi" ? "riichi" : "call");
  if (!playCfg.fx) return;
  fxCutIn(box, { kind: y.what === "riichi" ? "riichi" : word === "カン" ? "kan" : kind, text: word, sub: playHooks.esc(playing.game.names[y.seat]), rel: y.seat, life: y.what === "riichi" ? 1500 : 900 });
  if (y.what === "riichi") { fxShake(box.parentElement); fxBurst(box, 24); }
}
function endEffect() {
  const { kyoku, game } = playing;
  const win = kyoku.agari[0];
  if (!win) {
    sound("draw");
    if (playCfg.fx) fxCutIn(el("pfx"), { kind: "draw", text: "流局", life: 1100 });
    return;
  }
  const rank = kyoku.agari.map(fxRank).find(Boolean);
  sound(rank ? "big" : "win");
  if (!playCfg.fx) return;
  const word = win.who === win.from ? "ツモ" : "ロン";
  fxCutIn(el("pfx"), { kind: win.who === 0 ? "mywin" : "win", text: word, sub: `${rank ? rank + "　" : ""}${kyoku.agari.map((a) => playHooks.esc(game.names[a.who])).join("・")}`, rel: win.who, life: 1400 });
  fxShake(el("pfx").parentElement);
  fxBurst(el("pfx"), rank ? 90 : 45);
}

// 自分が今えらべること
const myTurn = () => playing?.phase === "play" && playing.y.type === "turn" && playing.y.seat === 0 && playing.waiting;
const myReact = () => playing?.phase === "play" && playing.y.type === "react" && playing.waiting;

function drawActions() {
  const box = el("pactions");
  const b = (act, label, cls = "") => `<button data-play="${act}" class="${cls} a-${act.split(":")[0]}">${label}</button>`;
  const tiles = (ts) => ts.map((t) => playHooks.tileHtml(t)).join("");
  let html = "";
  if (myTurn()) {
    const y = playing.y;
    if (y.tsumo) html += b("tsumo", "ツモ", "primary");
    if (y.riichiTiles.length) html += b("riichi", playing.riichi ? "リーチをやめる" : "リーチ", playing.riichi ? "" : "primary");
    html += y.ankan.map((t) => b("ankan:" + t, `暗カン ${tiles([t])}`)).join("");
    html += y.kakan.map((t) => b("kakan:" + t, `加カン ${tiles([t])}`)).join("");
    if (y.kyushu) html += b("kyushu", "九種九牌で流す");
    if (playing.riichi) html += "<span>切る牌を選んでください</span>";
  } else if (myReact()) {
    const o = playing.y.offers[0];
    if (o.ron) html += b("ron", "ロン", "primary");
    if (o.pon) html += b("pon", "ポン");
    if (o.kan) html += b("daiminkan", "カン");
    html += (o.chi || []).map((c) => b("chi:" + c.t, `チー ${tiles(c.use.map((id) => id >> 2))}`)).join("");
    html += b("pass", "パス");
  } else if (playing.phase === "kyokuEnd") html = b("next", playing.final ? "終局へ" : "次の局へ", "primary") + b("peek", "卓／結果");
  if (playing.furiten && playing.phase === "play") html += `<span class="tag">フリテン</span>`;
  box.innerHTML = html;
  el("phand").classList.toggle("myturn", !!myTurn());
}

/** 手牌を並び順に。引いた牌は右端 */
function handOrder() {
  const { st } = playing, hand = st.hands[0];
  const drawn = st.draw !== null && hand.includes(st.draw) ? st.draw : null;
  return { drawn, ids: [...hand.filter((id) => id !== drawn), ...(drawn !== null ? [drawn] : [])] };
}
/** いま切れる牌（並び順） */
const cuttable = () => (myTurn() ? handOrder().ids.filter((id) => (playing.riichi ? playing.y.riichiTiles : playing.y.discardable).includes(id)) : []);

function drawHand() {
  const { st } = playing;
  if (!st) return;
  const { drawn, ids } = handOrder(), usable = cuttable(), mine = myTurn();
  // 下のボタンで切る牌。はじめは引いた牌（なければ右端）
  if (!usable.includes(playing.aim)) playing.aim = usable.at(-1) ?? null;
  el("phand").innerHTML = ids.map((id) => `<button class="ptile${id === drawn ? " drawn" : ""}${playing.aim === id ? " aim" : ""}${playing.selected === id ? " sel" : ""}${mine && !usable.includes(id) ? " off" : ""}${isDoraId(id, st, playing.game) ? " dora" : ""}" data-tile="${id}" ${usable.includes(id) ? "" : 'aria-disabled="true"'}>${joinedTile(id, playing.game)}</button>`).join("");
  const at = usable.indexOf(playing.aim), off = (no) => (no ? " disabled" : "");
  el("pcut").innerHTML = `<button data-play="left" aria-label="左の牌を選ぶ"${off(at <= 0)}>◀</button>
    <button data-play="cut" class="a-cut"${off(at < 0)}>${at < 0 ? "" : playHooks.idHtml(playing.aim, playing.game)}<span>${playing.riichi ? "切って立直" : "捨てる"}</span></button>
    <button data-play="right" aria-label="右の牌を選ぶ"${off(at < 0 || at === usable.length - 1)}>▶</button>
    <button data-play="drop" class="a-drop"${off(drawn === null || !usable.includes(drawn))}>ツモ切り</button>`;
}

// ---------- 進行 ----------
function startGame() {
  fxUnlock();
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const id = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}cpu-${seed.toString(36)}`;
  const names = [playHooks.myName(), ...playCfg.cpus.map((c, i) => `${PLAY_SEATS[i]}:${STRENGTHS[c.strength]}${c.style.slice(0, -1)}`)];
  const record = {};
  playing = {
    id, record, rnd: makeRng(seed + 1), cpus: playCfg.cpus.map((c) => ({ ...c })),
    gen: playGame({ hanchan: playCfg.hanchan, rnd: makeRng(seed), names, record }),
    phase: "play", final: null, shown: null, y: null, game: null, kyoku: null, st: null, waiting: false, selected: null, aim: null, turnAt: 0, riichi: false, furiten: false, timer: null,
  };
  playing.game = { aka: true };
  el("play").innerHTML = "";
  advance();
  el("play").scrollIntoView();
}

function advance(input) {
  const g = playing;
  if (!g) return;
  clearTimeout(g.timer);
  g.waiting = false;
  g.selected = null;
  g.aim = null;
  g.riichi = false;
  const { value, done } = g.gen.next(input);
  if (done) return finishGame(value);
  handle(value);
}
const later = (ms, input) => {
  const g = playing;
  g.timer = setTimeout(() => { if (playing === g) advance(input); }, ms);
};

function handle(y) {
  const g = playing;
  g.y = y;
  if (y.view.st) Object.assign(g, { game: y.view.game, kyoku: y.view.kyoku, st: y.view.st, furiten: !!y.view.furiten });
  const speed = playCfg.speed;
  // 新しい局の始まり
  if (y.view.st && g.shown !== g.kyoku) {
    g.shown = g.kyoku;
    renderPlay();
    sound("start");
    if (playCfg.fx) fxCutIn(el("pfx"), { kind: "kyoku", text: `${roundName(g.kyoku.round)}`, sub: `${g.kyoku.honba}本場`, life: 1000 });
  }
  if (y.type === "show") {
    g.phase = "play";
    renderPlay();
    showEffect(y);
    later(y.what === "draw" ? (y.seat === 0 ? 0 : speed * 0.5) : y.what === "discard" ? speed : Math.max(speed, playCfg.fx ? 800 : 500));
  } else if (y.type === "turn") {
    if (y.seat !== 0) return later(0, aiTurn(y.view, y, g.cpus[y.seat - 1], g.rnd));
    if (playCfg.autoWin && y.tsumo) return later(200, { type: "tsumo" });
    const nothing = !y.tsumo && !y.ankan.length && !y.kakan.length && !y.riichiTiles.length && !y.kyushu;
    if (playCfg.tsumogiri && nothing && y.drawn !== null && y.discardable.includes(y.drawn)) return later(speed, { type: "discard", tile: y.drawn });
    g.waiting = true;
    g.turnAt = Date.now();
    renderPlay();
    sound("turn");
  } else if (y.type === "react") {
    const picks = {};
    for (const [q, o] of Object.entries(y.offers)) {
      if (q !== "0") picks[q] = aiReact(y.view, Number(q), o, y.tile, y.from, g.cpus[q - 1], g.rnd);
    }
    g.picks = picks;
    const mine = y.offers[0];
    if (!mine) return later(0, picks);
    if (mine.ron && playCfg.autoWin) return later(200, { ...picks, 0: { type: "ron" } });
    if (playCfg.noCall && !mine.ron) return later(0, picks);
    g.waiting = true;
    renderPlay();
  } else {
    g.phase = "kyokuEnd";
    renderPlay();
    endEffect();
  }
}

// 最後の局の結果を卓で見せてから、順位の画面へ
function finishGame(result) {
  const g = playing;
  g.final = result;
  g.phase = "kyokuEnd";
  g.y = { type: "end" };
  g.saved = playHooks.save(result.xml, g.id); // 画面を閉じても残るように、ここで保存する
  renderPlay();
  endEffect();
}
async function showStandings() {
  const g = playing;
  const result = g.final;
  g.phase = "over";
  syncInGame();
  const rank = [0, 1, 2, 3].sort((a, b) => result.scores[b] - result.scores[a] || a - b);
  const mine = rank.indexOf(0) + 1;
  const standings = `<table>${rank.map((q, i) => `<tr class="${q === 0 ? "chosen" : ""}"><th>${i + 1}位</th><td>${playHooks.esc(result.game.names[q])}${q === 0 ? "（あなた）" : ""}</td><td class="num">${result.scores[q].toLocaleString("ja-JP")}</td></tr>`).join("")}</table>`;
  el("play").innerHTML = `<div class="battle lobby over"><div class="fx" id="pfx" aria-hidden="true"></div>
    <div class="card finish place${mine}"><h2>終局　あなたは${mine}位</h2><p class="bigplace">${mine}<small>位</small></p>${standings}</div>
    <div id="psummary"><p>振り返りを作っています…</p></div>
    <p><button class="primary" data-play="again">同じ相手ともう一度</button> <button data-play="setup">設定に戻る</button></p></div>`;
  el("play").scrollIntoView();
  if (mine === 1) {
    sound("big");
    if (playCfg.fx) fxBurst(el("pfx"), 90);
  }
  await g.saved;
  if (playing === g && el("psummary")) el("psummary").innerHTML = playHooks.summary(g.id);
}

async function quitGame() {
  const g = playing;
  const xml = g.record.xml?.();
  if (!confirm(xml ? "対局を中断します。終わった局までは保存します。" : "対局を中断します。まだ終わった局がないので、保存はしません。")) return;
  clearTimeout(g.timer);
  playing = null;
  renderPlay();
  if (xml) await playHooks.save(xml, g.id);
}

function onPlayClick(e) {
  const tileButton = e.target.closest("[data-tile]");
  if (tileButton && myTurn()) {
    const id = Number(tileButton.dataset.tile);
    if (!cuttable().includes(id)) return;
    if (playCfg.twice && playing.selected !== id) { playing.selected = playing.aim = id; drawHand(); return; }
    return advance({ type: "discard", tile: id, riichi: playing.riichi });
  }
  const button = e.target.closest("[data-play]");
  if (!button) return;
  const [act, arg] = button.dataset.play.split(":");
  if (act === "start" || act === "again") return startGame();
  if (act === "setup") { playing = null; return renderPlay(); }
  if (!playing) return;
  if (act === "quit") return playing.final ? showStandings() : quitGame();
  if (act === "peek") {
    const box = el("ptable").querySelector(".result");
    if (box) box.hidden = !box.hidden;
    return;
  }
  if (act === "next" && playing.phase === "kyokuEnd") return playing.final ? showStandings() : advance();
  if (myTurn()) {
    if (act === "tsumo") return advance({ type: "tsumo" });
    if (act === "kyushu") return advance({ type: "kyushu" });
    if (act === "ankan" || act === "kakan") return advance({ type: act, t: Number(arg) });
    if (act === "left" || act === "right") {
      const list = cuttable(), next = list[list.indexOf(playing.aim) + (act === "left" ? -1 : 1)];
      if (next !== undefined) { playing.aim = next; playing.selected = null; drawHand(); el("pcut").querySelector(`[data-play="${act}"]`)?.focus(); }
      return;
    }
    if (act === "cut" || act === "drop") {
      // 前の番の連打で、引いたばかりの牌を切らない
      if (Date.now() - playing.turnAt < 250) return;
      const tile = act === "cut" ? playing.aim : handOrder().drawn;
      if (cuttable().includes(tile)) advance({ type: "discard", tile, riichi: playing.riichi });
      return;
    }
    if (act === "riichi") { playing.riichi = !playing.riichi; playing.selected = null; drawActions(); drawHand(); }
  } else if (myReact()) {
    const mine = act === "pass" ? null : act === "chi" ? { type: "chi", t: Number(arg) } : { type: act };
    advance({ ...playing.picks, 0: mine });
  }
}

function onPlayChange(e) {
  const t = e.target;
  if (t.dataset.cpu !== undefined) {
    playCfg.cpus[t.dataset.cpu][t.dataset.key] = t.dataset.key === "strength" ? Number(t.value) : t.value;
    savePlayCfg();
  } else if (t.dataset.opt) {
    const k = t.dataset.opt;
    playCfg[k] = t.type === "checkbox" ? t.checked : k === "speed" ? Number(t.value) : t.value === "true";
    savePlayCfg();
    if (k === "sound" && t.checked) fxUnlock();
  }
}

