import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { mem, env } from "./state";
import { fsrs, retrievability, RECALL_QUALITY, INITIAL_STABILITY, INITIAL_DIFFICULTY, type Quality } from "./fsrs";
import { chime } from "./sound";

// An interactive run of the real scheduler. Each button is one review, taken
// on the day Engram put it on the calendar.

const NS = "http://www.w3.org/2000/svg";
// A narrower drawing on phones keeps the labels at a readable size.
const VB = env.mobile ? { w: 400, h: 300, l: 40, r: 10, t: 18, b: 34 } : { w: 820, h: 320, l: 46, r: 18, t: 22, b: 38 };
const PLOT_W = VB.w - VB.l - VB.r;
const PLOT_H = VB.h - VB.t - VB.b;
const MAX_REVIEWS = 12;

interface Segment {
  from: number; // day this stretch of memory starts
  stability: number;
}
interface Review {
  day: number;
  recall: number; // retention at the moment of review
  quality: Quality;
}

const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

function niceStep(span: number) {
  const steps = [1, 2, 5, 7, 14, 30, 60, 90, 180, 365, 730];
  const most = env.mobile ? 4 : 7;
  return steps.find((s) => span / s <= most) ?? 1460;
}

function span(days: number) {
  if (days < 14) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const y = days / 365;
  return `${y < 1.95 ? y.toFixed(1) : Math.round(y)} years`;
}

function strengthFor(stability: number) {
  return Math.min(1, 0.22 + 0.78 * (1 - Math.exp(-stability / 16)));
}

