// 練習：牌譜の場面を「何を切る？」の問題にして、4つの視点で採点する
import { decisionPoints } from "./analyze.js";
import { threatsFor, sujiTrap } from "./danger.js";
import { ukeire } from "./shanten.js";
import { countsOf } from "./tiles.js";
import { isAllLast } from "./situation.js";
import { TIPS } from "./tips.js";

/** 打牌を選べる場面を問題にする。flagged は「気になる局面」に挙がった場面 */
export function problemsFrom(logId, game, seat, flaggedKeys) {
  const out = [];
  game.kyokus.forEach((kyoku, k) => {
    for (const p of decisionPoints(kyoku, seat).points) {
      if (p.kind !== "discard") continue;
      if (new Set(p.state.hands[seat].map((id) => id >> 2)).size < 2) continue;
      out.push({
        id: `${logId}|${seat}|${k}|${p.index}`,
        logId, seat, kyoku: k, index: p.index,
        category: threatsFor(p.state, seat).length ? "押し引き" : "牌効率",
        flagged: flaggedKeys.has(`${logId}|${k}|${p.index}`),
      });
    }
  });
  return out;
}

const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)));

/** 打牌ごとの点数（0〜100）。守りは相手の攻めがないときは null */
export function scoreDiscards(res, hasThreat) {
  const { cands, best, efficiency } = res;
  const minSh = Math.min(...cands.map((c) => c.shanten));
  const maxUke = Math.max(...cands.filter((c) => c.shanten === minSh).map((c) => c.ukeire));
  const maxValue = Math.max(...cands.map((c) => c.value), 1);
  // 向聴戻しは期待値を低めに見る（evaluate.js の推奨と同じ扱い）
  const ev = (c) => c.ev - (c.shanten > efficiency.shanten ? 700 : 0);
  return new Map(cands.map((c) => {
    const speed = c.shanten === minSh ? (maxUke ? clamp((c.ukeire / maxUke) * 100) : 100) : c.shanten === minSh + 1 ? 30 : 0;
    const guard = hasThreat ? clamp(100 - c.danger * 700) : null;
    let total;
    if (c.t === best.t) total = 100;
    else if (res.verdict === "降り") total = clamp(100 - Math.max(0, c.danger - best.danger) * 800 - (c.shanten > best.shanten ? 5 : 0));
    else total = clamp(100 - Math.max(0, ev(best) - ev(c)) / 30);
    return [c.t, { speed, value: clamp((c.value / maxValue) * 100), guard, total }];
  }));
}

export const gradeOf = (total) => (total >= 93 ? "◎" : total >= 75 ? "○" : total >= 50 ? "△" : "×");

// 立直者の捨て牌で「1が早く2が後」（9と8）になっている色の 4・7（3・6）を切ろうとしているか
function oneTwoPattern(st, opps, t) {
  if (t >= 27) return false;
  const base = t - (t % 9), n = (t % 9) + 1;
  return opps.some((q) => {
    const order = st.rivers[q].map((d) => d.tile >> 2);
    const after = (first, second) => {
      const i = order.indexOf(base + first - 1), j = order.indexOf(base + second - 1);
      return i >= 0 && j > i;
    };
    return ((n === 4 || n === 7) && after(1, 2)) || ((n === 3 || n === 6) && after(9, 8));
  });
}

export function featuresOf(ctx, res, t) {
  const { st, seat, threats, game, kyoku } = ctx;
  const riichi = threats.filter((x) => x.riichi);
  const opps = riichi.map((x) => x.seat);
  return {
    turn: st.rivers[seat].length + 1,
    threat: threats.length > 0,
    riichi: riichi.length > 0,
    riichiTurn: riichi.length ? Math.min(...opps.map((q) => st.riichi[q].turn)) : 99,
    shanten: res.efficiency.shanten,
    value: res.efficiency.value,
    open: st.melds[seat].some((m) => m.type !== "ankan"),
    wall: st.wall,
    dora: ctx.doraTypes.includes(t),
    trap: opps.some((q) => sujiTrap(st, q, t)),
    oneTwo: oneTwoPattern(st, opps, t),
    allLast: isAllLast(game, kyoku),
  };
}

/** この局面に当てはまる考え方を、優先順に最大 limit 件 */
export function matchTips(f, limit = 4) {
  return TIPS.filter((x) => x.when(f)).slice(0, limit);
}

export function noteTagsOf(f) {
  const tags = f.threat ? ["押し引き", "読み"] : [f.turn <= 6 ? "手組み" : "牌効率"];
  if (f.open) tags.push("鳴き");
  if (f.allLast) tags.push("点数状況");
  return tags;
}

/** 攻めている相手の実際の待ち（牌譜の手牌から。結果の答え合わせ用） */
export function actualWaits(ctx) {
  return ctx.threats.map(({ seat: q }) => {
    const hand = ctx.st.hands[q];
    if (hand.length % 3 !== 1) return { seat: q, waits: [] };
    const c = countsOf(hand);
    const u = ukeire(c, ctx.st.melds[q].length, c);
    return { seat: q, waits: u.shanten === 0 ? u.tiles.map((x) => x.t) : [] };
  });
}

/** 解答の記録から、分野ごとの解いた数と平均点 */
export function practiceSummary(history) {
  const out = {};
  for (const h of Object.values(history)) {
    const s = (out[h.category] ||= { n: 0, sum: 0 });
    s.n++;
    s.sum += h.total;
  }
  return Object.entries(out).map(([category, s]) => ({ category, n: s.n, avg: s.sum / s.n }));
}
