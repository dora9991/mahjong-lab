import { test } from "node:test";
import assert from "node:assert/strict";
import { shanten, ukeire } from "../src/shanten.js";
import { scoreHand } from "../src/score.js";
import { parseMjlog, parseLogRefs } from "../src/parse.js";
import { decisionPoints, analyzeGame } from "../src/analyze.js";
import { basic } from "../src/stats.js";
import { classify, sujiTrap } from "../src/danger.js";
import { initState } from "../src/replay.js";
import { makeContext, evaluateDiscards, evaluateCall } from "../src/evaluate.js";
import { sortIds } from "../src/tiles.js";
import { makeGame, sampleId } from "../tools/make-sample.mjs";
import { problemsFrom, scoreDiscards, featuresOf, matchTips } from "../src/practice.js";
import { TIPS } from "../src/tips.js";
import { pickComment, overallComment, compareComment, callComment, sectionComment, conditionComment, haipaiComment, placeComment, dayComment } from "../src/comments.js";
import { gameSummary, mergeStats, detail } from "../src/stats.js";
import { playGame, makeRng } from "../src/game.js";
import { aiTurn, aiReact, AI_STYLES } from "../src/ai.js";
import { pickScenes, reportComment } from "../src/report.js";
import { replayFrames, tableSvg, resultHtml, TILE_SPRITE, drawsAhead } from "../src/table.js";
import { levelRows, danRows, levelComment } from "../src/levels.js";
import { STYLES, blendStyle, styleScore, nearestStyle, styleLabel } from "../src/styles.js";

const counts = (s) => {
  const c = new Array(34).fill(0);
  for (const [, d, su] of s.matchAll(/(\d+)([mpsz])/g)) for (const n of d) c["mpsz".indexOf(su) * 9 + Number(n) - 1]++;
  return c;
};

test("向聴数と受け入れ", () => {
  assert.equal(shanten(counts("123m456p789s1122z")), 0);
  assert.equal(shanten(counts("19m19p19s1234567z")), 0);
  const u = ukeire(counts("23m456p789s11z555z"), 0, counts("23m456p789s11z555z"));
  assert.deepEqual(u.tiles.map((x) => x.t), [0, 3]);
  assert.equal(u.total, 8);
});

test("点数：立直・平和・ツモ", () => {
  const r = scoreHand({ concealed: counts("234567m234678p99s"), win: 16, tsumo: true, riichi: true, roundWind: 27, seatWind: 28 });
  assert.equal(r.fu, 20);
  assert.equal(r.han, 3);
  assert.equal(r.total, 2700);
});

test("牌譜URLの取り出し", () => {
  const r = parseLogRefs("https://tenhou.net/0/?log=2024010112gm-00a9-0000-1a2b3c4d&tw=2\nhttps://tenhou.net/0/?log=2024010113gm-00a9-0000-1a2b3c4e");
  assert.deepEqual(r.map((x) => x.seat), [2, null]);
  // 保存したファイル名は「ID + tw3」の形
  assert.equal(parseLogRefs("2024010112gm-0001-0000-1a2b3c4dtw3.mjlog")[0].seat, 3);
});

test("筋と現物", () => {
  const st = initState({ haipai: [[], [], [], []], scores: [0, 0, 0, 0], sticks: 0, doraInd: [0] });
  st.rivers[1] = [{ tile: 3 * 4 }]; // 4m
  const v = new Array(34).fill(0);
  assert.equal(classify(st, 1, 3, v).cls, "genbutsu");
  assert.equal(classify(st, 1, 0, v).cls, "suji19");
  assert.equal(classify(st, 1, 4, v).cls, "muji456");
});

test("生成した牌譜を読んで再生すると、和了の手牌と点数が一致する", () => {
  let agari = 0, melds = 0;
  for (let i = 1; i <= 25; i++) {
    const game = parseMjlog(makeGame(i), sampleId(i));
    let scores = game.kyokus[0].scores;
    for (const k of game.kyokus) {
      assert.deepEqual(k.scores, scores, "点数が局をまたいで連続する");
      const { final } = decisionPoints(k, 0);
      melds += final.melds.flat().length;
      for (const a of k.agari) {
        agari++;
        const hand = a.who === a.from ? final.hands[a.who] : [...final.hands[a.who], a.winTile];
        assert.deepEqual(sortIds(hand), sortIds(a.hand));
        assert.deepEqual(final.melds[a.who].map((m) => m.tiles.length), a.melds.map((m) => m.tiles.length));
      }
      const d = k.agari[0]?.deltas ?? k.ryuukyoku.deltas;
      scores = final.scores.map((s, q) => s + d[q]);
    }
  }
  assert.ok(agari > 100 && melds > 50, `agari=${agari} melds=${melds}`);
});

