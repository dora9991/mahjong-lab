// 分析ごとのひとことコメント。数字から決まった規則で作る。回数が少ないときは言い切らない
import { basic, callQuality, byDayOrder, rate } from "./stats.js";
import { tileName } from "./tiles.js";
import { nearestStyle } from "./styles.js";

const p1 = (v) => (v * 100).toFixed(1) + "%";
const yen = (v) => (v >= 0 ? "+" : "−") + Math.abs(Math.round(v / 10) * 10).toLocaleString("ja-JP") + "点";
const HOUOU_DEAL = 0.124;
const RATE_NAMES = { win: "和了率", deal: "放銃率", riichi: "立直率", call: "副露率" };

export function overallComment(b, st, games, target) {
  if (!b.n) return "";
  const good = [], focus = [];
  if (b.win >= 0.2) good.push(`和了率${p1(b.win)}はしっかり取れています`);
  if (b.deal <= 0.13) good.push(`放銃率${p1(b.deal)}は抑えられています`);
  const eff = st.effChecked ? st.effMatch / st.effChecked : null;
  if (eff !== null && eff >= 0.8) good.push("牌効率はよく合っています");
  if (b.deal > target.deal + 0.02) focus.push("立直を受けたときの押し引き");
  if (b.call > target.call + 0.09) focus.push("鳴く場面の選び方（遠くて安い鳴きを減らす）");
  if (b.riichi < target.riichi - 0.04 && b.call <= target.call + 0.09) focus.push("聴牌したときの立直判断");
  if (eff !== null && eff < 0.7) focus.push("受け入れを広く取る打牌");
  const lead = games < 10 ? `まだ${games}戦なので傾向は参考程度ですが、` : "";
  return `${lead}${good.length ? good.slice(0, 2).join("。") : "いまは数字を集めている段階です"}。${focus.length ? `次に見直すなら「${focus[0]}」が効きそうです。` : "大きく崩れているところは見当たりません。"}`;
}

export function agreementComment(st) {
  const items = [["牌効率", st.effMatch, st.effChecked], ["押し引き", st.pushAgree, st.pushSpots], ["聴牌判断", st.tenpaiAgree, st.tenpaiSpots], ["鳴き判断", st.callAgree, st.callSpots]]
    .filter(([, , n]) => n >= 5).map(([name, ok, n]) => ({ name, v: ok / n, n })).sort((a, b) => a.v - b.v);
  if (!items.length) return "判定できた場面がまだ少ないので、比べるのはもう少し先です。";
  const low = items[0];
  if (low.v >= 0.85) return "どの判断もアプリの推定とよく合っています。違う場面は「気になる局面」で理由を思い出してみてください。";
  return `いちばん差があるのは${low.name}（${p1(low.v)}・${low.n}場面）です。「気になる局面」で${low.name}を3件だけ見直すのがおすすめです。`;
}

export function compareComment(b, target, label) {
  if (!b.n) return "";
  const diffs = Object.entries(RATE_NAMES).filter(([k]) => b[k] !== null)
    .map(([k, name]) => ({ name, v: b[k], ref: target[k], gap: (b[k] - target[k]) / target[k] }))
    .filter((d) => Math.abs(d.gap) >= 0.2).sort((a, c) => Math.abs(c.gap) - Math.abs(a.gap)).slice(0, 2);
  const side = b.deal > HOUOU_DEAL + 0.02 ? "攻め寄り" : b.deal < HOUOU_DEAL - 0.02 ? "守り寄り" : "攻守は中間";
  const near = `いまの数字は${nearestStyle(b)}にいちばん近く、放銃率で見ると${side}です。`;
  const tail = b.n < 200 ? `（${b.n}局では偶然の幅が大きいので、200局を超えてから判断してください）` : "";
  if (!diffs.length) return `${near}${label}の目安と大きく離れた数字はありません。${tail}`;
  return `${near}${label}の目安と比べると、` + diffs.map((d) => `${d.name}は${d.gap > 0 ? "高め" : "低め"}（${p1(d.v)}と${p1(d.ref)}）`).join("、") + `です。型に合わせること自体が目的ではないので、理由を説明できるかを確かめてください。${tail}`;
}

export function callComment(recs) {
  const cells = callQuality(recs).filter((c) => c.n);
  if (!cells.length) return "まだ鳴いた局がありません。";
  const total = cells.reduce((s, c) => s + c.n, 0);
  const worst = [...cells].sort((a, b) => a.delta - b.delta)[0];
  const best = [...cells].sort((a, b) => b.delta - a.delta)[0];
  const out = [];
  if (best.delta > 0) out.push(`「${best.label}」の鳴き（${best.n}回）は平均${yen(best.delta)}で、うまくいっています。`);
  if (worst !== best && worst.delta < 0) out.push(`「${worst.label}」（${worst.n}回）は平均${yen(worst.delta)}です。この形のときは一度スルーを考えてみてください。`);
  if (!out.length) out.push("鳴いた局の収支は、いまのところどの形も大きく偏っていません。");
  if (total < 30) out.push("回数が少ないので、まだ仮の見立てです。");
  return out.join("");
}

