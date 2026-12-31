// 対局の演出（カットイン・粒・揺れ・効果音）。音はその場で合成し、外部の素材は使わない

let fxAudio = null;
/** 音は、ボタンを押した操作の中で一度だけ準備する（ブラウザの決まり） */
export function fxUnlock() {
  try {
    fxAudio ||= new (window.AudioContext || window.webkitAudioContext)();
    fxAudio.resume();
  } catch { /* 音が出せない環境 */ }
}

function tone(freq, dur, { type = "sine", gain = 0.12, at = 0, to = null } = {}) {
  const t = fxAudio.currentTime + at;
  const osc = fxAudio.createOscillator(), vol = fxAudio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  vol.gain.setValueAtTime(gain, t);
  vol.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(vol).connect(fxAudio.destination);
  osc.start(t);
  osc.stop(t + dur);
}
function noise(dur, { freq = 2500, gain = 0.2, at = 0 } = {}) {
  const t = fxAudio.currentTime + at;
  const buffer = fxAudio.createBuffer(1, Math.ceil(fxAudio.sampleRate * dur), fxAudio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const src = fxAudio.createBufferSource(), band = fxAudio.createBiquadFilter(), vol = fxAudio.createGain();
  src.buffer = buffer;
  band.type = "bandpass";
  band.frequency.value = freq;
  vol.gain.value = gain;
  src.connect(band).connect(vol).connect(fxAudio.destination);
  src.start(t);
}

const FX_SOUNDS = {
  tile: () => { noise(0.06, { freq: 2600, gain: 0.5 }); tone(190, 0.05, { gain: 0.1 }); },
  turn: () => tone(880, 0.07, { gain: 0.04 }),
  call: () => { noise(0.12, { freq: 1200, gain: 0.5 }); tone(440, 0.1, { type: "square", gain: 0.07 }); tone(660, 0.16, { type: "square", gain: 0.07, at: 0.08 }); },
  riichi: () => { tone(160, 0.55, { type: "sawtooth", gain: 0.09, to: 960 }); noise(0.3, { freq: 600, gain: 0.6, at: 0.5 }); tone(70, 0.5, { gain: 0.35, at: 0.5, to: 40 }); },
  win: () => {
    tone(110, 0.8, { gain: 0.4, to: 35 });
    noise(0.5, { freq: 900, gain: 0.7 });
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.6, { type: "triangle", gain: 0.1, at: 0.12 + i * 0.07 }));
  },
  big: () => {
    FX_SOUNDS.win();
    [784, 988, 1175, 1568, 2093].forEach((f, i) => tone(f, 0.9, { type: "triangle", gain: 0.08, at: 0.55 + i * 0.09 }));
    tone(65, 1.2, { gain: 0.35, at: 0.5, to: 30 });
  },
  draw: () => { tone(330, 0.3, { type: "triangle" }); tone(247, 0.45, { type: "triangle", at: 0.22 }); },
  start: () => { tone(98, 0.5, { gain: 0.3, to: 60 }); noise(0.25, { freq: 500, gain: 0.5 }); },
};
export function fxSound(name) {
  if (!fxAudio) return;
  try { FX_SOUNDS[name](); } catch { /* 音が出せない環境 */ }
}

function layer(box, cls, html, life) {
  const node = document.createElement("div");
  node.className = cls;
  node.innerHTML = html;
  box.append(node);
  setTimeout(() => node.remove(), life);
  return node;
}

/** 帯と大きな文字。rel は 0=自分 1=下家 2=対面 3=上家、text と sub はこのアプリが作る文字だけを渡す */
export function fxCutIn(box, { kind, text, sub = "", rel = 0, life = 1100 }) {
  if (!box) return;
  layer(box, `cut cut-${kind} from${rel}`, `<div class="band"></div><div class="word">${text}</div>${sub ? `<div class="sub">${sub}</div>` : ""}`, life);
}

export function fxBurst(box, count = 40) {
  if (!box) return;
  const colors = ["#ffd54a", "#ffefb0", "#ff5a36", "#ffffff"];
  const bits = Array.from({ length: count }, (_, i) => {
    const angle = Math.random() * Math.PI * 2, far = 90 + Math.random() * 260;
    return `<i style="--x:${Math.round(Math.cos(angle) * far)}px;--y:${Math.round(Math.sin(angle) * far)}px;--d:${(Math.random() * 0.25).toFixed(2)}s;background:${colors[i % colors.length]}"></i>`;
  }).join("");
  layer(box, "burst", `<b class="rays"></b>${bits}`, 1700);
}

export function fxShake(node) {
  if (!node) return;
  node.classList.remove("shake");
  void node.offsetWidth; // もう一度アニメーションさせる
  node.classList.add("shake");
}

/** 和了の格（満貫以上のとき）。なければ空 */
export function fxRank(agari) {
  if (agari.yakuman.length) return "役満";
  const han = agari.yaku.reduce((s, y) => s + y.han, 0);
  if (han >= 13) return "数え役満";
  if (han >= 11) return "三倍満";
  if (han >= 8) return "倍満";
  if (han >= 6) return "跳満";
  if (han >= 5 || (han === 4 && agari.fu >= 40) || (han === 3 && agari.fu >= 70)) return "満貫";
  return "";
}
