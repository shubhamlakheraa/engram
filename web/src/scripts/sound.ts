import { mem } from "./state";

// Opt-in generative sound. A low chord whose clarity follows `mem.strength`:
// as the memory fades the upper voices drift out of tune and the filter
// closes; a review pulls them back into a clean chord.

let ctx: AudioContext | null = null;
let master: GainNode;
let filter: BiquadFilterNode;
let enabled = false;
let timer = 0;

interface Voice {
  osc: OscillatorNode;
  gain: GainNode;
  level: (s: number) => number;
  drift: number; // cents of detune when fully forgotten
}
const voices: Voice[] = [];

function build() {
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0;
  filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.6;
  filter.connect(master);
  master.connect(ctx.destination);

  const defs: [number, OscillatorType, (s: number) => number, number][] = [
    [110.0, "sine", () => 0.5, 0], // A2 — always there
    [164.81, "sine", (s) => 0.1 + 0.3 * s, -34], // E3
    [220.0, "triangle", (s) => 0.16 * s, 27], // A3
    [277.18, "sine", (s) => 0.16 * s * s, -46], // C#4 — only when the memory is strong
    [329.63, "sine", (s) => 0.1 * s * s * s, 39], // E4
  ];
  for (const [freq, type, level, drift] of defs) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(filter);
    osc.start();
    voices.push({ osc, gain, level, drift });
  }

  // Slow breathing so the drone never sits still.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.09;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.02;
  lfo.connect(lfoGain).connect(master.gain);
  lfo.start();
}

function follow() {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime;
  const s = Math.min(1, Math.max(0, mem.strength));
  filter.frequency.setTargetAtTime(170 + 2100 * s * s, t, 0.5);
  for (const v of voices) {
    v.gain.gain.setTargetAtTime(v.level(s), t, 0.6);
    v.osc.detune.setTargetAtTime(v.drift * (1 - s), t, 0.8);
  }
}

export function setSound(on: boolean) {
  if (on && !ctx) build();
  if (!ctx) return;
  enabled = on;
  const t = ctx.currentTime;
  if (on) {
    ctx.resume();
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0.1, t, 0.8);
    follow();
    timer = window.setInterval(follow, 90);
  } else {
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0, t, 0.25);
    window.clearInterval(timer);
  }
}

export const soundOn = () => enabled;

function blip(freq: number, at: number, dur: number, vol: number, type: OscillatorType = "sine") {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export function tick() {
  blip(1320, 0, 0.07, 0.025, "triangle");
}

export function chime(kind: "clean" | "hints" | "blank" | "accepted") {
  if (kind === "clean") {
    blip(659.25, 0, 0.5, 0.07);
    blip(880, 0.11, 0.8, 0.07);
  } else if (kind === "hints") {
    blip(554.37, 0, 0.6, 0.06);
    blip(659.25, 0.12, 0.6, 0.04);
  } else if (kind === "blank") {
    blip(220, 0, 0.7, 0.08);
    blip(196, 0.16, 0.9, 0.07);
  } else {
    blip(880, 0, 0.35, 0.05);
    blip(1108.73, 0.09, 0.35, 0.05);
    blip(1318.51, 0.18, 0.7, 0.05);
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!ctx || !enabled) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
}
