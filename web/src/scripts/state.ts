// Shared, mutable state for the memory trace. Scroll, the scheduler demo and
// the sound engine all read and write the same object, so the 3D figure, the
// numbers on the page and the audio always describe the same memory.

export const mem = {
  strength: 1, // 0 = forgotten, 1 = fully consolidated
  x: 0.5, // horizontal position, -1..1 across the viewport
  y: 0,
  scale: 1,
  opacity: 1,
  flash: 0, // 0..1, a reconsolidation wave after a review
};

export const env = {
  reduced: typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  mobile: typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches,
};
