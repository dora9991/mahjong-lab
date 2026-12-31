// 対局の進行（四人麻雀・喰いタンあり・赤あり）。記録は天鳳と同じ形式で作るので、そのまま分析と再生に使える。
// playGame は「人やAIの判断がいる所」で止まるジェネレーター。next(返事) で先へ進む。
import { shanten } from "./shanten.js";
import { scoreHand, pointsFrom } from "./score.js";
import { countsOf, sortIds, isRedId, isYaochu } from "./tiles.js";
import { initState, applyEvent } from "./replay.js";
import { decodeMeld } from "./parse.js";
import { YAKU_NAMES } from "./analyze.js";

export function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return (n) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n);
  };
}

export function waitsOf(hand, meldCount) {
  const c = countsOf(hand), out = [];
  for (let t = 0; t < 34; t++) {
    if (c[t] >= 4) continue;
    c[t]++;
    if (shanten(c, meldCount) === -1) out.push(t);
    c[t]--;
  }
  return out;
}
const YAOCHU = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

// ---------- 鳴きの符号（parse.js の decodeMeld の逆） ----------
function chiCode(base, ids, called, offset) {
  const tiles = sortIds(ids);
  const pt = (((base / 9) | 0) * 7 + (base % 9)) * 3 + tiles.indexOf(called);
  return (pt << 10) | ((tiles[0] & 3) << 3) | ((tiles[1] & 3) << 5) | ((tiles[2] & 3) << 7) | 4 | offset;
}
function ponCode(t, ids, called, offset) {
  const tiles = sortIds(ids);
  const unused = [0, 1, 2, 3].find((i) => !tiles.includes(t * 4 + i));
  return ((t * 3 + tiles.indexOf(called)) << 9) | (unused << 5) | 8 | offset;
}

/** 鳴いたあと、すぐには切れない牌（喰い替え） */
function kuikaeOf(type, t, base) {
  const out = [t];
  if (type === "chi") {
    if (t === base && base % 9 <= 5) out.push(t + 3);
    if (t === base + 2 && base % 9 >= 1) out.push(t - 3);
  }
  return out;
}

/** 他家の牌に対してできるポン・カン・チー */
function callOptions(hand, t, fromLeft, canKan) {
  const out = { pon: null, kan: null, chi: [] };
  const same = hand.filter((id) => id >> 2 === t);
  const legal = (use, type, base) => hand.some((id) => !use.includes(id) && !kuikaeOf(type, t, base).includes(id >> 2));
  // 赤は面子に入れる
  const take = (x, n) => hand.filter((id) => id >> 2 === x).sort((a, b) => isRedId(b, true) - isRedId(a, true)).slice(0, n);
  if (same.length >= 2 && legal(take(t, 2), "pon", t)) out.pon = take(t, 2);
  if (same.length === 3 && canKan) out.kan = same;
  if (fromLeft && t < 27) {
    const n = t % 9;
    for (const s of [n - 2, n - 1, n]) {
      if (s < 0 || s > 6) continue;
      const base = t - n + s;
      const use = [base, base + 1, base + 2].filter((x) => x !== t).map((x) => take(x, 1)[0]);
      if (use.every((x) => x !== undefined) && legal(use, "chi", base)) out.chi.push({ t: base, use });
    }
  }
  return out.pon || out.kan || out.chi.length ? out : null;
}