export function dayComment(results) {
  const [first, mid, late] = byDayOrder(results);
  const tail = [late, mid].find((g) => g.games >= 5);
  if (first.games < 5 || !tail) return "比べられる数がまだありません（各区分で5戦以上が目安です）。";
  const d = tail.place - first.place;
  if (d >= 0.2) return `${tail.label}は平均順位が${d.toFixed(2)}下がっています。疲れが出ているかもしれないので、区切る回数を決めるのがおすすめです。`;
  if (d <= -0.2) return `${tail.label}のほうが平均順位がよいです。打ち始めに慎重さが足りていないかもしれません。`;
  return "何戦目かによる大きな差は見えません。";
}

export function conditionComment(recs) {
  const pairs = [["親番", (r) => r.dealer, "子番", (r) => !r.dealer], ["鳴いた局", (r) => r.called, "鳴かなかった局", (r) => !r.called], ["東場", (r) => r.round < 4, "南場以降", (r) => r.round >= 4]];
  const list = pairs.map(([a, fa, b, fb]) => ({ a, b, x: basic(recs.filter(fa)), y: basic(recs.filter(fb)) }))
    .filter((q) => q.x.n >= 5 && q.y.n >= 5).map((q) => ({ ...q, gap: q.x.delta - q.y.delta }))
    .sort((p, q) => Math.abs(q.gap) - Math.abs(p.gap));
  if (!list.length) return "条件ごとに比べるには、局数がまだ足りません。";
  const q = list[0];
  const [hi, lo] = q.gap >= 0 ? [[q.a, q.x], [q.b, q.y]] : [[q.b, q.y], [q.a, q.x]];
  return `いちばん差があるのは、${hi[0]}（平均${yen(hi[1].delta)}・${hi[1].n}局）と${lo[0]}（平均${yen(lo[1].delta)}・${lo[1].n}局）です。${recs.length < 200 ? "局数が少ないので参考程度に。" : ""}`;
}

export function sectionComment(name, recs) {
  const wins = recs.filter((r) => r.won), deals = recs.filter((r) => r.dealt);
  const share = (a, f) => rate(a.filter(f).length, a.length);
  if (name === "和了") {
    if (wins.length < 3) return `和了が${wins.length}回なので、傾向はまだ言えません。`;
    const open = share(wins, (r) => r.winStyle === "副露"), big = share(wins, (r) => r.winPoints >= 7900);
    return `和了の${p1(open)}が鳴き、満貫以上は${p1(big)}です。${open >= 0.6 && big < 0.25 ? "速さで取れている一方、打点が伸びにくい形です。" : ""}`;
  }
  if (name === "立直") {
    const r = recs.filter((x) => x.riichi && x.riichiInfo);
    if (r.length < 3) return `立直が${r.length}回なので、傾向はまだ言えません。`;
    const good = share(r, (x) => x.riichiInfo.good), first = share(r, (x) => x.riichiInfo.first);
    return `立直の${p1(good)}が良形、${p1(first)}が先制です。${first < 0.6 ? "追いかける立直が多めです。打点と待ちを確かめてから打つと安定します。" : "先制で打てています。"}`;
  }
  if (name === "副露") {
    const c = recs.filter((r) => r.called);
    if (c.length < 3) return `鳴いた局が${c.length}回なので、傾向はまだ言えません。`;
    const w = share(c, (r) => r.won), d = share(c, (r) => r.dealt);
    return `鳴いた局の和了率は${p1(w)}、放銃率は${p1(d)}です。${d > 0.18 ? "鳴いた後に守りにくくなっているかもしれません。安全牌を残す意識が効きます。" : w >= 0.3 ? "鳴きが和了に結びついています。" : "鳴いても和了りきれない局が多めです。"}`;
  }
  if (name === "守備") {
    if (deals.length < 3) return `放銃が${deals.length}回なので、傾向はまだ言えません。`;
    const toR = share(deals, (r) => r.dealTo === "立直"), far = share(deals.filter((r) => r.dealShanten !== null), (r) => r.dealShanten >= 2);
    return `放銃の${p1(toR)}が立直に対してです。${far !== null && far >= 0.3 ? `2向聴以上からの放銃が${p1(far)}あり、ここは減らせる余地があります。` : "手が遠いまま打ち込むことは少なめです。"}`;
  }
  const draws = recs.filter((r) => r.tenpaiAtDraw !== undefined);
  if (draws.length < 3) return `流局が${draws.length}回なので、傾向はまだ言えません。`;
  const t = share(draws, (r) => r.tenpaiAtDraw);
  return `流局の${p1(t)}で聴牌しています。${t < 0.35 ? "終盤、安全に聴牌を取れる場面を逃していないか見てみてください。" : "終盤もよく粘れています。"}`;
}

