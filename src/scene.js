// 卓を斜め上から見た遠近の計算と、厚みのある牌の描画（SVG の文字列を返す）。
// 卓の座標は 680×680（右が x、手前が y）に高さ z。自分の席を下にした座標で置き、rel（0自分 1下家 2対面 3上家）で回す。
const EYE = 1900;
let SIN_T = 0, COS_T = 1;
/** 見下ろす角度（度）。大きいほど寝た画面になる */
export function setTilt(deg) { SIN_T = Math.sin((deg * Math.PI) / 180); COS_T = Math.cos((deg * Math.PI) / 180); }
setTilt(40);
const n1 = (v) => Math.round(v * 10) / 10;

export function project(x, y, z = 0) {
  const u = x - 340, v = y - 340;
  const s = EYE / (EYE - v * SIN_T - z * COS_T);
  return [u * s, (v * COS_T - z * SIN_T) * s];
}
/** 席ごとの座標 → 卓の座標 */
export function seatXY(rel, x, y) {
  const u = x - 340, v = y - 340;
  return [[x, y], [340 + v, 340 - u], [340 - u, 340 - v], [340 - v, 340 + u]][rel];
}
/** 卓の面に貼りつける文字や絵の transform（その場所のまわりを1次式で近似） */
export function onPlane(x, y, rel = 0) {
  const [ox, oy] = project(x, y);
  const step = (a, b) => { const [dx, dy] = seatXY(rel, 340 + a, 340 + b); const p = project(x + dx - 340, y + dy - 340); return [p[0] - ox, p[1] - oy]; };
  const ex = step(1, 0), ey = step(0, 1);
  return `matrix(${[...ex, ...ey].map((v) => v.toFixed(4))},${n1(ox)},${n1(oy)})`;
}

const svgPts = (q) => q.map((p) => n1(p[0]) + "," + n1(p[1])).join(" ");
const lerp2 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const isFront = (q) => (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]) > 0;

// 面の明るさ：上・手前・横
const IVORY = ["#fbf8ee", "#d8d0b6", "#bfb597"], AMBER = ["#e6a92f", "#ad720d", "#845505"];
const BACK_PART = 0.36; // 厚みのうち、裏の色の部分

/** 箱の見えている面。[名前, 4点, 明るさ] */
function boxFaces(rel, x, y, z, fw, fd, fz) {
  const c = (a, b, d) => { const [X, Y] = seatXY(rel, x + a * fw, y + b * fd); return project(X, Y, z + d * fz); };
  const all = [
    ["left", [c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), c(0, 0, 0)], rel === 1 ? 1 : 2],
    ["right", [c(1, 1, 1), c(1, 0, 1), c(1, 0, 0), c(1, 1, 0)], rel === 3 ? 1 : 2],
    ["back", [c(1, 0, 1), c(0, 0, 1), c(0, 0, 0), c(1, 0, 0)], rel === 2 ? 1 : 2],
    ["front", [c(0, 1, 1), c(1, 1, 1), c(1, 1, 0), c(0, 1, 0)], rel === 0 ? 1 : 2],
    ["top", [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)], 0],
  ];
  return all.filter((f) => isFront(f[1]));
}
const poly = (q, fill, edge = "#8b8168") => `<polygon points="${svgPts(q)}" fill="${fill}" stroke="${edge}" stroke-width=".8"/>`;
function artOn([tl, tr, br, bl], href) {
  const ex = [0, 1].map((i) => (tr[i] - tl[i] + br[i] - bl[i]) / 60), ey = [0, 1].map((i) => (bl[i] - tl[i] + br[i] - tr[i]) / 84);
  const o = [0, 1].map((i) => (tl[i] + tr[i] + br[i] + bl[i]) / 4 - 15 * ex[i] - 21 * ey[i]);
  return `<use href="${href}" transform="matrix(${[...ex, ...ey].map((v) => v.toFixed(4))},${n1(o[0])},${n1(o[1])})"/>`;
}

export const TILE_RATIO = 1.36, TILE_DEPTH = 0.56;