test("解析が最後まで動き、率が0〜1に収まる", () => {
  const game = parseMjlog(makeGame(3), sampleId(3));
  for (let seat = 0; seat < 4; seat++) {
    const r = analyzeGame(game, seat);
    assert.equal(r.records.length, game.kyokus.length);
    const b = basic(r.records);
    for (const k of ["win", "deal", "riichi", "call"]) assert.ok(b[k] >= 0 && b[k] <= 1);
    for (const f of r.flags) assert.ok(f.text && Number.isFinite(f.severity));
  }
});

// 麻雀の定石と逆の判定をしていないかの確認
function judge(hand, { turn = 8, riichi = true, oya = 2, dora = "1z", river = "19m1p29s34z" } = {}) {
  const ids = (str) => {
    const used = {};
    const out = [];
    for (const [, d, su] of str.matchAll(/(\d+)([mpsz])/g)) for (const n of d) {
      const t = "mpsz".indexOf(su) * 9 + Number(n) - 1;
      used[t] ??= t < 27 && t % 9 === 4 ? 1 : 0; // 赤は使わない
      out.push(t * 4 + used[t]++);
    }
    return out;
  };
  const kyoku = { round: 1, honba: 0, sticks: 0, oya, scores: [25000, 25000, 25000, 25000] };
  const st = initState({ haipai: [ids(hand), [], [], []], scores: kyoku.scores, sticks: 0, doraInd: ids(dora) });
  st.wall = 70 - turn * 4;
  st.rivers[0] = ids("5566677z").slice(0, turn - 1).map((tile) => ({ tile }));
  st.rivers[riichi ? 1 : 2] = ids(river).map((tile) => ({ tile }));
  if (riichi) st.riichi[1] = { turn: 7 };
  return evaluateDiscards(makeContext({ aka: true, hanchan: true }, kyoku, st, 0), { deep: true });
}

test("押し引き：良形聴牌は押す、遠い安手は降りる", () => {
  assert.equal(judge("234m456p67s99s234s1z").verdict, "押し");
  assert.equal(judge("234m678p13s456s99m1z", { oya: 1 }).verdict, "降り");
  assert.equal(judge("147m258p13s4579s1z2z").verdict, "降り");
  assert.equal(judge("123m46p789s35s99m1z2z", { turn: 9 }).verdict, "降り");
});

test("聴牌判断：先制の聴牌は立直を推奨", () => {
  assert.equal(judge("234m456p67s99s234s1z", { riichi: false }).best.mode, "riichi");
  assert.equal(judge("234m678p13s456s99m1z", { riichi: false }).best.mode, "riichi");
});

const idsOf = (str) => {
  const used = {};
  const out = [];
  for (const [, d, su] of str.matchAll(/(\d+)([mpsz])/g)) for (const n of d) {
    const t = "mpsz".indexOf(su) * 9 + Number(n) - 1;
    used[t] ??= t < 27 && t % 9 === 4 ? 1 : 0;
    out.push(t * 4 + used[t]++);
  }
  return out;
};
function position(hand, melds, { round, oya, scores }) {
  const kyoku = { round, honba: 0, sticks: 0, oya, scores };
  const st = initState({ haipai: [idsOf(hand), [], [], []], scores, sticks: 0, doraInd: idsOf("3s") });
  st.melds[0] = melds;
  return makeContext({ aka: true, hanchan: false }, kyoku, st, 0);
}

test("最終局の親トップは、打点より聴牌を優先する", () => {
  const pon = (t) => ({ type: "pon", t, tiles: [t * 4, t * 4 + 1, t * 4 + 2] });
  const ctx = position("78p2s77s", [pon(33), pon(28), pon(25)], { round: 3, oya: 0, scores: [38300, 100, 36600, 25000] });
  const res = evaluateDiscards(ctx);
  assert.equal(res.endsGame, true);
  assert.equal(res.best.shanten, 0);
});

test("三色の目がある鳴きを「役なし」としない", () => {
  const ctx = position("24445m89m77899p79s", [], { round: 1, oya: 2, scores: [25000, 25000, 25000, 25000] });
  const r = evaluateCall(ctx, idsOf("3m")[0], 3);
  assert.notEqual(r.reason, "鳴くと役がなくなる");
});

