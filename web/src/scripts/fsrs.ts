// Mirror of backend/src/services/sr.js so the on-page demo schedules reviews
// exactly the way the product does.

const W = [
  0.4072, 1.1829, 3.1262, 15.4722, 7.2102, 0.5316, 1.0651, 0.0589, 1.533,
  0.1544, 1.0071, 1.9395, 0.11, 0.29, 2.27, 0.25, 2.9898,
];

export type Rating = "again" | "hard" | "good" | "easy";
export type Quality = "clean" | "hints" | "blank";

const RATINGS: Record<Rating, number> = { again: 1, hard: 2, good: 3, easy: 4 };

export const RECALL_QUALITY: Record<Quality, Rating> = {
  clean: "good",
  hints: "hard",
  blank: "again",
};

export const INITIAL_STABILITY = 1.0;
export const INITIAL_DIFFICULTY = W[4];

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

export function retrievability(elapsedDays: number, stability: number) {
  return Math.pow(0.9, elapsedDays / stability);
}

function stabilityAfterRecall(D: number, S: number, R: number, rating: Rating) {
  const multiplier = rating === "hard" ? W[15] : rating === "easy" ? W[16] : 1.0;
  return (
    S *
    (Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) * (Math.exp(W[10] * (1 - R)) - 1) * multiplier + 1)
  );
}

function stabilityAfterForgetting(D: number, S: number, R: number) {
  return W[11] * Math.pow(D, -W[12]) * (Math.pow(S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R));
}

function updatedDifficulty(D: number, rating: Rating) {
  const delta = -W[5] * (RATINGS[rating] - 3);
  return clamp(W[6] * W[4] + (1 - W[6]) * (D + delta), 1, 10);
}

export function fsrs(rating: Rating, stability: number, difficulty: number, elapsedDays: number) {
  const elapsed = Math.max(1, elapsedDays);
  const R = retrievability(elapsed, stability);
  const newS =
    rating === "again"
      ? stabilityAfterForgetting(difficulty, stability, R)
      : stabilityAfterRecall(difficulty, stability, R, rating);
  const safeS = Math.max(0.1, newS);
  return {
    stability: safeS,
    difficulty: updatedDifficulty(difficulty, rating),
    intervalDays: Math.max(1, Math.round(safeS)),
  };
}