/**
 * 牌を1枚。pose: "up"=表で寝かせる "down"=伏せる "stand"=立てる（表は持ち主の側）
 * side=横向き。art=絵の href。tint=表の色。戻り値 {far, svg, foot}（far の大きい順に描く）
 */
export function solidTile({ rel, x, y, z = 0, w, pose = "up", side = false, art = null, tint = null, dim = false, mark = false, cls = "", name = "" }) {
  const h = w * TILE_RATIO, t = w * TILE_DEPTH, stand = pose === "stand";
  const fw = side ? h : w, fd = stand ? t : side ? w : h, fz = stand ? h : t;
  let svg = "";
  for (const [face, q, lit] of boxFaces(rel, x, y, z, fw, fd, fz)) {
    const [a, b, c, d] = q;
    if (face === (stand ? "front" : "top")) {
      if (pose === "down") { svg += poly(q, AMBER[0], "#5e3b02") + `<polygon points="${svgPts(q.map((p, i) => lerp2(p, q[(i + 2) % 4], 0.13)))}" fill="none" stroke="#fff0b8" stroke-opacity=".55"/>`; continue; }
      svg += poly(q, tint || IVORY[stand ? 0 : lit]) + (art ? artOn(side ? [b, c, d, a] : q, art) : "");
      if (dim) svg += `<polygon points="${svgPts(q)}" fill="#1a1d28" opacity=".3"/>`;
      if (mark) svg += `<polygon points="${svgPts(q)}" fill="none" stroke="#ffcf2e" stroke-width="3.5"/>`;
      continue;
    }
    if (stand && face === "back") { svg += poly(q, AMBER[lit], "#5e3b02"); continue; }
    svg += poly(q, IVORY[lit]);
    const k = BACK_PART;
    const strip = !stand ? (pose === "up" ? [lerp2(d, a, k), lerp2(c, b, k), c, d] : [a, b, lerp2(b, c, k), lerp2(a, d, k)])
      : face === "left" ? [a, lerp2(a, b, k), lerp2(d, c, k), d] : face === "right" ? [lerp2(b, a, k), b, c, lerp2(c, d, k)] : [a, b, lerp2(b, c, k), lerp2(a, d, k)];
    svg += poly(strip, AMBER[lit], "#5e3b02");
  }
  const [X, Y] = seatXY(rel, x + fw / 2, y + fd / 2);
  const corner = (a, b) => { const [cx, cy] = seatXY(rel, x + a * fw, y + b * fd); return project(cx + 5, cy + 7); };
  return {
    far: Math.hypot(X - 340, Y - 340 - EYE * SIN_T, z + fz / 2 - EYE * COS_T),
    svg: `<g${cls ? ` class="${cls}"` : ""} data-t="${name}">${svg}</g>`,
    foot: z > 0 ? null : [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)],
  };
}
/** 鳴かれて河からなくなった牌の跡 */
export function ghostTile({ rel, x, y, w, side, art, name }) {
  const h = w * TILE_RATIO, fw = side ? h : w, fd = side ? w : h;
  const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => project(...seatXY(rel, x + a * fw, y + b * fd)));
  return `<g opacity=".34" data-t="${name}">${poly(q, IVORY[0])}${artOn(side ? [q[1], q[2], q[3], q[0]] : q, art)}</g>`;
}
/** 点棒 */
export function solidStick(rel, x, y) {
  const faces = boxFaces(rel, x, y, 0, 96, 7, 4);
  const mid = project(...seatXY(rel, x + 48, y + 3.5), 4);
  return faces.map(([, q, lit]) => poly(q, ["#ffffff", "#cfd3da", "#b4bac4"][lit])).join("") + `<circle cx="${n1(mid[0])}" cy="${n1(mid[1])}" r="2.6" fill="#d0142c"/>`;
}
/** 奥から順に並べ、影を敷いて1つにまとめる */
export function stackScene(items) {
  const shade = items.filter((i) => i.foot).map((i) => "M" + svgPts(i.foot).replace(/ /g, "L") + "z").join("");
  return `<path d="${shade}" fill="#020614" opacity=".42"/>` + items.sort((a, b) => b.far - a.far).map((i) => i.svg).join("");
}