function* playKyoku(env, round, honba, sticksIn) {
  const { game, rnd, scores, xml } = env;
  const oya = round % 4;
  const wall = [...Array(136).keys()];
  for (let i = 135; i > 0; i--) { const j = rnd(i + 1); [wall[i], wall[j]] = [wall[j], wall[i]]; }
  if (env.stack) env.stack(wall, round);
  const rinshanTiles = wall.splice(0, 4), doraTiles = wall.splice(0, 5), uraTiles = wall.splice(0, 5);
  const haipai = [0, 1, 2, 3].map(() => sortIds(wall.splice(0, 13)));
  const kyoku = { round, honba, sticks: sticksIn, oya, scores: scores.slice(), doraInd: [doraTiles[0]], haipai, events: [], agari: [], ryuukyoku: null };
  game.kyokus.push(kyoku);
  const st = initState(kyoku);
  xml.push(`<INIT seed="${round},${honba},${sticksIn},1,1,${doraTiles[0]}" ten="${scores.map((s) => s / 100)}" oya="${oya}" ${haipai.map((h, i) => `hai${i}="${h}"`).join(" ")}/>`);
  const view = () => ({ game, kyoku, st, furiten: furiten(0) });
  const emit = (text, ev) => { xml.push(text); kyoku.events.push(ev); applyEvent(st, ev); };

  let live = 70, sticks = sticksIn, kans = 0, pendingDora = 0, firstRound = true;
  const kanOwners = new Set();
  const discards = [new Set(), new Set(), new Set(), new Set()];
  const riichi = [null, null, null, null];
  const ippatsu = [false, false, false, false];
  const tempFuriten = [false, false, false, false];
  const riichiFuriten = [false, false, false, false];

  function furiten(p) {
    return tempFuriten[p] || riichiFuriten[p] || waitsOf(st.hands[p].length % 3 === 1 ? st.hands[p] : [], st.melds[p].length).some((t) => discards[p].has(t));
  }
  const flipDora = () => {
    while (pendingDora > 0 && st.doraInd.length < 5) {
      const ind = doraTiles[st.doraInd.length];
      emit(`<DORA hai="${ind}" />`, { type: "dora", ind });
      pendingDora--;
    }
  };

  // 和了の点。役がなければ null
  function winInfo(p, tile, tsumo, extra = {}) {
    const hand = tsumo ? st.hands[p] : [...st.hands[p], tile];
    const concealed = countsOf(hand);
    if (shanten(concealed, st.melds[p].length) !== -1) return null;
    const ids = [...hand, ...st.melds[p].flatMap((m) => m.tiles)];
    let r = scoreHand({
      concealed, melds: st.melds[p].map((m) => ({ type: m.type, t: m.t })), win: tile >> 2, tsumo,
      riichi: !!riichi[p], doubleRiichi: !!riichi[p]?.double, ippatsu: ippatsu[p],
      roundWind: 27 + Math.min(3, (round / 4) | 0), seatWind: 27 + ((p - oya + 4) % 4), dealer: p === oya,
      doraInd: st.doraInd.map((x) => x >> 2), uraInd: uraTiles.slice(0, st.doraInd.length).map((x) => x >> 2),
      aka: ids.filter((x) => isRedId(x, true)).length, ...extra,
    });
    if (tsumo && firstRound && !discards[p].size && !extra.rinshan) {
      const name = p === oya ? "天和" : "地和";
      const n = (r?.yakuman || 0) + 1;
      const yaku = [name, ...(r?.yakuman ? r.yaku : [])];
      r = { yaku, list: yaku.map((y) => [y, 13]), han: 13 * n, fu: 0, yakuman: n, ...pointsFrom(0, 0, p === oya, true, n) };
    }
    return r;
  }

  function agariXml(who, from, tile, r, delta) {
    const tsumo = who === from;
    const hand = sortIds(tsumo ? st.hands[who] : [...st.hands[who], tile]);
    const id = (n) => (n === "場風" ? 14 + Math.min(3, (round / 4) | 0) : n === "自風" ? 10 + ((who - oya + 4) % 4) : YAKU_NAMES.indexOf(n));
    const yaku = r.yakuman ? [] : r.list.flatMap(([n, han]) => [id(n), han]);
    const yakuman = r.yakuman ? r.yaku.map(id) : [];
    const melds = env.codes[who];
    const dora = st.doraInd, ura = riichi[who] ? uraTiles.slice(0, st.doraInd.length) : [];
    const before = scores.slice();
    for (let i = 0; i < 4; i++) scores[i] += delta[i];
    const sc = before.flatMap((s, i) => [s / 100, delta[i] / 100]);
    xml.push(`<AGARI ba="${honba},${sticks}" hai="${hand}"${melds.length ? ` m="${melds}"` : ""} machi="${tile}" ten="${r.fu},${r.total},0" ${r.yakuman ? `yakuman="${yakuman}"` : `yaku="${yaku}"`} doraHai="${dora}"${ura.length ? ` doraHaiUra="${ura}"` : ""} who="${who}" fromWho="${from}" sc="${sc}" />`);
    const list = [];
    for (let i = 0; i < yaku.length; i += 2) list.push({ id: yaku[i], han: yaku[i + 1] });
    kyoku.agari.push({
      who, from, fu: r.fu, points: r.total, yaku: list, yakuman, hand, melds: melds.map((m) => decodeMeld(who, m)),
      winTile: tile, doraInd: dora.slice(), uraInd: ura, deltas: delta,
    });
  }

  // wins: [{who, r}]。供託は放銃者から近い人が取る
  function settleWins(wins, from, tile) {
    let pot = sticks * 1000;
    for (const { who, r } of wins) {
      const delta = [0, 0, 0, 0];
      for (let q = 0; q < 4; q++) {
        if (q === who) continue;
        if (who === from) delta[q] = -((who === oya ? r.each : q === oya ? r.oyaPay : r.koPay) + honba * 100);
        else if (q === from) delta[q] = -(r.ron + honba * 300);
      }
      delta[who] = -delta.reduce((a, b) => a + b, 0) + pot;
      pot = 0;
      agariXml(who, from, tile, r, delta);
    }
    sticks = 0;
    return { type: "win", winners: wins.map((w) => w.who), dealerKeeps: wins.some((w) => w.who === oya), sticks };
  }

  function drawHand(type, delta, show) {
    const before = scores.slice();
    for (let i = 0; i < 4; i++) scores[i] += delta[i];
    const hands = [0, 1, 2, 3].map((i) => (show[i] ? st.hands[i].slice() : null));
    xml.push(`<RYUUKYOKU ba="${honba},${sticks}"${type ? ` type="${type}"` : ""} sc="${before.flatMap((s, i) => [s / 100, delta[i] / 100])}" ${hands.map((h, i) => (h ? `hai${i}="${h}"` : "")).join(" ")} />`);
    kyoku.ryuukyoku = { type, deltas: delta, hands };
  }
  const abort = (type, show = [false, false, false, false]) => {
    drawHand(type, [0, 0, 0, 0], show);
    return { type: "abort", dealerKeeps: true, sticks };
  };

  function exhaustive() {
    const tenpai = [0, 1, 2, 3].map((p) => waitsOf(st.hands[p], st.melds[p].length).length > 0);
    const nagashi = [0, 1, 2, 3].filter((p) => st.rivers[p].length && st.rivers[p].every((d) => !d.called && isYaochu(d.tile >> 2)));
    const delta = [0, 0, 0, 0];
    if (nagashi.length) {
      for (const w of nagashi) {
        for (let q = 0; q < 4; q++) {
          if (q === w) continue;
          const pay = w === oya || q === oya ? 4000 : 2000;
          delta[q] -= pay;
          delta[w] += pay;
        }
      }
    } else {
      const n = tenpai.filter(Boolean).length;
      if (n && n < 4) for (let p = 0; p < 4; p++) delta[p] = tenpai[p] ? 3000 / n : -3000 / (4 - n);
    }
    drawHand(nagashi.length ? "nm" : "", delta, tenpai);
    return { type: "draw", dealerKeeps: tenpai[oya], sticks };
  }

  let turn = oya, needDraw = true, rinshan = false, kuikae = [];
  env.codes = [[], [], [], []];
  for (;;) {
    const p = turn;
    let drawn = null;
    if (needDraw) {
      if (!rinshan && live === 0) return exhaustive();
      drawn = rinshan ? rinshanTiles.shift() : wall.pop();
      live--;
      emit(`<${"TUVW"[p]}${drawn}/>`, { type: "draw", p, tile: drawn });
      yield { type: "show", what: "draw", seat: p, view: view() };
    }
    const hand = st.hands[p];
    const closed = st.melds[p].every((m) => m.type === "ankan");
    const winR = drawn !== null ? winInfo(p, drawn, true, { rinshan, haitei: live === 0 && !rinshan }) : null;
    const wasRinshan = rinshan;
    rinshan = false;

    const offer = { type: "turn", seat: p, drawn, tsumo: !!winR, riichiTiles: [], ankan: [], kakan: [], kyushu: false, riichi: !!riichi[p] };
    offer.discardable = riichi[p] ? [drawn] : hand.filter((id) => !kuikae.includes(id >> 2));
    const c = countsOf(hand);
    if (drawn !== null && live > 0 && kans < 4) {
      for (let t = 0; t < 34; t++) {
        if (c[t] !== 4) continue;
        if (riichi[p]) {
          // 立直後の暗槓は、ツモった牌で、待ちが変わらないときだけ
          if (drawn >> 2 !== t) continue;
          const before = waitsOf(hand.filter((x) => x !== drawn), st.melds[p].length).join();
          if (waitsOf(hand.filter((x) => x >> 2 !== t), st.melds[p].length + 1).join() !== before) continue;
        }
        offer.ankan.push(t);
      }
      if (!riichi[p]) offer.kakan = st.melds[p].filter((m) => m.type === "pon" && c[m.t]).map((m) => m.t);
    }
    if (!riichi[p] && closed && scores[p] >= 1000 && live >= 4) {
      offer.riichiTiles = offer.discardable.filter((id) => {
        const cc = c.slice();
        cc[id >> 2]--;
        return shanten(cc, st.melds[p].length) === 0;
      });
    }
    offer.kyushu = drawn !== null && firstRound && !discards[p].size && YAOCHU.filter((t) => c[t]).length >= 9;

    let act;
    if (riichi[p] && !offer.tsumo && !offer.ankan.length) act = { type: "discard", tile: drawn };
    else act = yield { ...offer, view: view() };

    if (act.type === "tsumo" && offer.tsumo) return settleWins([{ who: p, r: winR }], p, drawn);
    if (act.type === "kyushu" && offer.kyushu) return abort("yao9", [0, 1, 2, 3].map((i) => i === p));
    // 見逃した立直者はフリテン
    if (offer.tsumo && riichi[p]) riichiFuriten[p] = true;

    if ((act.type === "ankan" && offer.ankan.includes(act.t)) || (act.type === "kakan" && offer.kakan.includes(act.t))) {
      flipDora();
      const t = act.t;
      let code;
      if (act.type === "ankan") code = (t * 4) << 8;
      else {
        const i = env.codes[p].findIndex((m) => decodeMeld(p, m).type === "pon" && decodeMeld(p, m).t === t);
        code = (env.codes[p][i] & ~8) | 16;
        env.codes[p].splice(i, 1);
      }
      env.codes[p].push(code);
      const added = act.type === "kakan" ? st.hands[p].find((id) => id >> 2 === t) : null;
      emit(`<N who="${p}" m="${code}" />`, { type: "call", p, meld: decodeMeld(p, code) });
      yield { type: "show", what: "call", seat: p, view: view() };
      if (act.type === "kakan") {
        // 槍槓
        const offers = {};
        for (const q of [1, 2, 3].map((k) => (p + k) % 4)) {
          if (!waitsOf(st.hands[q], st.melds[q].length).includes(t)) continue;
          const r = !furiten(q) && winInfo(q, added, false, { chankan: true });
          if (r) offers[q] = { ron: r };
        }
        if (Object.keys(offers).length) {
          const picks = yield { type: "react", tile: added, from: p, offers, view: view() };
          const wins = [1, 2, 3].map((k) => (p + k) % 4).filter((q) => offers[q] && picks?.[q]?.type === "ron").map((who) => ({ who, r: offers[who].ron }));
          if (wins.length) return settleWins(wins, p, added);
          for (const q of Object.keys(offers)) { tempFuriten[q] = true; if (riichi[q]) riichiFuriten[q] = true; }
        }
      }
      kans++;
      kanOwners.add(p);
      firstRound = false;
      ippatsu.fill(false);
      pendingDora++;
      if (act.type === "ankan") flipDora();
      kuikae = [];
      needDraw = true;
      rinshan = true;
      continue;
    }

    // 打牌
    let tile = act.tile;
    if (!offer.discardable.includes(tile)) tile = offer.discardable.includes(drawn) ? drawn : offer.discardable[offer.discardable.length - 1];
    const declare = !!act.riichi && offer.riichiTiles.includes(tile);
    const firstDiscard = !discards[p].size && firstRound;
    if (declare) emit(`<REACH who="${p}" step="1"/>`, { type: "riichi", p, step: 1 });
    emit(`<${"DEFG"[p]}${tile}/>`, { type: "discard", p, tile });
    const t = tile >> 2;
    discards[p].add(t);
    tempFuriten[p] = false;
    ippatsu[p] = false;
    kuikae = [];
    if (!wasRinshan || pendingDora) flipDora();
    yield { type: "show", what: declare ? "riichi" : "discard", seat: p, view: view() };

    // ロン・鳴き
    const order = [1, 2, 3].map((k) => (p + k) % 4);
    const offers = {};
    const waiting = [];
    for (const q of order) {
      const o = {};
      if (waitsOf(st.hands[q], st.melds[q].length).includes(t)) {
        waiting.push(q);
        const r = !furiten(q) && winInfo(q, tile, false, { haitei: live === 0 });
        if (r) o.ron = r;
      }
      if (!riichi[q] && live > 0) Object.assign(o, callOptions(st.hands[q], t, q === (p + 1) % 4, kans < 4) || {});
      if (o.ron || o.pon || o.kan || o.chi?.length) offers[q] = o;
    }
    const picks = Object.keys(offers).length ? (yield { type: "react", tile, from: p, offers, view: view() }) || {} : {};
    const wins = order.filter((q) => offers[q]?.ron && picks[q]?.type === "ron").map((who) => ({ who, r: offers[who].ron }));
    if (wins.length === 3) return abort("ron3", [0, 1, 2, 3].map((i) => i !== p));
    if (wins.length) return settleWins(wins, p, tile);
    for (const q of waiting) { tempFuriten[q] = true; if (riichi[q]) riichiFuriten[q] = true; }

    if (declare) {
      scores[p] -= 1000;
      sticks++;
      riichi[p] = { double: firstDiscard };
      ippatsu[p] = true;
      emit(`<REACH who="${p}" ten="${scores.map((s) => s / 100)}" step="2"/>`, { type: "riichi", p, step: 2 });
      if (riichi.every(Boolean)) return abort("reach4", [true, true, true, true]);
    }
    if (kans === 4 && kanOwners.size > 1) return abort("kan4");
    if (firstRound && t >= 27 && t <= 30 && discards.every((d) => d.size === 1 && d.has(t))) return abort("kaze4");

    const caller = order.find((q) => offers[q] && ((picks[q]?.type === "pon" && offers[q].pon) || (picks[q]?.type === "daiminkan" && offers[q].kan))) ??
      order.find((q) => picks[q]?.type === "chi" && offers[q]?.chi?.some((x) => x.t === picks[q].t));
    if (caller === undefined) {
      turn = (p + 1) % 4;
      needDraw = true;
      continue;
    }
    const type = picks[caller].type;
    const offset = (p - caller + 4) % 4;
    let code;
    if (type === "pon") code = ponCode(t, [...offers[caller].pon, tile], tile, offset);
    else if (type === "daiminkan") code = (tile << 8) | offset;
    else {
      const chi = offers[caller].chi.find((x) => x.t === picks[caller].t);
      code = chiCode(chi.t, [...chi.use, tile], tile, offset);
    }
    env.codes[caller].push(code);
    flipDora();
    emit(`<N who="${caller}" m="${code}" />`, { type: "call", p: caller, meld: decodeMeld(caller, code) });
    firstRound = false;
    ippatsu.fill(false);
    turn = caller;
    if (type === "daiminkan") {
      kans++;
      kanOwners.add(caller);
      pendingDora++;
      needDraw = true;
      rinshan = true;
    } else {
      needDraw = false;
      kuikae = kuikaeOf(type, t, type === "chi" ? picks[caller].t : t);
    }
    yield { type: "show", what: "call", seat: caller, view: view() };
  }
}

