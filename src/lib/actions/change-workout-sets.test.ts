import { expect, it, vi } from "vitest";
import { changeWorkoutSets } from "./workouts";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { workoutExercise: { updateManyAndReturn: update } } }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "owner" }),
  actionSuccess: () => ({ success: true }),
  actionError: () => ({ success: false }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const id = "11b56a63-18fb-4b9b-8bc0-73da818bc202";

it.each([0, 21, 2.5])("rejects invalid target %s before writing", async total => {
  update.mockClear();
  expect((await changeWorkoutSets(id, total)).success).toBe(false);
  expect(update).not.toHaveBeenCalled();
});

it("changes only the selected target and protects higher recorded sets", async () => {
  update.mockResolvedValueOnce([{ workoutId: "session" }]);
  expect((await changeWorkoutSets(id, 3)).success).toBe(true);
  expect(update).toHaveBeenCalledWith({
    where: {
      id, skipped: false,
      workout: { userId: "owner", status: "IN_PROGRESS" },
      sets: { none: { setNumber: { gt: 3 } } },
    },
    data: { targetSets: 3 },
    select: { workoutId: true },
  });
  update.mockResolvedValueOnce([]);
  expect((await changeWorkoutSets(id, 1)).success).toBe(false);
});