export function initSchedule() {
  const root = document.querySelector<HTMLElement>("[data-schedule]");
  if (!root) return;
  const svg = root.querySelector<SVGSVGElement>("[data-chart]")!;
  const out = (name: string) => root.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-rate]"));
  const reset = root.querySelector<HTMLButtonElement>("[data-reset]")!;
  const prompt = out("prompt");

  let segments: Segment[] = [];
  let reviews: Review[] = [];
  let S = INITIAL_STABILITY;
  let D = INITIAL_DIFFICULTY;
  let interval = 1;
  let inView = false;
  const view = { xMax: 5 };
  svg.setAttribute("viewBox", `0 0 ${VB.w} ${VB.h}`);

  const gGrid = svg.appendChild(el("g", { class: "chart__grid" }));
  const ghost = svg.appendChild(el("path", { class: "chart__ghost" }));
  const ghostLabel = svg.appendChild(el("text", { class: "chart__ghostlabel" }));
  const skipped = svg.appendChild(el("path", { class: "chart__skipped" }));
  const curve = svg.appendChild(el("path", { class: "chart__curve" }));
  const gMarks = svg.appendChild(el("g"));
  const due = svg.appendChild(el("g", { class: "chart__due" }));
  const dueLine = due.appendChild(el("line"));
  const dueDot = due.appendChild(el("circle", { r: 5 }));
  const dueText = due.appendChild(el("text"));

  const X = (day: number) => VB.l + (day / view.xMax) * PLOT_W;
  const Y = (r: number) => VB.t + (1 - r) * PLOT_H;

  function pathFor(from: number, to: number, origin: number, stability: number, start = true) {
    const n = Math.max(8, Math.ceil(((to - from) / view.xMax) * 160));
    let d = "";
    for (let i = 0; i <= n; i++) {
      const t = from + ((to - from) * i) / n;
      d += `${i === 0 && start ? "M" : "L"}${X(t).toFixed(1)} ${Y(retrievability(t - origin, stability)).toFixed(1)}`;
    }
    return d;
  }

  function draw() {
    const last = segments[segments.length - 1];
    const dueDay = last.from + interval;

    // Grid
    gGrid.replaceChildren();
    for (const r of [0, 0.25, 0.5, 0.75, 1]) {
      gGrid.append(el("line", { x1: VB.l, x2: VB.w - VB.r, y1: Y(r), y2: Y(r) }));
      const label = el("text", { x: VB.l - 10, y: Y(r) + 4, "text-anchor": "end" });
      label.textContent = `${r * 100}%`;
      gGrid.append(label);
    }
    const step = niceStep(view.xMax);
    for (let t = 0; t <= view.xMax; t += step) {
      const label = el("text", { x: X(t), y: VB.h - 14, "text-anchor": "middle" });
      label.textContent = t === 0 ? "solved" : `day ${t}`;
      gGrid.append(label);
    }

    // What happens to the same problem with no reviews at all.
    ghost.setAttribute("d", pathFor(0, view.xMax, 0, INITIAL_STABILITY));
    const gx = Math.min(view.xMax * 0.5, 14);
    ghostLabel.setAttribute("x", String(X(gx) + 8));
    ghostLabel.setAttribute("y", String(Math.min(Y(retrievability(gx, 1)) - 8, VB.h - VB.b - 8)));
    ghostLabel.textContent = "never reviewed";

    // The reviewed memory: a sawtooth that takes longer to fall each time.
    let d = "";
    segments.forEach((seg, i) => {
      const end = i < segments.length - 1 ? segments[i + 1].from : dueDay;
      d += pathFor(seg.from, end, seg.from, seg.stability);
    });
    curve.setAttribute("d", d);
    skipped.setAttribute("d", pathFor(dueDay, view.xMax, last.from, last.stability));

    gMarks.replaceChildren();
    for (const rv of reviews) {
      gMarks.append(
        el("line", { class: "chart__lift", x1: X(rv.day), x2: X(rv.day), y1: Y(rv.recall), y2: Y(1) }),
        el("circle", { class: `chart__mark chart__mark--${rv.quality}`, cx: X(rv.day), cy: Y(1), r: 4.5 })
      );
    }

    const dueR = retrievability(interval, last.stability);
    dueLine.setAttribute("x1", String(X(dueDay)));
    dueLine.setAttribute("x2", String(X(dueDay)));
    dueLine.setAttribute("y1", String(Y(dueR)));
    dueLine.setAttribute("y2", String(VB.h - VB.b));
    dueDot.setAttribute("cx", String(X(dueDay)));
    dueDot.setAttribute("cy", String(Y(dueR)));
    const flip = X(dueDay) > VB.w - 190;
    dueText.setAttribute("x", String(X(dueDay) + (flip ? -12 : 12)));
    dueText.setAttribute("y", String(Y(dueR) - 13));
    dueText.setAttribute("text-anchor", flip ? "end" : "start");
    dueText.textContent = `Review #${reviews.length + 1} · 9:00 AM`;
  }

  function report() {
    const last = segments[segments.length - 1];
    const dueDay = last.from + interval;
    const n = reviews.length;
    const done = n >= MAX_REVIEWS;

    out("next").textContent = n === 0 ? "tomorrow" : `in ${span(interval)}`;
    out("stability").textContent = `${S < 10 ? S.toFixed(1) : Math.round(S)} d`;
    out("count").textContent = String(n);
    out("covered").textContent = span(dueDay);

    if (n === 0) {
      prompt.innerHTML = "You solved it yesterday. It&rsquo;s 9:00 AM and the first review is on your calendar. <strong>How did the recall go?</strong>";
    } else if (done) {
      prompt.innerHTML = `${n} reviews. From here Engram brings this problem back roughly every <strong>${span(interval)}</strong>.`;
    } else {
      const lastQ = reviews[n - 1].quality;
      const lead =
        lastQ === "clean"
          ? "Clean recall. The memory got more stable, so the gap grows."
          : lastQ === "hints"
            ? "You needed your notes. The gap still grows, just more carefully."
            : "You blanked. No guilt: the interval resets and it comes back soon.";
      prompt.innerHTML = `${lead} Next review <strong>in ${span(interval)}</strong>. And then?`;
    }
    buttons.forEach((b) => (b.disabled = done));
    reset.hidden = n === 0;
  }

  function fit(animate: boolean) {
    const last = segments[segments.length - 1];
    const target = Math.max(5, (last.from + interval) * 1.22);
    gsap.killTweensOf(view);
    if (!animate) {
      view.xMax = target;
      draw();
      return;
    }
    gsap.to(view, { xMax: target, duration: 0.9, ease: "power3.inOut", onUpdate: draw });
  }

  function start() {
    S = INITIAL_STABILITY;
    D = INITIAL_DIFFICULTY;
    interval = 1;
    segments = [{ from: 0, stability: S }];
    reviews = [];
  }

  function syncMem(flash: boolean) {
    if (!inView) return;
    gsap.to(mem, { strength: strengthFor(S), duration: 1.1, ease: "power2.out", overwrite: "auto" });
    if (flash) gsap.fromTo(mem, { flash: 1 }, { flash: 0, duration: 1.5, ease: "power2.out" });
  }

  function rate(quality: Quality) {
    if (reviews.length >= MAX_REVIEWS) return;
    const last = segments[segments.length - 1];
    const day = last.from + interval;
    const recall = retrievability(interval, last.stability);
    const next = fsrs(RECALL_QUALITY[quality], S, D, interval);
    S = next.stability;
    D = next.difficulty;
    interval = next.intervalDays;
    reviews.push({ day, recall, quality });
    segments.push({ from: day, stability: S });
    chime(quality);
    report();
    fit(true);
    syncMem(quality !== "blank");
  }

  buttons.forEach((b) => b.addEventListener("click", () => rate(b.dataset.rate as Quality)));
  reset.addEventListener("click", () => {
    start();
    report();
    fit(true);
    syncMem(false);
  });

  start();
  report();
  fit(false);

  ScrollTrigger.create({
    trigger: root,
    start: "top 55%",
    end: "bottom 45%",
    onToggle: (self) => {
      inView = self.isActive;
      syncMem(false);
    },
  });
}