export function placeComment(g) {
  if (g.games < 10) return `${g.games}戦なので、順位の型はまだ分かりません。`;
  const [a, b, c, d] = g.places.map((n) => n / g.games);
  if (b + c >= 0.6) return `2位と3位で${p1(b + c)}です。大きく崩れない一方、トップを取りきる場面が少なめかもしれません。`;
  if (a >= 0.3 && d >= 0.3) return "1位と4位が多い、振れ幅の大きい形です。";
  return d <= 0.2 ? `ラス率${p1(d)}はよく抑えられています。` : `ラス率は${p1(d)}です。南場でラス目に近いときの打ち方を見直すと効きます。`;
}

export function yakuComment(yaku, wins) {
  const main = yaku.filter((y) => !["ドラ", "赤ドラ", "裏ドラ"].includes(y.name)).slice(0, 2);
  if (wins < 3 || !main.length) return `和了が${wins}回なので、役の傾向はまだ言えません。`;
  return `よく使っている役は${main.map((y) => y.name).join("と")}です。ほかの形（目標の形）が見えた場面でも、同じ役に寄せていないかを確かめると幅が広がります。`;
}

export function haipaiComment(rows) {
  const sum = (f) => rows.filter(f).reduce((s, h) => ({ n: s.n + h.n, win: s.win + h.win * h.n, deal: s.deal + h.deal * h.n }), { n: 0, win: 0, deal: 0 });
  const bad = sum((h) => h.s >= 4);
  if (bad.n < 10) return "悪い配牌の局がまだ少ないので、比べるのはもう少し先です。";
  const d = bad.deal / bad.n;
  return `4向聴以上の配牌では、和了率${p1(bad.win / bad.n)}・放銃率${p1(d)}です。${d > 0.12 ? "悪い配牌の局は、早めに守りへ切り替えると失点が減ります。" : "悪い配牌を無理せず扱えています。"}`;
}

export function flagsComment(flags) {
  if (!flags.length) return "気になる局面はありません。";
  const n = new Map();
  for (const f of flags) n.set(f.kind, (n.get(f.kind) || 0) + 1);
  const top = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  return `いちばん多いのは「${top[0]}」の${top[1]}件です。全部見直す必要はありません。上から3件で十分です。`;
}

// 選んだ打牌と推奨を言葉で比べる（練習と局面検討で使う）
export function pickComment(res, scores, pick, hasThreat) {
  const mine = res.cands.find((c) => c.t === pick), best = res.best;
  const s = scores.get(pick);
  if (mine === best) {
    const why = [];
    if (s.speed === 100) why.push("受け入れが最も広い");
    if (s.value === 100) why.push("打点の見込みが最も高い");
    if (hasThreat && s.guard >= 90) why.push("安全度が高い");
    return `推奨と同じ打牌です。${why.length ? why.join("、") + "選択です。" : "速さ・打点・守りの釣り合いがよい選択です。"}`;
  }
  const diff = [];
  if (mine.shanten !== best.shanten) diff.push(`手が${Math.abs(mine.shanten - best.shanten)}段階${mine.shanten > best.shanten ? "戻る" : "進む"}`);
  else if (mine.ukeire !== best.ukeire) diff.push(`受け入れが${Math.abs(mine.ukeire - best.ukeire)}枚${mine.ukeire > best.ukeire ? "多い" : "少ない"}`);
  const v = Math.round((mine.value - best.value) / 100) * 100;
  if (Math.abs(v) >= 500) diff.push(`打点の見込みが約${Math.abs(v).toLocaleString("ja-JP")}点${v > 0 ? "高い" : "低い"}`);
  const d = (mine.danger - best.danger) * 100;
  if (hasThreat && Math.abs(d) >= 1) diff.push(`放銃率の目安が${Math.abs(d).toFixed(1)}%${d > 0 ? "高い" : "低い"}`);
  const end = s.total >= 93 ? "価値はほぼ同じなので、状況と好みで選べます。"
    : s.total >= 75 ? "悪くない選択ですが、少し損をする見込みです。"
    : hasThreat && d >= 3 ? "危険を負うわりに見返りが小さい場面です。"
    : "推奨との違いがどこから来るか、一度考えてみてください。";
  return `推奨の${tileName(best.t)}と比べて、${diff.length ? diff.join("、") : "大きな違いはありませんが期待値に差があり"}${diff.length ? "打牌です。" : "ます。"}${end}`;
}
