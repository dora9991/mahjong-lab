// 天鳳の牌譜ビューアに近い配置の卓。牌も卓も、このファイルで描く（外部の画像は使わない）
import { typeOf, isRedId, tileName, doraOf } from "./tiles.js";
import { initState, applyEvent, snapshot } from "./replay.js";
import { roundName } from "./situation.js";
import { YAKU_NAMES } from "./analyze.js";
import { setTilt, project, seatXY, onPlane, solidTile, ghostTile, solidStick, stackScene, TILE_RATIO } from "./scene.js";

// ---------- 牌の絵（30×42） ----------
const INK_BLUE = "#1f4fa8", INK_GREEN = "#17743a", INK_RED = "#c0202c", INK_BLACK = "#16161a";
const MAN_KANJI = "一二三四五六七八九";
const PIN_POS = [
  [[15, 21, 10]],
  [[15, 11, 6.5], [15, 31, 6.5]],
  [[8, 9, 5], [15, 21, 5], [22, 33, 5]],
  [[9, 11, 5], [21, 11, 5], [9, 31, 5], [21, 31, 5]],
  [[8, 9, 4.6], [22, 9, 4.6], [15, 21, 4.6], [8, 33, 4.6], [22, 33, 4.6]],
  [[9, 9, 4.5], [21, 9, 4.5], [9, 23, 4.5], [21, 23, 4.5], [9, 34, 4.5], [21, 34, 4.5]],
  [[7, 6, 3.6], [15, 10, 3.6], [23, 14, 3.6], [9, 26, 3.8], [21, 26, 3.8], [9, 35, 3.8], [21, 35, 3.8]],
  [[9, 7, 4], [21, 7, 4], [9, 16.5, 4], [21, 16.5, 4], [9, 26, 4], [21, 26, 4], [9, 35.5, 4], [21, 35.5, 4]],
  [[7, 9, 3.7], [15, 9, 3.7], [23, 9, 3.7], [7, 21, 3.7], [15, 21, 3.7], [23, 21, 3.7], [7, 33, 3.7], [15, 33, 3.7], [23, 33, 3.7]],
];
const PIN_RED = [[0], [], [1], [], [2], [2, 3, 4, 5], [3, 4, 5, 6], [], [3, 4, 5]];
const SOU_POS = [
  [],
  [[15, 12, 13], [15, 30, 13]],
  [[15, 12, 13], [9, 30, 13], [21, 30, 13]],
  [[9, 12, 13], [21, 12, 13], [9, 30, 13], [21, 30, 13]],
  [[8, 12, 13], [22, 12, 13], [15, 21, 13], [8, 30, 13], [22, 30, 13]],
  [[7.5, 12, 13], [15, 12, 13], [22.5, 12, 13], [7.5, 30, 13], [15, 30, 13], [22.5, 30, 13]],
  [[15, 8, 9], [7.5, 21, 10], [15, 21, 10], [22.5, 21, 10], [7.5, 34, 10], [15, 34, 10], [22.5, 34, 10]],
  [[6, 12, 13], [12, 12, 13], [18, 12, 13], [24, 12, 13], [6, 30, 13], [12, 30, 13], [18, 30, 13], [24, 30, 13]],
  [[7.5, 9, 10], [15, 9, 10], [22.5, 9, 10], [7.5, 21, 10], [15, 21, 10], [22.5, 21, 10], [7.5, 33, 10], [15, 33, 10], [22.5, 33, 10]],
];
const SOU_RED = [[], [], [], [], [2], [], [0], [], [1, 4, 7]];

