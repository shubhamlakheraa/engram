import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { mem, env } from "./state";
import { initStory } from "./story";
import { initSchedule } from "./schedule";
import { setSound, soundOn, tick } from "./sound";

gsap.registerPlugin(ScrollTrigger);

// ── Smooth scroll ────────────────────────────────────────────────────────────

let lenis: Lenis | null = null;
if (!env.reduced) {
  lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 1 });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis!.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) => {
  a.addEventListener("click", (ev) => {
    const target = document.querySelector<HTMLElement>(a.getAttribute("href")!);
    if (!target) return;
    ev.preventDefault();
    if (lenis) lenis.scrollTo(target, { offset: -64, duration: 1.2 });
    else target.scrollIntoView();
  });
});

// ── Nav ──────────────────────────────────────────────────────────────────────

const nav = document.querySelector<HTMLElement>("[data-nav]")!;
ScrollTrigger.create({
  start: 40,
  end: "max",
  onToggle: (self) => nav.classList.toggle("is-scrolled", self.isActive),
});

const soundBtn = document.querySelector<HTMLButtonElement>("[data-sound]");
soundBtn?.addEventListener("click", () => {
  const on = !soundOn();
  setSound(on);
  soundBtn.setAttribute("aria-pressed", String(on));
  soundBtn.querySelector("[data-sound-label]")!.textContent = on ? "Sound on" : "Sound off";
});
document.querySelectorAll("a.btn, button.btn, .rate").forEach((b) => b.addEventListener("pointerenter", tick));

// ── Reveal on scroll ─────────────────────────────────────────────────────────

const io = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-in");
      io.unobserve(entry.target);
    }
  },
  { rootMargin: "0px 0px -12% 0px", threshold: 0.12 }
);
document.querySelectorAll("[data-reveal]").forEach((n) => io.observe(n));

// ── Memory trace: where it sits for each section ─────────────────────────────

const canvas = document.querySelector<HTMLCanvasElement>("[data-engram]");
if (canvas) import("./engram").then(({ initEngram }) => initEngram(canvas));

interface Target {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  strength?: number;
}

function parseTarget(node: HTMLElement): Target {
  const raw = (env.mobile && node.dataset.memMobile) || node.dataset.mem!;
  const [x, y, scale, opacity, strength] = raw.split(",").map(Number);
  return { x, y, scale, opacity, ...(Number.isFinite(strength) ? { strength } : {}) };
}

document.querySelectorAll<HTMLElement>("[data-mem]").forEach((section, i) => {
  const target = parseTarget(section);
  if (i === 0) Object.assign(mem, target);
  ScrollTrigger.create({
    trigger: section,
    start: "top 55%",
    end: "bottom 55%",
    onToggle: (self) => {
      if (!self.isActive) return;
      gsap.to(mem, { ...target, duration: env.reduced ? 0 : 1.4, ease: "power2.out", overwrite: "auto" });
    },
  });
});

// ── Hero: the trace starts fading while you are still reading ────────────────

const heroDay = document.querySelector<HTMLElement>("[data-hero-day]");
const heroPct = document.querySelector<HTMLElement>("[data-hero-pct]");
if (heroDay && heroPct && !env.reduced) {
  const clock = { day: 0 };
  gsap.to(clock, {
    day: 1,
    delay: 2.4,
    duration: 5,
    ease: "none",
    onUpdate: () => {
      if (window.scrollY > window.innerHeight * 0.45) return;
      const recall = Math.pow(0.9, clock.day);
      mem.strength = recall;
      heroPct.textContent = `${Math.round(recall * 100)}%`;
      heroDay.textContent = clock.day < 0.96 ? `${Math.round(clock.day * 24)} h` : "1 day";
    },
  });
}

// ── Forgetting curve draws itself as you scroll past it ──────────────────────

const curve = document.querySelector<SVGPathElement>("[data-curve]");
if (curve) {
  const points = gsap.utils.toArray<SVGGElement>("[data-curve-point]");
  if (env.reduced) {
    curve.style.strokeDashoffset = "0";
    points.forEach((p) => p.classList.add("is-in"));
  } else {
    ScrollTrigger.create({
      trigger: curve.closest("figure"),
      start: "top 78%",
      end: "top 22%",
      scrub: 0.6,
      onUpdate: (self) => {
        curve.style.strokeDashoffset = String(1 - self.progress);
        points.forEach((p) => p.classList.toggle("is-in", self.progress >= Number(p.dataset.curvePoint)));
      },
    });
  }
}

// ── Sections with their own logic ────────────────────────────────────────────

initStory();
initSchedule();

// ── Demo video: load the player only when asked ──────────────────────────────

document.querySelectorAll<HTMLButtonElement>("[data-video]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (soundOn()) soundBtn?.click();
    const frame = document.createElement("iframe");
    frame.src = `https://www.youtube-nocookie.com/embed/${btn.dataset.video}?autoplay=1&rel=0`;
    frame.title = "Engram demo";
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    btn.replaceWith(frame);
  });
});

window.addEventListener("load", () => ScrollTrigger.refresh());
document.fonts?.ready.then(() => ScrollTrigger.refresh());