// 親の立直（宣言牌は7筒、3索は現物）に、中のみの聴牌で4筒を持ってきた場面
function dealerRiichi() {
  const id = (s, k = 0) => (s === "z" ? 27 : "mps".indexOf(s[0]) * 9 + Number(s[1]) - 1) * 4 + k;
  const tile = (t, k = 0) => t * 4 + k;
  const st = initState({ haipai: [[], [], [], []], scores: [25000, 9000, 31000, 35000], sticks: 0, doraInd: [id("m4")] });
  st.melds[3] = [{ type: "pon", t: 33, tiles: [132, 133, 134] }];
  st.hands[3] = ["p4", "p6", "p7", "p8", "s1", "s2", "s3", "s4"].map((x) => id(x)).concat(id("s3", 1), tile(31, 0), tile(31, 1));
  st.rivers[2] = [{ tile: id("p7", 1) }];
  st.passed[2] = new Set([id("s3") >> 2]);
  st.riichi[2] = { turn: 1 };
  st.wall = 30;
  const kyoku = { oya: 2, round: 6, honba: 0, scores: st.scores };
  return { st, ctx: makeContext({ aka: true, hanchan: true }, kyoku, st, 3) };
}

test("片筋と、1の安全は4で決まることを言葉にする", () => {
  const { st } = dealerRiichi();
  assert.match(sujiTrap(st, 2, 12), /4筒は片筋（1筒・4筒待ち/);
  assert.match(sujiTrap(st, 2, 9), /安全を決めるのは4筒/);
  assert.equal(sujiTrap(st, 2, 15), null); // 現物
});

test("親の立直に安い手の聴牌は、危険牌を押さない", () => {
  const { ctx } = dealerRiichi();
  const res = evaluateDiscards(ctx);
  assert.equal(res.verdict, "降り");
  assert.equal(res.best.danger, 0);
});

test("練習：牌譜の場面が問題になり、点数は0〜100で推奨が100点", () => {
  const game = parseMjlog(makeGame(3, false), sampleId(1));
  const list = problemsFrom(game.id, game, 0, new Set());
  assert.ok(list.length > 10);
  assert.equal(new Set(list.map((q) => q.id)).size, list.length);
  for (const q of list.slice(0, 40)) {
    const kyoku = game.kyokus[q.kyoku];
    const p = decisionPoints(kyoku, 0).points.find((x) => x.kind === "discard" && x.index === q.index);
    const ctx = makeContext(game, kyoku, p.state, 0);
    const res = evaluateDiscards(ctx);
    const scores = scoreDiscards(res, ctx.threats.length > 0);
    assert.equal(scores.get(res.best.t).total, 100);
    for (const s of scores.values()) for (const v of Object.values(s)) assert.ok(v === null || (v >= 0 && v <= 100));
    for (const t of scores.keys()) assert.ok(Array.isArray(matchTips(featuresOf(ctx, res, t))));
  }
});

