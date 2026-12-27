// 打ち方の型。比重を混ぜて、成績の比較と打牌の採点に使う。
// バランス型の数字は鳳凰卓（2023年）の公開値。ほかの型の数字と採点の配分は、このアプリで決めた目安（実測ではない）
export const STYLES = {
  バランス型: { target: { win: 0.211, deal: 0.124, riichi: 0.184, call: 0.326, winPoints: 5789 }, mix: { speed: 20, value: 20, guard: 20, total: 40 } },
  面前型: { target: { win: 0.205, deal: 0.115, riichi: 0.22, call: 0.24, winPoints: 6300 }, mix: { speed: 30, value: 20, guard: 20, total: 30 } },
  鳴き型: { target: { win: 0.23, deal: 0.13, riichi: 0.15, call: 0.42, winPoints: 5100 }, mix: { speed: 50, value: 10, guard: 10, total: 30 } },
  打点型: { target: { win: 0.19, deal: 0.13, riichi: 0.2, call: 0.28, winPoints: 6800 }, mix: { speed: 10, value: 50, guard: 10, total: 30 } },
};
export const DEFAULT_WEIGHTS = { バランス型: 10, 面前型: 0, 鳴き型: 0, 打点型: 0 };

/** 守り（-1）〜攻め（+1）。weights.lean は -5〜5 */
export const leanOf = (weights) => Math.max(-5, Math.min(5, weights?.lean || 0)) / 5;
export const leanLabel = (weights) => {
  const n = Math.round(leanOf(weights) * 5);
  return n ? `${n > 0 ? "攻め" : "守り"}寄り${Math.abs(n)}` : "攻守は中間";
};

/** 型ごとの割合（合計1）。すべて0ならバランス型 */
export function styleShares(weights) {
  const names = Object.keys(STYLES);
  const total = names.reduce((s, n) => s + (weights?.[n] || 0), 0);
  return names.map((name) => ({ name, share: total ? (weights[name] || 0) / total : name === "バランス型" ? 1 : 0 }));
}

export function styleLabel(weights) {
  const used = styleShares(weights).filter((x) => x.share > 0);
  const types = used.length === 1 ? used[0].name : used.map((x) => `${x.name}${Math.round(x.share * 100)}%`).join("・");
  return leanOf(weights) ? `${types}・${leanLabel(weights)}` : types;
}

export function blendStyle(weights) {
  const out = { target: {}, mix: {} };
  for (const { name, share } of styleShares(weights)) {
    for (const part of ["target", "mix"]) {
      for (const [k, v] of Object.entries(STYLES[name][part])) out[part][k] = (out[part][k] || 0) + v * share;
    }
  }
  // 攻めに寄せると和了・立直・放銃が増え、守りの配分が下がる。守りに寄せると逆（配分はこのアプリで決めた目安）
  const a = leanOf(weights);
  out.target.win += 0.012 * a;
  out.target.deal += 0.018 * a;
  out.target.riichi += 0.02 * a;
  out.mix.guard += a < 0 ? 40 * -a : -0.8 * out.mix.guard * a;
  out.mix.speed *= 1 + 0.3 * a;
  out.mix.value *= 1 + 0.3 * a;
  out.mix.total *= 1 - 0.3 * Math.max(0, -a);
  return out;
}

/** 4つの視点の点数を、型の配分で1つにする。攻めがなく守りが無いときは残りで配分 */
export function styleScore(s, mix) {
  let sum = 0, w = 0;
  for (const [k, v] of Object.entries(mix)) {
    if (s[k] === null) continue;
    sum += s[k] * v;
    w += v;
  }
  return Math.round(sum / w);
}

/** いまの成績がいちばん近い型 */
export function nearestStyle(b) {
  const scale = { win: 0.03, deal: 0.02, riichi: 0.05, call: 0.08, winPoints: 900 };
  const dist = (t) => Object.entries(scale).reduce((s, [k, u]) => s + (b[k] === null ? 0 : ((b[k] - t[k]) / u) ** 2), 0);
  return Object.keys(STYLES).sort((a, c) => dist(STYLES[a].target) - dist(STYLES[c].target))[0];
}
