// CPU の打ち手。強さ（判断の深さ）と打ち方（型）を組み合わせる。
// 見るのは自分の手牌と公開されている情報だけで、他家の手牌や山は渡さない。
import { shanten, ukeire } from "./shanten.js";
import { countsOf, isRedId, isYaochu } from "./tiles.js";
import { makeContext, evaluateDiscards, evaluateCall } from "./evaluate.js";
import { tileDanger, DEFAULT_RATES } from "./danger.js";

export const STRENGTHS = ["初級", "中級", "上級"];
export const AI_STYLES = ["バランス型", "面前型", "鳴き型", "打点型", "守備型"];

const hide = (view, seat) => ({ ...view.st, hands: view.st.hands.map((h, i) => (i === seat ? h : [])) });
const contextFor = (view, seat) => makeContext(view.game, view.kyoku, hide(view, seat), seat);
const chance = (rnd, p) => rnd(1000) < p * 1000;

// 同じ種類なら赤でないもの、ツモった牌を先に切る
function tileFor(t, offer) {
  const ids = offer.discardable.filter((id) => id >> 2 === t);
  const plain = ids.filter((id) => !isRedId(id, true));
  const pool = plain.length ? plain : ids;
  return pool.includes(offer.drawn) ? offer.drawn : pool[0];
}

// 受け入れ枚数だけで並べた打牌の候補
function byEfficiency(ctx, offer) {
  const hand = ctx.st.hands[ctx.seat], mc = ctx.st.melds[ctx.seat].length;
  const c = countsOf(hand);
  return [...new Set(offer.discardable.map((id) => id >> 2))].map((t) => {
    c[t]--;
    const u = ukeire(c, mc, ctx.visible);
    c[t]++;
    const dora = ctx.doraTypes.includes(t) ? 1 : 0;
    const d = ctx.threats.length ? tileDanger(ctx.st, ctx.threats, t, ctx.visible, ctx.doraTypes, DEFAULT_RATES).rate : 0;
    return { t, shanten: u.shanten, ukeire: u.total, dora, danger: d };
  }).sort((a, b) => a.shanten - b.shanten || b.ukeire - a.ukeire || a.dora - b.dora || isYaochu(b.t) - isYaochu(a.t));
}
const safestOf = (list) => [...list].sort((a, b) => a.danger - b.danger || a.shanten - b.shanten || b.ukeire - a.ukeire)[0];

// 打点型：1色に寄っていれば、ほかの色を先に切る
function flushDiscard(ctx, list) {
  const c = countsOf(ctx.st.hands[ctx.seat]);
  const melds = ctx.st.melds[ctx.seat];
  const all = c.slice();
  for (const m of melds) for (const id of m.tiles) all[id >> 2]++;
  const suit = [0, 1, 2].find((s) => all.reduce((n, x, i) => n + (i >= 27 || ((i / 9) | 0) === s ? x : 0), 0) >= 10 &&
    melds.every((m) => m.t >= 27 || ((m.t / 9) | 0) === s));
  if (suit === undefined) return null;
  return list.filter((x) => x.t < 27 && ((x.t / 9) | 0) !== suit && x.shanten <= list[0].shanten + 1)
    .sort((a, b) => a.shanten - b.shanten || b.ukeire - a.ukeire)[0] || null;
}

