import { ScrollTrigger } from "gsap/ScrollTrigger";
import gsap from "gsap";
import { mem, env } from "./state";
import { retrievability } from "./fsrs";
import { chime } from "./sound";

// The solution the reader "wrote" on day 0. It is rendered one character at a
// time so individual pieces can be forgotten as recall drops.
const CODE = `class Solution:
    def trap(self, height: List[int]) -> int:
        left, right = 0, len(height) - 1
        left_max = right_max = water = 0

        while left < right:
            if height[left] < height[right]:
                left_max = max(left_max, height[left])
                water += left_max - height[left]
                left += 1
            else:
                right_max = max(right_max, height[right])
                water += right_max - height[right]
                right -= 1

        return water`;

const KEYWORDS = new Set(["class", "def", "while", "if", "else", "return"]);
const BUILTINS = new Set(["max", "len", "int", "List", "self"]);

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

interface Glyph {
  el: HTMLElement;
  threshold: number;
  gone: boolean;
}

function renderCode(host: HTMLElement): Glyph[] {
  const rand = seeded(42);
  const glyphs: Glyph[] = [];
  const lines = CODE.split("\n");

  lines.forEach((line, li) => {
    const row = document.createElement("span");
    row.className = "code__line";
    const tokens = line.match(/\s+|[A-Za-z_]+|\d+|[^\sA-Za-z_\d]+/g) ?? [""];
    for (const tok of tokens) {
      if (/^\s+$/.test(tok)) {
        row.append(tok);
        continue;
      }
      let cls = "";
      if (KEYWORDS.has(tok)) cls = "k";
      else if (BUILTINS.has(tok)) cls = "b";
      else if (/^\d+$/.test(tok)) cls = "n";
      else if (/^[^A-Za-z_]+$/.test(tok)) cls = "p";

      // Whole tokens fade roughly together. The signature outlasts the body:
      // you keep the name of the problem long after you lose how it works.
      const tokenRand = rand();
      const keep = li < 2 ? 0.42 : 1;
      for (const ch of tok) {
        const el = document.createElement("span");
        el.className = cls ? `c ${cls}` : "c";
        el.textContent = ch;
        row.append(el);
        glyphs.push({ el, threshold: (0.7 * tokenRand + 0.3 * rand()) * keep, gone: false });
      }
    }
    host.append(row, "\n");
  });
  return glyphs;
}

const fmtDay = (d: number) => (d < 0.5 ? "Day 0" : `Day ${Math.round(d)}`);

function verdict(r: number) {
  if (r >= 0.97) return "Fresh";
  if (r >= 0.8) return "Still there";
  if (r >= 0.4) return "Slipping";
  if (r >= 0.15) return "Mostly gone";
  return "Gone";
}

export function initStory() {
  const root = document.querySelector<HTMLElement>("[data-story]");
  if (!root) return;
  const codeHost = root.querySelector<HTMLElement>("[data-code]")!;
  const steps = Array.from(root.querySelectorAll<HTMLElement>("[data-day]"));
  const pctEl = root.querySelector<HTMLElement>("[data-recall]")!;
  const dayEl = root.querySelector<HTMLElement>("[data-daylabel]")!;
  const barEl = root.querySelector<HTMLElement>("[data-recallbar]")!;
  const verdictEl = root.querySelector<HTMLElement>("[data-verdict]")!;
  const stage = root.querySelector<HTMLElement>("[data-stage]")!;

  const glyphs = renderCode(codeHost);
  const days = steps.map((s) => Number(s.dataset.day));
  let active = -1;
  let acceptedPlayed = false;

  function apply(day: number) {
    const recall = retrievability(day, 1);
    pctEl.textContent = String(Math.round(recall * 100));
    dayEl.textContent = fmtDay(day);
    barEl.style.transform = `scaleX(${recall})`;
    verdictEl.textContent = verdict(recall);
    stage.style.setProperty("--recall", recall.toFixed(3));
    for (const g of glyphs) {
      const gone = g.threshold > recall;
      if (gone !== g.gone) {
        g.gone = gone;
        g.el.classList.toggle("gone", gone);
      }
    }
    gsap.killTweensOf(mem, "strength");
    mem.strength = Math.max(0.03, recall);
  }

  function update() {
    const anchor = window.innerHeight * (env.mobile ? 0.8 : 0.5);
    const centers = steps.map((s) => {
      const r = s.getBoundingClientRect();
      return r.top + r.height / 2;
    });

    let day = days[0];
    if (anchor >= centers[centers.length - 1]) day = days[days.length - 1];
    else if (anchor > centers[0]) {
      for (let i = 0; i < centers.length - 1; i++) {
        if (anchor >= centers[i] && anchor < centers[i + 1]) {
          const t = (anchor - centers[i]) / (centers[i + 1] - centers[i]);
          day = days[i] + (days[i + 1] - days[i]) * t;
          break;
        }
      }
    }
    apply(day);

    let nearest = 0;
    let best = Infinity;
    centers.forEach((c, i) => {
      const d = Math.abs(c - anchor);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    if (nearest !== active) {
      active = nearest;
      steps.forEach((s, i) => s.classList.toggle("is-active", i === nearest));
      if (nearest === 0 && !acceptedPlayed) {
        acceptedPlayed = true;
        chime("accepted");
      }
    }
  }

  apply(0);
  ScrollTrigger.create({
    trigger: root.querySelector("[data-steps]"),
    start: "top bottom",
    end: "bottom top",
    // Only drive the trace while the story is on screen, so a jump past this
    // section (End key, anchor link) cannot leave the memory stuck at day 30.
    onUpdate: (self) => self.isActive && update(),
    onRefresh: (self) => self.isActive && update(),
  });
}