const word = (s, x, y, size, color) => `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="middle" font-weight="700" font-family="'Hiragino Mincho ProN','Yu Mincho',serif">${s}</text>`;
function faceArt(t, red) {
  if (t >= 27) {
    if (t === 31) return `<rect x="6" y="7" width="18" height="28" rx="2" fill="none" stroke="${INK_BLUE}" stroke-width="2"/>`;
    return word(tileName(t), 15, 29, 22, t === 32 ? INK_GREEN : t === 33 ? INK_RED : INK_BLACK);
  }
  const n = t % 9;
  if (t < 9) return word(MAN_KANJI[n], 15, 19, 17, red ? INK_RED : INK_BLACK) + word("萬", 15, 37, 16, INK_RED);
  if (t < 18) {
    return PIN_POS[n].map(([x, y, r], i) => {
      const c = red || PIN_RED[n].includes(i) ? INK_RED : n === 0 ? INK_GREEN : INK_BLUE;
      return `<circle cx="${x}" cy="${y}" r="${r - 0.8}" fill="none" stroke="${c}" stroke-width="1.7"/><circle cx="${x}" cy="${y}" r="${r / 3.2}" fill="${c}"/>`;
    }).join("");
  }
  if (n === 0) {
    return `<ellipse cx="15" cy="23" rx="6" ry="10" fill="${INK_GREEN}"/><circle cx="15" cy="10" r="4.5" fill="${INK_RED}"/><path d="M15 31 L7 39 M15 31 L15 40 M15 31 L23 39" stroke="${INK_GREEN}" stroke-width="2.4" fill="none"/>`;
  }
  return SOU_POS[n].map(([x, y, h], i) => {
    const c = red || SOU_RED[n].includes(i) ? INK_RED : INK_GREEN;
    return `<rect x="${x - 2}" y="${y - h / 2}" width="4" height="${h - 1}" rx="2" fill="${c}"/><rect x="${x - 2.6}" y="${y - 0.9}" width="5.2" height="1.6" fill="${c}"/>`;
  }).join("");
}
// ta*=絵だけ（立体の牌に貼る） tf*=牌の形つき（画面の部品に使う）
const FACES = [...Array.from({ length: 34 }, (_, t) => [String(t), t, false]), ...[4, 13, 22].map((t) => ["r" + t, t, true])];
export const TILE_SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="gFace" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.7" stop-color="#f8f4e6"/><stop offset="1" stop-color="#e4dcc2"/></linearGradient>
<linearGradient id="gPanel" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#f4f6f8"/><stop offset="0.6" stop-color="#d3d8de"/><stop offset="1" stop-color="#aab1bb"/></linearGradient>
${FACES.map(([k, t, red]) => `<g id="ta${k}">${faceArt(t, red)}</g>`).join("")}</defs>${
  FACES.map(([k, , red]) => `<symbol id="tf${k}" viewBox="0 0 30 42"><rect x="0.5" y="0.5" width="29" height="41" rx="3.5" fill="#b3a57c"/><rect x="0.5" y="0.5" width="29" height="39" rx="3.5" fill="${red ? "#fff0ec" : "url(#gFace)"}" stroke="#8d876f" stroke-width="0.8"/><use href="#ta${k}"/></symbol>`).join("")
}</svg>`;
export const faceId = (t, red) => "#tf" + (red ? "r" : "") + t;

// ---------- 卓 ----------
const WINDS = "東南西北";
const escSvg = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const RIVER_W = 36, MELD_W = 31, HAND_W = 32, WALL_W = 26;
const DORA_TINT = "#ffd9a6", MINE_TINT = "#c4efb4";
/** 赤と、表示牌から分かるドラ */
export const isDoraId = (id, st, game) => isRedId(id, game.aka) || st.doraInd.some((i) => doraOf(i >> 2) === id >> 2);

/** 手元に並べる牌。角を丸めず、隣とぴったり付くようにする */
export function joinedTile(id, game) {
  const t = typeOf(id), red = isRedId(id, game.aka), label = (red ? "赤" : "") + tileName(t);
  return `<svg class="tile" viewBox="0 0 30 42" role="img" aria-label="${label}"><title>${label}</title><rect width="30" height="42" fill="${red ? "#fff0ec" : "url(#gFace)"}"/><path d="M0 0V42M30 0V42" stroke="#8d8468" stroke-width=".9"/><use href="#ta${red ? "r" : ""}${t}"/></svg>`;
}

/** 牌の絵・色・名前 */
function lookOf(id, st, game) {
  const t = typeOf(id), red = isRedId(id, game.aka);
  return { art: "#ta" + (red ? "r" : "") + t, tint: isDoraId(id, st, game) ? DORA_TINT : null, name: tileName(t) };
}