/**
 * 1ゲーム。cfg: { hanchan, rnd, names, record }。record.xml に記録がたまる。
 * yield するのは show（画面を見せる）／turn（自分の番）／react（ロン・鳴き）／end（局の終わり）
 */
export function* playGame({ hanchan = false, rnd, names, record = {}, stack = null }) {
  const game = { id: "", names, dans: ["", "", "", ""], rates: [], kyokus: [], aka: true, kuitan: true, hanchan, level: "練", cpu: true, final: null };
  const xml = [`<mjloggm ver="2.3"><GO type="${hanchan ? 9 : 1}" lobby="0" cpu="1"/>`,
    `<UN ${names.map((n, i) => `n${i}="${encodeURIComponent(n)}"`).join(" ")} dan="-1,-1,-1,-1"/><TAIKYOKU oya="0"/>`];
  const scores = [25000, 25000, 25000, 25000];
  const env = { game, rnd, scores, xml, codes: null, stack };
  let done = xml.length;
  // 途中でやめても、終わった局までの記録を取り出せる
  record.xml = () => (done > 2 ? xml.slice(0, done).join("") + "</mjloggm>" : null);
  const last = hanchan ? 7 : 3;
  let round = 0, honba = 0, sticks = 0;

  for (;;) {
    const oya = round % 4;
    const result = yield* playKyoku(env, round, honba, sticks);
    sticks = result.sticks;
    done = xml.length;
    const renchan = result.dealerKeeps;
    const top = Math.max(...scores);
    const dealerTop = scores.indexOf(top) === oya && top >= 30000;
    let over = scores.some((s) => s < 0);
    if (renchan) {
      if (result.type !== "abort" && round >= last && dealerTop) over = true;
      else if (result.type !== "abort" && round > last && top >= 30000) over = true;
      honba++;
    } else {
      round++;
      honba = result.type === "win" ? 0 : honba + 1;
      if (round > last && top >= 30000) over = true;
      if (round > last + 4) over = true;
    }
    if (over) break;
    yield { type: "end", result, final: false, view: { game, kyoku: game.kyokus[game.kyokus.length - 1], st: null } };
  }

  // 残った供託はトップへ
  if (sticks) scores[scores.indexOf(Math.max(...scores))] += sticks * 1000;
  game.final = scores.slice();
  xml[xml.length - 1] = xml[xml.length - 1].replace(/ ?\/>$/, ` owari="${scores.flatMap((s) => [s / 100, ((s - 25000) / 1000).toFixed(1)])}" />`);
  done = xml.length;
  return { xml: xml.join("") + "</mjloggm>", scores, game };
}
