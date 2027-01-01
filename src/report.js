// 1対局の「まるごと分析」：全場面の指摘から、見直す価値の高いものだけを選ぶ

const REPORT_MAX = 5, REPORT_MIN = 450;

/** 指摘の重さ（点数のめやす）。打牌・鳴きの判断の差を主にし、結果だけの放銃は軽く見る */
function sceneWeight(f) {
  if (f.kind === "点数状況") return 10000;
  if (f.kind === "押し引き") return f.loss + (f.cheap ? 1500 : 600);
  if (f.kind === "放銃") return f.points * 0.25 + (f.hadSafe ? 1000 : 0);
  return f.kind === "鳴き" ? f.severity : f.loss;
}
const sceneTitle = (f) => ({
  点数状況: "和了ればトップで終わる場面",
  押し引き: f.over ? "降りたい場面" : "前に出られた場面",
  放銃: "放銃した場面",
  牌効率: "もっと早い切り方がある",
  聴牌判断: "立直かダマか",
  鳴き: f.called ? "鳴かなくてよさそう" : "鳴いてもよさそう",
})[f.kind];

/**
 * analyzeGame の結果から場面を選ぶ。
 * picks: 先に見る場面（重い順・最大5）／rest: そのほか／unlucky: 避けにくい放銃／good: よかった局
 */
export function pickScenes({ flags, records }, max = REPORT_MAX) {
  // 同じ打牌への指摘は1つにまとめる
  const at = new Map();
  for (const f of flags) {
    const key = f.kyoku + "|" + f.index;
    at.set(key, [...(at.get(key) || []), f]);
  }
  const unlucky = [];
  let scenes = [];
  for (const group of at.values()) {
    const judged = group.filter((f) => f.kind !== "放銃").sort((a, b) => sceneWeight(b) - sceneWeight(a));
    const deal = group.find((f) => f.kind === "放銃");
    if (deal && records[deal.kyoku].riichi) { unlucky.push(deal); if (!judged.length) continue; }
    const main = judged[0] || deal;
    scenes.push({
      ...main, title: sceneTitle(main), weight: group.reduce((s, f) => s + sceneWeight(f), 0), more: 0,
      dealPoints: deal?.points || 0, notes: judged.slice(1).map((f) => f.text),
    });
  }
  // 同じ局で続く同じ種類の指摘は、いちばん重い1つで代表させる
  scenes.sort((a, b) => b.weight - a.weight || a.kyoku - b.kyoku || a.index - b.index);
  const first = new Map();
  scenes = scenes.filter((s) => {
    const key = `${s.kyoku}|${s.title}`, head = first.get(key);
    if (head) { head.more++; return false; }
    first.set(key, s);
    return true;
  });
  for (const s of scenes) s.level = s.weight >= 3000 ? "大" : s.weight >= 1000 ? "中" : "小";
  const picks = scenes.filter((s) => s.weight >= REPORT_MIN).slice(0, max);

  const bad = new Set(flags.map((f) => f.kyoku));
  const good = records.filter((r) => !bad.has(r.kyoku)).flatMap((r) =>
    r.won ? [{ kyoku: r.kyoku, text: `${r.name}：${r.winPoints.toLocaleString("ja-JP")}点を和了。途中の判断にも指摘なし` }]
      : r.facedRiichi && !r.dealt && !r.riichi ? [{ kyoku: r.kyoku, text: `${r.name}：相手の立直に放銃せず、判断にも指摘なし` }] : []);
  return { picks, rest: scenes.filter((s) => !picks.includes(s)), unlucky, good: good.slice(0, 3) };
}

/** 総評。指摘の中身から、次の対局で意識することを1つだけ出す */
export function reportComment({ picks }, spots) {
  if (!picks.length) return `${spots}場面を調べて、大きく気になる場面はありませんでした。推定との差が小さい、安定した1戦です。`;
  const sum = new Map();
  for (const p of picks) sum.set(p.title, (sum.get(p.title) || 0) + p.weight);
  const top = [...sum.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const next = {
    和了ればトップで終わる場面: "最終局は、打つ前に「和了ればトップか」を確かめる",
    降りたい場面: "相手の立直が来たら、自分の手の点数と遠さを先に見る",
    前に出られた場面: "聴牌や良い一向聴なら、降りる前に一度だけ押せないか考える",
    放銃した場面: "切る前に、手の中の現物を先に探す",
    もっと早い切り方がある: "孤立した牌と、受け入れが減る牌を見比べてから切る",
    立直かダマか: "聴牌したら、待ちの枚数と打点を見てから立直を決める",
    鳴かなくてよさそう: "鳴く前に「手が進むか・役があるか」を1秒だけ確かめる",
    鳴いてもよさそう: "役があって手が進む牌は、出る前に鳴くと決めておく",
  }[top];
  return `いちばん影響が大きかったのは「${top}」です。次の対局で意識することは1つだけ：${next}。`;
}
