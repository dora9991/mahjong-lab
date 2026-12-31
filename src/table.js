// 天鳳の牌譜ビューアに近い配置の卓。牌も卓も、このファイルで描く（外部の画像は使わない）
import { typeOf, isRedId, tileName } from "./tiles.js";
import { initState, applyEvent, snapshot } from "./replay.js";
import { roundName } from "./situation.js";
import { YAKU_NAMES } from "./analyze.js";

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
const tileSymbol = (id, inner, fill = "url(#gFace)") => `<symbol id="${id}" viewBox="0 0 30 42"><rect x="0.5" y="0.5" width="29" height="41" rx="3.5" fill="#b3a57c"/><rect x="0.5" y="0.5" width="29" height="39" rx="3.5" fill="${fill}" stroke="#8d876f" stroke-width="0.8"/>${inner}</symbol>`;
export const TILE_SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="gFace" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.7" stop-color="#f8f4e6"/><stop offset="1" stop-color="#e4dcc2"/></linearGradient>
<linearGradient id="gBack" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd86a"/><stop offset="0.5" stop-color="#c78a14"/><stop offset="1" stop-color="#7a4d00"/></linearGradient>
<radialGradient id="gFelt" cx="0.5" cy="0.5" r="0.7"><stop offset="0" stop-color="#1d7a5c"/><stop offset="0.65" stop-color="#0e4636"/><stop offset="1" stop-color="#061c17"/></radialGradient>
<linearGradient id="gRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b8"/><stop offset="0.3" stop-color="#b8860b"/><stop offset="0.6" stop-color="#ffe28a"/><stop offset="1" stop-color="#7a5200"/></linearGradient>
</defs>${
  Array.from({ length: 34 }, (_, t) => tileSymbol("tf" + t, faceArt(t, false))).join("")
}${[4, 13, 22].map((t) => tileSymbol("tfr" + t, faceArt(t, true), "#fff0ec")).join("")}${
  tileSymbol("tfb", `<rect x="3" y="3" width="24" height="33" rx="2" fill="#2f6f8f"/>`, "#3d84a6")
}${
  tileSymbol("tfbg", `<rect x="3" y="3" width="24" height="33" rx="2" fill="url(#gBack)"/><path d="M15 9 L22 20 L15 31 L8 20 Z" fill="none" stroke="#fff3c4" stroke-width="1.2" opacity="0.7"/>`, "#9a6a08")
}</svg>`;
export const faceId = (t, red) => "#tf" + (red ? "r" : "") + t;

// ---------- 卓（680×680。自分の席を下にした座標で描いて、回して置く） ----------
const WINDS = "東南西北";
const svgText = (s, x, y, size, { anchor = "middle", fill = "#fff", bold = false } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ""}>${s}</text>`;
const escSvg = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** 牌を1枚置く。side=横向き（占める大きさは 1.4w × w） */
function put(id, x, y, w, game, { back = false, side = false, dim = false, faded = false, mark = false, battle = false, drop = false } = {}) {
  const h = w * 1.4;
  const t = id === null ? 0 : typeOf(id);
  const red = id !== null && isRedId(id, game.aka);
  const art = (battle ? `<rect x="2.5" y="4" width="${w}" height="${h}" rx="3" fill="#000" opacity="0.34"/>` : "") +
    `<use href="${back ? (battle ? "#tfbg" : "#tfb") : faceId(t, red)}" width="${w}" height="${h}"/>` +
    (dim ? `<rect width="${w}" height="${h}" rx="3" fill="#000" opacity="0.22"/>` : "") +
    (mark ? `<rect width="${w}" height="${h}" rx="3" fill="none" stroke="#ffd54a" stroke-width="3"/>` : "");
  const place = side ? `translate(${x + h} ${y}) rotate(90)` : `translate(${x} ${y})`;
  return `<g transform="${place}"${faded ? ' opacity="0.35"' : ""} data-t="${back ? "?" : tileName(t)}">${drop ? `<g class="drop">${art}</g>` : art}</g>`;
}

function riverSvg(river, game, last, battle, fresh) {
  let x = 250, row = 0, col = 0, pending = false, out = "";
  river.forEach((d, i) => {
    if (col === 6 && row < 2) { row++; col = 0; x = 250; }
    // 立直宣言牌が鳴かれたときは、次の牌を横にする
    const side = d.riichi || pending;
    pending = side && d.called;
    const y = 438 + row * 43;
    out += put(d.tile, x, side ? y + 12 : y, 30, game, { side, dim: d.tsumogiri, faded: d.called, mark: last === d.tile && i === river.length - 1, battle, drop: fresh && i === river.length - 1 });
    x += side ? 42 : 30;
    col++;
  });
  return out;
}

/** 鳴いた牌。右端から順に置き、鳴いた相手の方向の牌を横にする */
function meldSvg(melds, p, game, battle) {
  let right = 674, out = "";
  const w = 27, h = w * 1.4, bottom = 668.8;
  for (const m of melds) {
    let parts;
    if (m.type === "ankan") {
      const face = [...m.tiles].sort((a, b) => isRedId(b, game.aka) - isRedId(a, game.aka));
      parts = [{ id: null, back: true }, { id: face[0] }, { id: face[1] }, { id: null, back: true }];
    } else {
      const rel = (m.from - p + 4) % 4; // 3=上家 2=対面 1=下家
      parts = m.tiles.filter((x) => x !== m.called && x !== m.added).map((id) => ({ id }));
      const at = rel === 3 ? 0 : rel === 2 ? 1 : parts.length;
      parts.splice(at, 0, { id: m.called, side: true, added: m.added });
    }
    let x = right - parts.reduce((s, q) => s + (q.side ? h : w), 0);
    right = x - 6;
    for (const q of parts) {
      out += put(q.id, x, q.side ? bottom - w : bottom - h, w, game, { side: q.side, back: q.back, battle });
      if (q.added !== undefined) out += put(q.added, x, bottom - 2 * w, w, game, { side: true, battle });
      x += q.side ? h : w;
    }
  }
  return out;
}