function riverTiles(items, ghosts, st, q, rel, game, last, fresh) {
  const w = RIVER_W, h = w * TILE_RATIO, river = st.rivers[q];
  let x = 340 - 3 * w, row = 0, col = 0, pending = false;
  river.forEach((d, i) => {
    if (col === 6 && row < 2) { row++; col = 0; x = 340 - 3 * w; }
    // 立直宣言牌が鳴かれたときは、次の牌を横にする
    const side = d.riichi || pending;
    pending = side && d.called;
    const newest = i === river.length - 1;
    const spec = { rel, x, y: 455 + row * h + (side ? h - w : 0), w, side, ...lookOf(d.tile, st, game) };
    if (d.called) ghosts.push(ghostTile(spec));
    else items.push(solidTile({ ...spec, dim: d.tsumogiri, mark: newest && last === d.tile, cls: fresh && newest ? "drop" : "" }));
    x += side ? h : w;
    col++;
  });
}

/** 鳴いた牌。右端から順に置き、鳴いた相手の方向の牌を横にする */
function meldTiles(items, st, q, rel, game, push) {
  const w = MELD_W, h = w * TILE_RATIO, bottom = 674 + push;
  let right = 676;
  for (const m of st.melds[q]) {
    let parts;
    if (m.type === "ankan") {
      const face = [...m.tiles].sort((a, b) => isRedId(b, game.aka) - isRedId(a, game.aka));
      parts = [{ id: null }, { id: face[0] }, { id: face[1] }, { id: null }];
    } else {
      const from = (m.from - q + 4) % 4; // 3=上家 2=対面 1=下家
      parts = m.tiles.filter((x) => x !== m.called && x !== m.added).map((id) => ({ id }));
      const at = from === 3 ? 0 : from === 2 ? 1 : parts.length;
      parts.splice(at, 0, { id: m.called, side: true, added: m.added });
    }
    let x = right - parts.reduce((s, p) => s + (p.side ? h : w), 0);
    right = x - 6;
    for (const p of parts) {
      const look = p.id === null ? { pose: "down", name: "?" } : lookOf(p.id, st, game);
      items.push(solidTile({ rel, x, y: bottom - (p.side ? w : h), w, side: p.side, ...look }));
      if (p.added !== undefined) items.push(solidTile({ rel, x, y: bottom - 2 * w, w, side: true, ...lookOf(p.added, st, game) }));
      x += p.side ? h : w;
    }
  }
}

function handTiles(items, st, q, rel, game, open, push) {
  const hand = st.hands[q], w = HAND_W;
  const drawn = st.draw !== null && hand.includes(st.draw) ? st.draw : null;
  const ids = [...hand.filter((id) => id !== drawn), ...(drawn !== null ? [drawn] : [])];
  ids.forEach((id, i) => {
    const x = 84 + i * w + (id === drawn ? 10 : 0);
    items.push(solidTile(open ? { rel, x, y: 630 + push, w, ...lookOf(id, st, game) } : { rel, x, y: 640 + push, w, pose: "stand", name: "?" }));
  });
}

/** 自分の手牌は、こちらを向けて大きく並べる */
function ownHand(st, q, game, bottom) {
  const hand = st.hands[q], w = 48, h = 66, y = bottom - h;
  const drawn = st.draw !== null && hand.includes(st.draw) ? st.draw : null;
  const ids = [...hand.filter((id) => id !== drawn), ...(drawn !== null ? [drawn] : [])];
  let x = st.melds[q].length ? -338 : -(ids.length * w) / 2;
  return ids.map((id) => {
    if (id === drawn) x += 10;
    const { art, tint, name } = lookOf(id, st, game);
    const svg = `<g data-t="${name}" transform="translate(${x} ${y})"><rect x="3" y="-4" width="${w}" height="${h + 6}" rx="5" fill="#020614" opacity=".4"/><rect y="-11" width="${w}" height="24" rx="3" fill="#ad720d" stroke="#5e3b02" stroke-width=".6"/><rect y="-7" width="${w}" height="24" rx="3" fill="#fffef8"/><rect width="${w}" height="${h}" rx="3" fill="${tint || "#fbf8ee"}" stroke="#a79d80" stroke-width=".8"/><use href="${art}" transform="translate(1.5 1.5) scale(1.48 1.5)"/></g>`;
    x += w;
    return svg;
  }).join("");
}

