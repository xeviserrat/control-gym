import { describe, it, expect } from "vitest";
import { applySessionPairs, buildWorkoutSteps } from "../steps";

const makeExercise = (
  overrides: Partial<Parameters<typeof buildWorkoutSteps>[0][0]> &
    Pick<Parameters<typeof buildWorkoutSteps>[0][0], "id" | "exerciseName" | "order" | "sets">,
) => ({
  routineExerciseId: overrides.id,
  exerciseId: overrides.id,
  repsMin: 6,
  repsMax: 8,
  restSeconds: 90,
  notes: null,
  isOptional: false,
  loadProgression: true,
  supersetGroupId: null,
  supersetOrder: null,
  ...overrides,
});

describe("buildWorkoutSteps", () => {
  it("creates sequential steps for standalone exercises", () => {
    const steps = buildWorkoutSteps([
      makeExercise({ id: "a", exerciseName: "Press banca", order: 1, sets: 2 }),
    ]);

    expect(steps).toHaveLength(2);
    expect(steps[0].setNumber).toBe(1);
    expect(steps[1].setNumber).toBe(2);
    expect(steps[0].isLastInSupersetRound).toBe(true);
  });

  it("interleaves superset exercises before rest", () => {
    const steps = buildWorkoutSteps([
      makeExercise({
        id: "a",
        exerciseName: "Press banca",
        order: 1,
        sets: 2,
        supersetGroupId: "g1",
        supersetOrder: 1,
      }),
      makeExercise({
        id: "b",
        exerciseName: "Jalón",
        order: 2,
        sets: 2,
        supersetGroupId: "g1",
        supersetOrder: 2,
      }),
    ]);

    expect(steps).toHaveLength(4);
    expect(steps[0].exerciseName).toBe("Press banca");
    expect(steps[0].setNumber).toBe(1);
    expect(steps[0].isLastInSupersetRound).toBe(false);
    expect(steps[1].exerciseName).toBe("Jalón");
    expect(steps[1].setNumber).toBe(1);
    expect(steps[1].isLastInSupersetRound).toBe(true);
    expect(steps[2].exerciseName).toBe("Press banca");
    expect(steps[2].setNumber).toBe(2);
  });

  it("handles three-exercise superset", () => {
    const steps = buildWorkoutSteps([
      makeExercise({
        id: "a",
        exerciseName: "A",
        order: 1,
        sets: 1,
        supersetGroupId: "g1",
        supersetOrder: 1,
      }),
      makeExercise({
        id: "b",
        exerciseName: "B",
        order: 2,
        sets: 1,
        supersetGroupId: "g1",
        supersetOrder: 2,
      }),
      makeExercise({
        id: "c",
        exerciseName: "C",
        order: 3,
        sets: 1,
        supersetGroupId: "g1",
        supersetOrder: 3,
      }),
    ]);

    expect(steps).toHaveLength(3);
    expect(steps[2].isLastInSupersetRound).toBe(true);
  });
});

describe("session pairs", () => {
  const steps = buildWorkoutSteps([
    makeExercise({ id: "a", exerciseName: "A", order: 1, sets: 4 }),
    makeExercise({ id: "c", exerciseName: "C", order: 2, sets: 1 }),
    makeExercise({ id: "b", exerciseName: "B", order: 3, sets: 3 }),
  ]);
  const pair = (a: number[], b: number[]) => applySessionPairs(steps, [
    { id: "a", pairAnchorId: "a", setsBeforePair: a },
    { id: "b", pairAnchorId: "a", setsBeforePair: b },
  ]);
  const order = (result: typeof steps) =>
    result.map(s => s.exerciseName + s.setNumber).join(" ");

  it("starts with the partner after A1 and leaves unrelated exercises intact", () => {
    const result = pair([1], []);
    expect(order(result)).toBe("A1 B1 A2 B2 A3 B3 A4 C1");
    expect(result[1].isLastInSupersetRound).toBe(false);
    expect(result[2].isLastInSupersetRound).toBe(true);
    expect(result.at(-1)?.supersetGroupId).toBeNull();
    expect(order(steps)).toBe("A1 A2 A3 A4 C1 B1 B2 B3");
  });

  it("keeps prior sets of both exercises and finishes the longer one", () => {
    expect(order(pair([1, 2, 3], [1]))).toBe("A1 A2 A3 B1 B2 A4 B3 C1");
    expect(order(pair([], [1, 2]))).toBe("B1 B2 B3 A1 A2 A3 A4 C1");
  });

  it("handles nonconsecutive logs and missing partners", () => {
    expect(order(pair([2], []))).toBe("A2 B1 A1 B2 A3 B3 A4 C1");
    expect(applySessionPairs(steps, [
      { id: "a", pairAnchorId: "a", setsBeforePair: [1] },
    ])).toEqual(steps);
  });
});