function chooseDiscard(view, offer, profile, rnd) {
  const seat = offer.seat;
  const ctx = contextFor(view, seat);
  const { strength, style } = profile;
  const riichiThreat = ctx.threats.some((t) => t.riichi);
  const canRiichi = (t) => offer.riichiTiles.some((id) => id >> 2 === t);
  const done = (t, riichi) => {
    const id = riichi ? offer.riichiTiles.find((x) => x === tileFor(t, offer)) ?? offer.riichiTiles.find((x) => x >> 2 === t) : tileFor(t, offer);
    return { type: "discard", tile: id, riichi };
  };

  const list = byEfficiency(ctx, offer);
  let pick = list[0];
  if (strength < 2 && chance(rnd, strength === 0 ? 0.3 : 0.06)) pick = list[Math.min(list.length - 1, 1 + rnd(strength === 0 ? 3 : 1))];
  if (style === "打点型" && !riichiThreat) pick = flushDiscard(ctx, list) || pick;
  const front = list.filter((x) => x.shanten === list[0].shanten);

  // 上級は、聴牌と一向聴では、先の形と打点まで読んで選ぶ
  let deep = null;
  if (strength === 2 && list[0].shanten <= 1) {
    const res = evaluateDiscards(ctx, { deep: true });
    const worth = (c) => c.pWin * c.value;
    deep = res.cands.filter((c) => front.some((x) => x.t === c.t)).sort((a, b) => worth(b) - worth(a) || b.ukeire - a.ukeire);
    if (deep.length && !(style === "鳴き型" && !riichiThreat)) pick = { ...front.find((x) => x.t === deep[0].t), value: deep[0].value, goodShape: deep[0].goodShape };
  }

  if (riichiThreat) {
    let fold;
    if (style === "守備型") fold = strength === 0 ? chance(rnd, 0.7) : list[0].shanten >= 1;
    else if (strength === 0) fold = list[0].shanten >= 3 && chance(rnd, 0.3);
    else fold = list[0].shanten >= (style === "鳴き型" || style === "打点型" ? 3 : 2);
    // 上級は、安い一向聴と、安くて愚形の聴牌も降りる
    if (deep?.length) {
      const top = deep[0];
      const dealerRiichi = ctx.threats.some((t) => t.riichi && t.seat === view.kyoku.oya);
      if (top.shanten === 1 && top.value < (dealerRiichi ? 5200 : 2600) && style !== "打点型") fold = true;
      if (top.shanten === 0 && !top.goodShape && top.value < 2000 && safestOf(list).danger < 0.02 && pick.danger > 0.08) fold = true;
    }
    if (fold) pick = safestOf(list);
    else if (strength >= 1 && list[0].shanten === 1) {
      // 一向聴は、手が遠くならない中で安全な牌を選ぶ
      pick = [...front].sort((a, b) => a.danger - b.danger || b.ukeire - a.ukeire)[0];
    }
  }

  let riichi = pick.shanten === 0 && canRiichi(pick.t) && pick.ukeire > 0;
  if (riichi && style === "守備型" && strength === 2) riichi = !!pick.goodShape || pick.value >= 5200;
  return done(pick.t, riichi);
}
/** 自分の番の行動 */
export function aiTurn(view, offer, profile, rnd) {
  if (offer.tsumo) return { type: "tsumo" };
  const seat = offer.seat;
  const hand = view.st.hands[seat];
  const c = countsOf(hand);
  if (offer.kyushu && [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33].filter((t) => c[t]).length < 10) return { type: "kyushu" };
  if (offer.ankan.length || offer.kakan.length) {
    const ctx = contextFor(view, seat);
    const threat = ctx.threats.some((t) => t.riichi) && !offer.riichi;
    const mc = view.st.melds[seat].length;
    const before = shanten(c, mc);
    for (const t of offer.ankan) {
      const cc = c.slice();
      cc[t] = 0;
      if (shanten(cc, mc + 1) <= before && !(threat && profile.strength > 0)) return { type: "ankan", t };
    }
    for (const t of offer.kakan) {
      const cc = c.slice();
      cc[t]--;
      if (shanten(cc, mc) <= before && !(threat && profile.strength > 0) && profile.style !== "守備型") return { type: "kakan", t };
    }
  }
  if (offer.riichi) return { type: "discard", tile: offer.drawn };
  return chooseDiscard(view, offer, profile, rnd);
}

/** 他家の牌へのロン・鳴き */
export function aiReact(view, seat, offer, tile, from, profile, rnd) {
  if (offer.ron) return { type: "ron" };
  if (!offer.pon && !offer.chi?.length) return null;
  const ctx = contextFor(view, seat);
  const ev = evaluateCall(ctx, tile, from);
  if (!ev) return null;
  const { top, before } = ev;
  const t = tile >> 2;
  let choice = null;
  if (top.type === "pon" && offer.pon) choice = { type: "pon" };
  else if (top.type === "chi" && offer.chi?.some((x) => x.t === top.meld.t)) choice = { type: "chi", t: top.meld.t };
  if (!choice) return null;

  const { strength, style } = profile;
  const after = top.after;
  const advance = after.shanten < before;
  const yaku = !!after.yaku;
  const yakuhai = top.type === "pon" && [31, 32, 33, ctx.roundWind, ctx.seatWind].includes(t);
  const hand = view.st.hands[seat];
  const dora = hand.reduce((n, id) => n + ctx.doraTypes.filter((d) => d === id >> 2).length + (isRedId(id, true) ? 1 : 0), 0);
  const turn = view.st.rivers[seat].length + 1;
  const threat = ctx.threats.some((x) => x.riichi);
  if (threat && after.shanten >= 2 && style !== "鳴き型") return null;

  let call;
  if (style === "面前型") call = advance && ((yakuhai && (dora >= 2 || turn >= 9 || after.shanten === 0)) || (yaku && after.shanten === 0 && turn >= 12));
  else if (style === "鳴き型") call = advance && (yaku || yakuhai || (strength === 0 && chance(rnd, 0.15)));
  else if (style === "打点型") call = advance && (yaku || yakuhai) && after.han >= 2.8;
  else if (style === "守備型") call = ev.rec === "call" && !threat && after.shanten <= 1;
  else if (strength === 0) call = advance && (yakuhai || (yaku && chance(rnd, 0.3)));
  else if (strength === 1) call = ev.rec === "call" || (ev.rec === "either" && yaku && advance && chance(rnd, 0.35));
  else call = ev.rec === "call" || (ev.rec === "either" && yaku && advance && (after.han >= 2.5 || after.shanten === 0));
  return call ? choice : null;
}