test("練習：親立直の場面では守りの点が現物100、当てはまる考え方が出る", () => {
  const { ctx } = dealerRiichi();
  const res = evaluateDiscards(ctx);
  const scores = scoreDiscards(res, true);
  assert.equal(scores.get(res.best.t).guard, 100);
  const tips = matchTips(featuresOf(ctx, res, 12));
  assert.ok(tips.some((x) => x.tag === "押し引き"));
  for (const x of TIPS) assert.match(x.url, /^https:\/\//);
});

test("コメント：どの分析にも文が出て、数が少ないときは言い切らない", () => {
  const game = parseMjlog(makeGame(3, false), sampleId(1));
  const r = analyzeGame(game, 0);
  const b = basic(r.records);
  const texts = [overallComment(b, mergeStats([r.stat]), 1, STYLES.鳴き型.target), compareComment(b, STYLES.面前型.target, "面前型"), callComment(r.records), conditionComment(r.records), dayComment([r]),
    placeComment(gameSummary([r.game])), haipaiComment(detail(r.records).haipai), ...["和了", "立直", "副露", "守備", "流局"].map((n) => sectionComment(n, r.records))];
  for (const t of texts) assert.ok(t.length > 5 && !/NaN|undefined|null/.test(t), t);
  assert.match(overallComment(b, r.stat, 1, STYLES.バランス型.target), /参考/);
  const { ctx } = dealerRiichi();
  const res = evaluateDiscards(ctx);
  const scores = scoreDiscards(res, true);
  for (const t of scores.keys()) assert.ok(!/NaN|undefined/.test(pickComment(res, scores, t, true)));
  assert.match(pickComment(res, scores, res.best.t, true), /推奨と同じ/);
});

test("型の比重：混ぜると中間になり、配分で点が変わる", () => {
  const half = blendStyle({ 面前型: 5, 鳴き型: 5 });
  assert.ok(Math.abs(half.target.call - (STYLES.面前型.target.call + STYLES.鳴き型.target.call) / 2) < 1e-9);
  assert.equal(blendStyle({}).target.call, STYLES.バランス型.target.call);
  assert.equal(styleLabel({ 面前型: 3, 打点型: 1 }), "面前型75%・打点型25%");
  const fast = { speed: 100, value: 20, guard: null, total: 60 };
  assert.ok(styleScore(fast, STYLES.鳴き型.mix) > styleScore(fast, STYLES.打点型.mix));
  assert.equal(nearestStyle({ win: 0.23, deal: 0.13, riichi: 0.15, call: 0.45, winPoints: 5000 }), "鳴き型");
});

test("攻守の比重：攻めに寄せると目安の放銃率が上がり、危険で速い打牌の点が上がる", () => {
  const attack = blendStyle({ バランス型: 10, lean: 5 }), defend = blendStyle({ バランス型: 10, lean: -5 });
  assert.ok(attack.target.deal > defend.target.deal && attack.target.riichi > defend.target.riichi);
  const risky = { speed: 100, value: 80, guard: 20, total: 70 }, safe = { speed: 20, value: 30, guard: 100, total: 70 };
  assert.ok(styleScore(risky, attack.mix) > styleScore(safe, attack.mix));
  assert.ok(styleScore(risky, defend.mix) < styleScore(safe, defend.mix));
  assert.equal(styleLabel({ 面前型: 1, lean: -3 }), "面前型・守り寄り3");
});

test("卓の分類：GOのtypeから般・上級・特上・鳳凰を読み、卓×段位で全員を集計する", () => {
  const xml = makeGame(3, false);
  const at = (type) => parseMjlog(xml.replace('<GO type="9"', `<GO type="${type}"`), sampleId(1));
  assert.deepEqual([0x09, 0x89, 0x29, 0xa9].map((t) => at(t).level), ["般", "上", "特", "鳳"]);
  const rows = danRows([at(0x09), at(0xa9)]);
  assert.equal(rows.reduce((s, r) => s + r.games, 0), 8);
  assert.equal(rows[0].level, "般");
  assert.equal(rows[rows.length - 1].level, "鳳");
  // 全員の集計は、解析側の自分の成績と一致する
  const game = at(0x09);
  const mine = basic(analyzeGame(game, 0).records);
  const one = danRows([{ ...game, dans: ["天鳳位", "四段", "四段", "四段"] }]).find((r) => r.dan === "天鳳位");
  for (const k of ["n", "win", "deal", "riichi", "call", "delta"]) assert.equal(one[k], mine[k], k);
  const lv = levelRows([analyzeGame(at(0xa9), 0)]);
  assert.equal(lv[0].label, "鳳凰卓");
  assert.match(levelComment(lv), /鳳凰卓だけ/);
});

test("牌譜再生：全局を最後まで再生でき、卓の牌の枚数が合う", () => {
  const game = parseMjlog(makeGame(3, false), sampleId(1));
  assert.equal((TILE_SPRITE.match(/<symbol /g) || []).length, 37);
  for (const kyoku of game.kyokus) {
    const frames = replayFrames(kyoku);
    assert.equal(frames[0].type, "start");
    assert.equal(frames.at(-1).type, "end");
    for (const f of frames) {
      const st = f.state;
      const all = [...st.hands.flat(), ...st.rivers.flat().filter((d) => !d.called).map((d) => d.tile), ...st.melds.flat().flatMap((m) => m.tiles)];
      assert.equal(new Set(all).size, all.length, "同じ牌が2か所にある");
      const svg = tableSvg(game, kyoku, st, 2, { open: true, banner: f.banner, actor: f.actor });
      assert.doesNotMatch(svg, /NaN|undefined/);
    }
    assert.match(resultHtml(game, kyoku), /ロン|ツモ|流局/);
  }
});

// CPU4人で1ゲーム打たせる
function cpuGame(seed, strength) {
  const rnd = makeRng(seed + 7);
  const profiles = [0, 1, 2, 3].map((i) => ({ strength, style: AI_STYLES[(seed + i) % AI_STYLES.length] }));
  const gen = playGame({ hanchan: false, rnd: makeRng(seed), names: ["a", "b", "c", "d"] });
  let r = gen.next();
  while (!r.done) {
    const y = r.value;
    let input;
    if (y.type === "turn") input = aiTurn(y.view, y, profiles[y.seat], rnd);
    else if (y.type === "react") input = Object.fromEntries(Object.entries(y.offers).map(([q, o]) => [q, aiReact(y.view, Number(q), o, y.tile, y.from, profiles[q], rnd)]));
    r = gen.next(input);
  }
  return r.value;
}

test("まるごと分析：全場面を数え、重い順に5つまで、同じ打牌や同じ局の同じ指摘はまとめる", () => {
  let scenes = 0;
  for (const s of [3, 4, 5, 6, 7]) {
    const r = analyzeGame(s === 3 ? parseMjlog(makeGame(3, false), sampleId(1)) : cpuGame(s, 0).game, 0);
    assert.ok(r.records.every((k) => k.spots >= 0) && r.records.reduce((n, k) => n + k.spots, 0) >= r.stat.turns + r.stat.callSpots);
    const rep = pickScenes(r), all = [...rep.picks, ...rep.rest];
    assert.ok(rep.picks.length <= 5);
    assert.deepEqual(all.map((x) => x.weight), all.map((x) => x.weight).sort((a, b) => b - a));
    assert.equal(new Set(all.map((x) => x.kyoku + "|" + x.index)).size, all.length);
    assert.equal(new Set(all.map((x) => x.kyoku + "|" + x.title)).size, all.length);
    assert.ok(all.every((x) => x.title && Number.isFinite(x.weight)));
    assert.ok(rep.unlucky.every((f) => r.records[f.kyoku].riichi));
    assert.doesNotMatch(reportComment(rep, 10), /undefined/);
    scenes += all.length;
  }
  assert.ok(scenes > 0);
  const records = [{ kyoku: 0, name: "東1局", riichi: true, spots: 1 }];
  const only = pickScenes({ records, flags: [{ kyoku: 0, index: 9, kind: "放銃", points: 8000, severity: 8000, loss: 0 }] });
  assert.equal(only.picks.length, 0);
  assert.equal(only.unlucky.length, 1);
});

test("牌山を開く：先のツモが場の牌と重ならず、残り枚数に収まる", () => {
  for (const game of [parseMjlog(makeGame(3, false), sampleId(1)), ...[4, 5, 6].map((s) => cpuGame(s, 1).game)]) {
    for (const kyoku of game.kyokus) {
      for (const f of replayFrames(kyoku)) {
        const st = f.state, ahead = drawsAhead(kyoku, f.index);
        const seen = [...st.hands.flat(), ...st.rivers.flat().filter((d) => !d.called).map((d) => d.tile), ...st.melds.flat().flatMap((m) => m.tiles), ...st.doraInd];
        assert.equal(new Set([...seen, ...ahead.map((a) => a.tile)]).size, seen.length + ahead.length);
        assert.ok(ahead.length <= st.wall, `${ahead.length} > ${st.wall}`);
        assert.doesNotMatch(tableSvg(game, kyoku, st, 0, { open: true, ahead }), /NaN|undefined/);
        assert.doesNotMatch(tableSvg(game, kyoku, st, 0, { wall: true, hideOwn: true }), /NaN|undefined/);
      }
    }
  }
});

test("対局：CPU同士で最後まで打てて、記録を読み直すと同じ内容になる", () => {
  for (const [seed, strength] of [[1, 0], [2, 1], [3, 2]]) {
    const out = cpuGame(seed, strength);
    const game = parseMjlog(out.xml, "20270101cpu");
    assert.ok(game.cpu && game.level === "練");
    assert.equal(game.final.reduce((a, b) => a + b, 0), 100000);
    assert.deepEqual(game.kyokus.map((k) => k.events), out.game.kyokus.map((k) => k.events));
    assert.deepEqual(game.kyokus.map((k) => k.agari), out.game.kyokus.map((k) => k.agari));
    assert.ok(analyzeGame(game, 0).records.length === game.kyokus.length);
  }
});

test("対局：CPUの判断は、他家の手牌を差し替えても変わらない", () => {
  const gen = playGame({ rnd: makeRng(11), names: ["a", "b", "c", "d"] });
  let r = gen.next();
  while (r.value.type !== "turn") r = gen.next();
  const y = r.value;
  const profile = { strength: 2, style: "バランス型" };
  const first = aiTurn(y.view, y, profile, makeRng(1));
  const other = { ...y.view, st: { ...y.view.st, hands: y.view.st.hands.map((h, i) => (i === y.seat ? h : h.map(() => 0))) } };
  assert.deepEqual(aiTurn(other, y, profile, makeRng(1)), first);
});