/** 右に積んだ牌山。ahead（牌譜から分かる、これから引く牌）があれば開いて並べる */
function wallTiles(items, st, game, ahead, seat) {
  const kans = st.melds.flat().filter((m) => /kan/.test(m.type)).length;
  const w = WALL_W, h = w * TILE_RATIO, t = w * 0.56, end = 70 - kans, start = Math.max(0, end - st.wall);
  const dora = (i) => (st.doraInd[i] === undefined ? { pose: "down", name: "?" } : lookOf(st.doraInd[i], st, game));
  const put = (look, col, row, gap, z = 0) => items.push(solidTile({ rel: 0, x: 634 + col * h, y: 46 + row * w + gap, z, w, side: true, pose: "down", name: "?", ...look }));
  if (ahead) {
    for (let i = start; i < end; i++) {
      const next = ahead[i - start];
      let look = {};
      if (next) { look = { pose: "up", ...lookOf(next.tile, st, game) }; if (next.p === seat) look.tint = MINE_TINT; }
      put(look, i % 4, (i / 4) | 0, 0);
    }
    for (let i = 0; i < 14; i++) put(i < 5 ? { ...(st.doraInd[i] === undefined ? {} : { pose: "up" }), ...dora(i) } : {}, i % 4, 18 + ((i / 4) | 0), 12);
    return;
  }
  // 2段に積む。偶数番が上の段で、先に引かれる
  for (let i = start; i < end; i++) { const s = i >> 1; put({}, s < 21 ? 1 : 0, s < 21 ? s : 41 - s, s < 21 ? 0 : 12, i % 2 ? 0 : t); }
  for (let s = 0; s < 7; s++) {
    put({}, 0, s, 0);
    put(s >= 1 && s <= 5 && st.doraInd[s - 1] !== undefined ? { pose: "up", ...dora(s - 1) } : {}, 0, s, 0, t);
  }
}

/** これから引かれる牌（牌譜の続きから。嶺上牌は除く） */
export function drawsAhead(kyoku, index) {
  let kan = false;
  const out = [];
  kyoku.events.forEach((e, i) => {
    if (e.type === "call") kan = /kan/.test(e.meld.type);
    else if (e.type === "draw") { if (!kan && i > index) out.push({ tile: e.tile, p: e.p }); kan = false; }
  });
  return out;
}

const PANEL = 100;
function centerPanel(game, kyoku, st, seat, actor) {
  const text = (s, x, y, size, rel = 0, fill = "#1b2130", extra = "") => {
    const [X, Y] = seatXY(rel, x, y);
    return `<text transform="${onPlane(X, Y, rel)}" font-size="${size}" fill="${fill}" text-anchor="middle" font-weight="700"${extra}>${s}</text>`;
  };
  const corners = (r, z = 0) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => project(340 + a, 340 + b, z).map((v) => v.toFixed(1)).join(",")).join(" ");
  const base = `<polygon points="${corners(PANEL, -5)}" fill="#05070d" stroke="#05070d" stroke-width="16" stroke-linejoin="round" opacity=".75"/>
    <polygon points="${corners(PANEL - 3)}" fill="#2a3040" stroke="#2a3040" stroke-width="14" stroke-linejoin="round"/><polygon points="${corners(PANEL - 5)}" fill="url(#gPanel)" stroke="url(#gPanel)" stroke-width="8" stroke-linejoin="round"/>`;
  const seats = [0, 1, 2, 3].map((q) => {
    const rel = (q - seat + 4) % 4, dealer = q === kyoku.oya;
    const turn = actor === q ? (([a, b]) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#ff9d00" stroke-width="7" stroke-linecap="round"/>`)([[262, 340 + PANEL - 2], [418, 340 + PANEL - 2]].map(([x, y]) => project(...seatXY(rel, x, y)))) : "";
    // 対面の点数だけは、読めるように逆さにしない
    const [r, y] = rel === 2 ? [0, 340 - PANEL + 25] : [rel, 340 + PANEL - 10];
    return turn + text(`<tspan fill="${dealer ? "#d0142c" : "#1b2130"}" font-size="25">${WINDS[(q - kyoku.oya + 4) % 4]}</tspan> ${st.scores[q].toLocaleString("ja-JP")}`, 340, y, 21, r);
  }).join("");
  const dora = [0, 1, 2, 3, 4].map((i) => {
    const id = st.doraInd[i], at = onPlane(287 + i * 21.5, 332);
    return id === undefined
      ? `<g transform="${at}"><rect width="19.5" height="27" rx="2.5" fill="#d99a22" stroke="#845505"/></g>`
      : `<g transform="${at}" data-t="ドラ表示"><use href="${faceId(typeOf(id), isRedId(id, game.aka))}" width="20" height="28"/></g>`;
  }).join("");
  return base + text(roundName(kyoku.round), 340, 303, 29) + text(`${kyoku.honba}本場　供託${st.sticks}`, 340, 324, 15, 0, "#465067") + dora + text(`残り ${st.wall}`, 340, 385, 18, 0, "#1b2130") + seats;
}

