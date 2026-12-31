// 卓（般・上級・特上・鳳凰）と段位ごとの成績
import { basic, gameSummary } from "./stats.js";
import { rankOf } from "./situation.js";

export const LEVEL_NAMES = { 般: "般卓（通常）", 上: "上級卓", 特: "特上卓", 鳳: "鳳凰卓", 練: "対CPU" };
const DAN_ORDER = ["天鳳位", "十段", "九段", "八段", "七段", "六段", "五段", "四段", "三段", "二段", "初段", "1級", "2級", "3級", "4級", "5級", "6級", "7級", "8級", "9級", "新人", "段位なし"];

/** 成績の解析結果を、卓ごとにまとめる */
export function levelRows(results) {
  return Object.keys(LEVEL_NAMES).map((level) => {
    const list = results.filter((r) => r.game.level === level);
    const g = gameSummary(list.map((r) => r.game));
    return { level, label: LEVEL_NAMES[level], games: list.length, place: g.average, ...basic(list.flatMap((r) => r.records)) };
  }).filter((x) => x.games);
}

// 1人分の局の記録（集計に必要な項目だけ）
function seatRecords(game, seat) {
  return game.kyokus.map((k) => {
    const win = k.agari.find((a) => a.who === seat);
    const deal = k.agari.find((a) => a.from === seat && a.who !== seat);
    const riichi = k.events.some((e) => e.type === "riichi" && e.p === seat && e.step === 2);
    let delta = k.agari.reduce((s, a) => s + a.deltas[seat], 0) + (k.ryuukyoku ? k.ryuukyoku.deltas[seat] : 0);
    if (riichi) delta -= 1000;
    return {
      won: !!win, dealt: !!deal, riichi, delta, winPoints: win?.points, dealPoints: deal?.points,
      called: k.events.some((e) => e.type === "call" && e.p === seat && e.meld.type !== "ankan"),
    };
  });
}

/** 読み込んだ牌譜の全員を、卓×段位でまとめる */
export function danRows(games) {
  const groups = new Map();
  for (const game of games.filter((g) => !g.cpu)) {
    for (let seat = 0; seat < 4; seat++) {
      const dan = game.dans[seat] || "段位なし";
      const key = `${game.level}|${dan}`;
      if (!groups.has(key)) groups.set(key, { level: game.level, dan, names: new Set(), games: [], records: [] });
      const g = groups.get(key);
      g.names.add(game.names[seat]);
      g.games.push({ placement: game.final ? rankOf(game.final, seat) : null, score: game.final ? game.final[seat] : null });
      g.records.push(...seatRecords(game, seat));
    }
  }
  const order = Object.keys(LEVEL_NAMES);
  return [...groups.values()]
    .sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || DAN_ORDER.indexOf(a.dan) - DAN_ORDER.indexOf(b.dan))
    .map((g) => ({ level: g.level, label: LEVEL_NAMES[g.level], dan: g.dan, people: g.names.size, games: g.games.length, place: gameSummary(g.games).average, ...basic(g.records) }));
}

export function levelComment(rows) {
  if (!rows.length) return "";
  const tenhou = rows.filter((r) => r.level !== "練");
  if (!tenhou.length) return "対CPUの成績は、天鳳の成績と分けて数えます。";
  const enough = tenhou.filter((r) => r.games >= 5);
  if (enough.length < 2) {
    return tenhou.length === 1
      ? `いま読み込んでいる天鳳の対局は${tenhou[0].label}だけです。別の卓の牌譜を足すと比べられます。`
      : "卓ごとに比べるには、2つ以上の卓でそれぞれ5戦以上が目安です。";
  }
  const [low, high] = [enough[0], enough[enough.length - 1]];
  const p = (v) => (v * 100).toFixed(1) + "%";
  return `${low.label}と${high.label}を比べると、放銃率は${p(low.deal)}と${p(high.deal)}、和了率は${p(low.win)}と${p(high.win)}です。卓が変わると相手も変わるので、この差には打ち方以外の理由も含まれます。`;
}