function handSvg(st, p, game, open, hidden, battle) {
  const hand = hidden ? [] : st.hands[p];
  const drawn = !hidden && st.draw !== null && hand.includes(st.draw) ? st.draw : null;
  let x = 80, out = "";
  for (const id of hand) {
    if (id === drawn) continue;
    out += put(id, x, 624, 32, game, { back: !open, battle });
    x += 32;
  }
  if (drawn !== null) out += put(drawn, x + 10, 624, 32, game, { back: !open, battle });
  return out;
}

/**
 * 卓全体の SVG。seat が手前。
 * open: 他の3人の手牌を見せる（true か、見せる席の Set）／hideOwn: 自分の手牌を描かない／notes: 席ごとの名前の下の一言／banner: {p, text}
 */
export function tableSvg(game, kyoku, st, seat, { open = false, hideOwn = false, notes = [], banner = null, actor = null, battle = false, fresh = null } = {}) {
  const rel = (q) => (q - seat + 4) % 4;
  const turn = (q) => `rotate(${-90 * rel(q)} 340 340)`;
  const last = st.lastDiscard;
  const all = [0, 1, 2, 3];
  const zones = all.map((q) => `<g transform="${turn(q)}">
    ${handSvg(st, q, game, open === true || !!open.has?.(q) || q === seat, hideOwn && q === seat, battle)}${meldSvg(st.melds[q], q, game, battle)}${riverSvg(st.rivers[q], game, last?.p === q ? last.tile : null, battle, fresh === q)}
    ${st.riichi[q] ? `<rect x="300" y="431" width="80" height="6" rx="3" fill="#fff"/><circle cx="340" cy="434" r="2.6" fill="${INK_RED}"/>` : ""}
    ${actor === q ? `<rect x="262" y="424" width="156" height="4" rx="2" fill="#ffd54a"/>` : ""}</g>`).join("");

  // 中央：局・ドラ・残り枚数・点数
  const wind = (q) => WINDS[(q - kyoku.oya + 4) % 4];
  const spot = [[340, 418, "middle"], [424, 380, "end"], [340, 267, "middle"], [256, 380, "start"]];
  const scores = all.map((q) => {
    const [x, y, anchor] = spot[rel(q)];
    return svgText(`<tspan fill="${q === kyoku.oya ? "#ff9d8a" : "#9fd3b4"}">${wind(q)}</tspan> ${st.scores[q].toLocaleString("ja-JP")}`, x, y, 14, { anchor, bold: true });
  }).join("");
  const dora = [0, 1, 2, 3, 4].map((i) => put(st.doraInd[i] ?? null, 297.5 + i * 17, 300, 17, game, { back: st.doraInd[i] === undefined })).join("");
  const center = `<rect x="250" y="250" width="180" height="180" rx="10" fill="${battle ? "#0a0f14" : "#0d2a1e"}" stroke="${battle ? "url(#gRim)" : "#4f8a6c"}" stroke-width="${battle ? 3 : 1}"/>
    ${svgText(`${roundName(kyoku.round)} ${kyoku.honba}本場`, 340, 292, 18, { bold: true })}${dora}
    ${svgText(`残り ${st.wall}　供託 ${st.sticks}`, 340, 344, 13, { fill: "#cfe3d8" })}${scores}`;

  // 名前は回さず、四隅に置く
  const corner = [[72, 592, "start"], [608, 592, "end"], [608, 82, "end"], [72, 82, "start"]];
  const names = all.map((q) => {
    const [x, y, anchor] = corner[rel(q)];
    const name = game.names[q] || "";
    return svgText(escSvg(name.length > 10 ? name.slice(0, 10) + "…" : name), x, y, 14, { anchor, bold: true }) +
      svgText(escSvg([game.dans[q], q === kyoku.oya ? "親" : "", st.riichi[q] ? "立直" : ""].filter(Boolean).join("・")), x, y + 16, 12, { anchor, fill: "#cfe3d8" }) +
      (notes[q] ? svgText(escSvg(notes[q]), x, rel(q) >= 2 ? y + 32 : y - 18, 13, { anchor, fill: "#ffe08a", bold: true }) : "");
  }).join("");

  const at = [[340, 596], [596, 346], [340, 106], [84, 346]];
  const shout = banner ? (([x, y]) => `<rect x="${x - 32}" y="${y - 21}" width="64" height="28" rx="14" fill="#c0202c" stroke="#fff"/>${svgText(banner.text, x, y, 16, { bold: true })}`)(at[rel(banner.p)]) : "";

  return `<svg class="table" viewBox="0 0 680 680" role="img" aria-label="${roundName(kyoku.round)}の卓">
    ${battle
      ? `<rect width="680" height="680" rx="18" fill="url(#gFelt)"/><rect x="3" y="3" width="674" height="674" rx="16" fill="none" stroke="url(#gRim)" stroke-width="6"/><rect x="11" y="11" width="658" height="658" rx="11" fill="none" stroke="#ffd86a" stroke-opacity="0.25" stroke-width="1.5"/>`
      : `<rect width="680" height="680" rx="16" fill="#1b5a41"/>`}${zones}${center}${names}${shout}</svg>`;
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