/**
 * 卓全体の SVG。seat が手前。
 * open: 他の3人の手牌を見せる（true か、見せる席の Set）／hideOwn: 自分の手牌を描かない／notes: 席ごとの名前の下の一言
 * banner: {p, text}／wall: 右に牌山を積む／ahead: 開いて見せる牌山（drawsAhead の結果）／fresh: いま捨てた席
 */
export function tableSvg(game, kyoku, st, seat, { open = false, hideOwn = false, notes = [], banner = null, actor = null, wall = false, ahead = null, fresh = null } = {}) {
  setTilt(wall || ahead ? 40 : 30);
  const items = [], ghosts = [];
  const push = ahead ? 4 * (WALL_W * TILE_RATIO) + 8 : wall ? 2 * (WALL_W * TILE_RATIO) + 8 : 0;
  const near = project(0, 680), right = project(680 + push, 680), top = project(340, 8, 46)[1];
  const all = [0, 1, 2, 3], last = st.lastDiscard;
  for (const q of all) {
    const rel = (q - seat + 4) % 4, far = rel === 1 ? push : 0;
    riverTiles(items, ghosts, st, q, rel, game, last?.p === q ? last.tile : null, fresh === q);
    meldTiles(items, st, q, rel, game, far);
    if (rel) handTiles(items, st, q, rel, game, open === true || !!open.has?.(q), far);
    if (st.riichi[q]) ghosts.push(solidStick(rel, 292, 446));
  }
  if (wall || ahead) wallTiles(items, st, game, ahead, seat);

  // 名前は傾けず、四隅に置く
  const corner = [[70, 612, "start"], [612, 600, "end"], [612, 92, "end"], [70, 92, "start"]];
  const label = (s, x, y, size, anchor, fill) => `<text class="tag3" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}">${escSvg(s)}</text>`;
  const names = all.map((q) => {
    const rel = (q - seat + 4) % 4, [cx, cy, anchor] = corner[rel], [x, y0] = project(cx, cy);
    const y = rel < 2 && (!hideOwn || wall) ? near[1] - (wall ? 118 : 58) : y0;
    const name = game.names[q] || "";
    const sub = [game.dans[q], q === kyoku.oya ? "親" : "", st.riichi[q] ? "立直" : ""].filter(Boolean).join("・");
    return label(name.length > 9 ? name.slice(0, 9) + "…" : name, x, y, 20, anchor, "#ffffff") + label(sub, x, y + 19, 16, anchor, st.riichi[q] ? "#ffb3a6" : "#cbd8f5") +
      (notes[q] ? label(notes[q], x, rel >= 2 ? y + 39 : y - 22, 18, anchor, "#ffe08a") : "");
  }).join("");

  const at = [[340, 606], [606, 340], [340, 100], [74, 340]];
  const shout = banner ? (([x, y]) => `<rect x="${x - 48}" y="${y - 28}" width="96" height="40" rx="20" fill="#c0202c" stroke="#fff" stroke-width="2"/><text x="${x}" y="${y}" font-size="23" font-weight="700" fill="#fff" text-anchor="middle">${banner.text}</text>`)(project(...at[(banner.p - seat + 4) % 4])) : "";

  const edge = near[1] + (hideOwn ? 0 : 58);
  const box = [near[0] - 6, top - 6, right[0] - near[0] + 12, edge - top + (hideOwn ? 12 : 20)].map((v) => v.toFixed(1));
  return `<svg class="table" viewBox="${box.join(" ")}" role="img" aria-label="${roundName(kyoku.round)}の卓" stroke-linejoin="round">
    ${centerPanel(game, kyoku, st, seat, actor)}${ghosts.join("")}${stackScene(items)}${hideOwn ? "" : ownHand(st, seat, game, edge)}${names}${shout}</svg>`;
}

// ---------- 再生 ----------
const CALL_WORDS = { chi: "チー", pon: "ポン", daiminkan: "カン", ankan: "カン", kakan: "カン" };
const DRAW_TYPES = { yao9: "九種九牌", reach4: "四家立直", ron3: "三家和了", kan4: "四槓散了", kaze4: "四風連打", nm: "流し満貫" };

/** 局を1手ごとの場面にする。index は kyoku.events の位置（検討との行き来に使う） */
export function replayFrames(kyoku) {
  const st = initState(kyoku);
  const frames = [{ index: -1, state: snapshot(st), actor: kyoku.oya, type: "start", banner: null }];
  let declaring = false;
  kyoku.events.forEach((e, index) => {
    applyEvent(st, e);
    if (e.type === "riichi") {
      if (e.step === 1) declaring = true;
      else frames[frames.length - 1].state = snapshot(st);
    } else if (e.type === "dora") {
      frames[frames.length - 1].state = snapshot(st);
    } else {
      const banner = e.type === "call" ? { p: e.p, text: CALL_WORDS[e.meld.type] } : e.type === "discard" && declaring ? { p: e.p, text: "リーチ" } : null;
      if (e.type === "discard") declaring = false;
      frames.push({ index, state: snapshot(st), actor: e.p, type: e.type, banner });
    }
  });
  const win = kyoku.agari[0];
  frames.push({
    index: kyoku.events.length, state: snapshot(st), actor: null, type: "end",
    banner: win ? { p: win.who, text: win.who === win.from ? "ツモ" : "ロン" } : null,
  });
  return frames;
}

/** 局の結果（和了の役と点、または流局）と点の動き */
export function resultHtml(game, kyoku) {
  const tiles = (ids) => ids.map((id) => `<svg class="tile" viewBox="0 0 30 42" role="img" aria-label="${tileName(typeOf(id))}"><use href="${faceId(typeOf(id), isRedId(id, game.aka))}"/></svg>`).join("");
  const moves = (deltas) => `<table><tr>${[0, 1, 2, 3].map((q) => `<td>${escSvg(game.names[q])}<br><b class="num">${deltas[q] > 0 ? "+" : ""}${deltas[q].toLocaleString("ja-JP")}</b></td>`).join("")}</tr></table>`;
  if (!kyoku.agari.length) {
    const r = kyoku.ryuukyoku;
    if (!r) return "";
    return `<h3>${DRAW_TYPES[r.type] || "流局"}</h3>${moves(r.deltas)}`;
  }
  return kyoku.agari.map((a) => {
    const yaku = a.yakuman.length ? a.yakuman.map((y) => YAKU_NAMES[y]) : a.yaku.filter((y) => y.han > 0).map((y) => `${YAKU_NAMES[y.id]} ${y.han}翻`);
    const han = a.yaku.reduce((s, y) => s + y.han, 0);
    const rest = a.hand.filter((id) => id !== a.winTile);
    return `<h3>${escSvg(game.names[a.who])} の${a.who === a.from ? "ツモ" : `ロン（${escSvg(game.names[a.from])} から）`}</h3>
      <p>${tiles(rest)}<span class="draw">${tiles([a.winTile])}</span>${a.melds.map((m) => `<span class="meld">${tiles(m.tiles)}</span>`).join("")}</p>
      <p>${yaku.join("・")}</p>
      <p><b>${a.yakuman.length ? "役満" : `${a.fu}符${han}翻`} ${a.points.toLocaleString("ja-JP")}点</b>　ドラ表示 ${tiles(a.doraInd)}${a.uraInd.length ? `　裏 ${tiles(a.uraInd)}` : ""}</p>
      ${moves(a.deltas)}`;
  }).join("");
}
