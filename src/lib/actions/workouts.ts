"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireUser, actionError, actionSuccess } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  completeSetSchema,
  startWorkoutSchema,
  swapWorkoutExerciseSchema,
} from "@/lib/validations/workout";
import { buildWorkoutSteps, applySessionPairs } from "@/lib/workout/steps";
import { calculateWorkoutVolume } from "@/lib/workout/progression";
import {
  computeStartTrainingHints,
  computeWorkoutProgressionResults,
} from "@/lib/workout/progression-results";
import { getWorkoutPersonalRecords } from "@/lib/workout/personal-records-data";
import { mapWorkoutSession } from "@/lib/workout/map-session";
import type { WorkoutSessionData } from "@/lib/workout/types";

const workoutInclude = {
  routine: true,
  exercises: {
    orderBy: { order: "asc" as const },
    include: {
      exercise: true,
      routineExercise: true,
      sets: { orderBy: { setNumber: "asc" as const } },
    },
  },
};

export async function getActiveWorkout() {
  const user = await requireUser();

  return prisma.workout.findFirst({
    where: { userId: user.id, status: "IN_PROGRESS" },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    select: { id: true, routine: { select: { name: true } } },
  });
}

export async function getWorkouts(limit = 50) {
  const user = await requireUser();

  return prisma.workout.findMany({
    where: { userId: user.id, status: "COMPLETED" },
    include: {
      routine: { select: { name: true } },
      exercises: {
        include: {
          sets: true,
        },
      },
    },
    orderBy: { date: "desc" },
    take: limit,
  });
}

export async function getCompletedWorkoutSummary(id: string) {
  const user = await requireUser();

  const workout = await prisma.workout.findFirst({
    where: { id, userId: user.id, status: "COMPLETED" },
    include: workoutInclude,
  });
  if (!workout) return null;

  const personalRecords = await getWorkoutPersonalRecords(user.id, workout.id);
  return { workout, personalRecords };
}

export async function startWorkout(routineId: string, date: string) {
  const user = await requireUser();

  const parsed = startWorkoutSchema.safeParse({ routineId, date });
  if (!parsed.success) {
    return actionError(parsed.error.issues[0]?.message ?? "Datos inválidos");
  }

  const existing = await prisma.workout.findFirst({
    where: { userId: user.id, status: "IN_PROGRESS" },
  });
  if (existing) {
    return actionError("Ya tienes un entrenamiento en curso");
  }

  const routine = await prisma.routine.findFirst({
    where: { id: routineId, userId: user.id, isActive: true },
    include: {
      exercises: {
        orderBy: { order: "asc" },
        include: { exercise: true },
      },
    },
  });
  if (!routine) return actionError("Rutina no encontrada");

  const workout = await prisma.$transaction(async (tx) => {
    const w = await tx.workout.create({
      data: {
        userId: user.id,
        routineId,
        date: new Date(date),
        status: "IN_PROGRESS",
      },
    });

    for (const ex of routine.exercises) {
      await tx.workoutExercise.create({
        data: {
          workoutId: w.id,
          exerciseId: ex.exerciseId,
          routineExerciseId: ex.id,
          order: ex.order,
          targetSets: ex.sets,
          repsMin: ex.repsMin,
          repsMax: ex.repsMax,
          restSeconds: ex.restSeconds,
          notes: ex.notes,
          isOptional: ex.isOptional,
          loadProgression: ex.loadProgression,
        },
      });
    }

    return w;
  });

  revalidatePath("/train");
  return actionSuccess(workout);
}

type SessionWorkout = Prisma.WorkoutGetPayload<{ include: typeof workoutInclude }>;

function sessionSteps(workout: SessionWorkout) {
  const exercisesForSteps = workout.exercises.map((we) => ({
    id: we.id,
    routineExerciseId: we.routineExerciseId,
    exerciseId: we.exerciseId,
    exerciseName: we.exercise.name,
    order: we.order,
    sets: we.targetSets,
    repsMin: we.repsMin,
    repsMax: we.repsMax,
    restSeconds: we.restSeconds,
    notes: we.notes,
    isOptional: we.isOptional,
    loadProgression: we.loadProgression,
    supersetGroupId: we.pairAnchorId ? null : we.routineExercise?.supersetGroupId ?? null,
    supersetOrder: we.routineExercise?.supersetOrder ?? null,
    skipped: we.skipped,
  }));

  const activeExercises = exercisesForSteps.filter((e) => !e.skipped);
  return applySessionPairs(buildWorkoutSteps(activeExercises), workout.exercises);
}

export async function getWorkoutSession(
  workoutId: string,
): Promise<WorkoutSessionData | null> {
  const user = await requireUser();

  const workout = await prisma.workout.findFirst({
    where: { id: workoutId, userId: user.id, status: { not: "CANCELLED" } },
    include: workoutInclude,
  });
  if (!workout) return null;

  const steps = sessionSteps(workout);
  const totalSteps = steps.length;

  const completedSets = workout.exercises.reduce(
    (acc, we) => acc + we.sets.length,
    0,
  );

  const previousPerformance = await getPreviousPerformanceByExercise(
    user.id,
    workout.exercises.map((we) => we.exerciseId),
    {
      preferRoutineId: workout.routineId,
      excludeWorkoutId: workout.id,
    },
  );

  return mapWorkoutSession(
    workout,
    steps,
    totalSteps,
    completedSets,
    previousPerformance,
  );
}

type PreviousPerformanceMap = Record<
  string,
  { sets: { weight: number; reps: number }[]; date: Date }
>;

function toPreviousSets(
  sets: { weight: unknown; reps: number }[],
): { weight: number; reps: number }[] {
  return sets.map((s) => ({
    weight: Number(s.weight),
    reps: s.reps,
  }));
}

async function getLastExercisePerformance(
  userId: string,
  exerciseId: string,
  excludeWorkoutId?: string,
) {
  const lastWorkoutExercise = await prisma.workoutExercise.findFirst({
    where: {
      exerciseId,
      skipped: false,
      sets: { some: {} },
      workout: {
        userId,
        status: "COMPLETED",
        ...(excludeWorkoutId ? { id: { not: excludeWorkoutId } } : {}),
      },
    },
    orderBy: { workout: { date: "desc" } },
    include: {
      sets: { orderBy: { setNumber: "asc" } },
      workout: { select: { date: true } },
    },
  });

  if (!lastWorkoutExercise) return null;

  return {
    date: lastWorkoutExercise.workout.date,
    sets: toPreviousSets(lastWorkoutExercise.sets),
  };
}

async function getPreviousPerformanceByExercise(
  userId: string,
  exerciseIds: string[],
  options: {
    preferRoutineId?: string;
    excludeWorkoutId?: string;
  } = {},
): Promise<PreviousPerformanceMap> {
  const uniqueIds = [...new Set(exerciseIds)];
  const map: PreviousPerformanceMap = {};

  if (options.preferRoutineId) {
    const previousWorkout = await prisma.workout.findFirst({
      where: {
        userId,
        routineId: options.preferRoutineId,
        status: "COMPLETED",
        ...(options.excludeWorkoutId
          ? { id: { not: options.excludeWorkoutId } }
          : {}),
      },
      orderBy: { date: "desc" },
      include: {
        exercises: {
          include: {
            sets: { orderBy: { setNumber: "asc" } },
          },
        },
      },
    });

    if (previousWorkout) {
      for (const we of previousWorkout.exercises) {
        if (we.skipped || we.sets.length === 0) continue;
        map[we.exerciseId] = {
          date: previousWorkout.date,
          sets: toPreviousSets(we.sets),
        };
      }
    }
  }

  const missingIds = uniqueIds.filter((id) => !map[id]);
  if (missingIds.length === 0) return map;

  const fallbacks = await Promise.all(
    missingIds.map((exerciseId) =>
      getLastExercisePerformance(userId, exerciseId, options.excludeWorkoutId),
    ),
  );

  missingIds.forEach((exerciseId, index) => {
    const performance = fallbacks[index];
    if (performance) map[exerciseId] = performance;
  });

  return map;
}

export async function getPreviousExercisePerformance(exerciseId: string) {
  const user = await requireUser();
  return getLastExercisePerformance(user.id, exerciseId);
}

export async function completeSet(input: {
  workoutId: string;
  workoutExerciseId: string;
  setNumber: number;
  weight: number;
  reps: number;
  rir?: number;
  notes?: string;
}) {
  const user = await requireUser();

  const parsed = completeSetSchema.safeParse({
    workoutExerciseId: input.workoutExerciseId,
    setNumber: input.setNumber,
    weight: input.weight,
    reps: input.reps,
    rir: input.rir,
    notes: input.notes,
  });

  if (!parsed.success) {
    return actionError(parsed.error.issues[0]?.message ?? "Datos inválidos");
  }

  const workout = await prisma.workout.findFirst({
    where: { id: input.workoutId, userId: user.id, status: "IN_PROGRESS" },
  });
  if (!workout) return actionError("Entrenamiento no encontrado");

  const workoutExercise = await prisma.workoutExercise.findFirst({
    where: {
      id: parsed.data.workoutExerciseId,
      workoutId: input.workoutId,
    },
  });
  if (!workoutExercise) return actionError("Ejercicio no encontrado");

  await prisma.workoutSet.upsert({
    where: {
      workoutExerciseId_setNumber: {
        workoutExerciseId: parsed.data.workoutExerciseId,
        setNumber: parsed.data.setNumber,
      },
    },
    update: {
      weight: parsed.data.weight,
      reps: parsed.data.reps,
      rir: parsed.data.rir,
      notes: parsed.data.notes,
      completedAt: new Date(),
    },
    create: {
      workoutExerciseId: parsed.data.workoutExerciseId,
      setNumber: parsed.data.setNumber,
      weight: parsed.data.weight,
      reps: parsed.data.reps,
      rir: parsed.data.rir,
      notes: parsed.data.notes,
    },
  });

  revalidatePath(`/train/${input.workoutId}`);
  return actionSuccess(undefined);
}

export async function deleteSet(workoutId: string, setId: string) {
  const user = await requireUser();

  const workout = await prisma.workout.findFirst({
    where: { id: workoutId, userId: user.id, status: "IN_PROGRESS" },
  });
  if (!workout) return actionError("Entrenamiento no encontrado");

  const set = await prisma.workoutSet.findFirst({
    where: { id: setId, workoutExercise: { workoutId } },
  });
  if (!set) return actionError("Serie no encontrada");

  await prisma.workoutSet.delete({ where: { id: setId } });
  return actionSuccess(undefined);
}

export async function addExtraSet(workoutExerciseId: string) {
  const user = await requireUser();

  const we = await prisma.workoutExercise.findFirst({
    where: {
      id: workoutExerciseId,
      workout: { userId: user.id, status: "IN_PROGRESS" },
    },
    include: { sets: true, routineExercise: true },
  });
  if (!we) return actionError("Ejercicio no encontrado");

  const maxSet = we.sets.reduce((max, s) => Math.max(max, s.setNumber), 0);
  const nextSetNumber = maxSet + 1;

  const nextSets = Math.max(we.targetSets, nextSetNumber);

  await prisma.workoutExercise.update({
    where: { id: workoutExerciseId },
    data: { targetSets: nextSets },
  });

  if (we.routineExerciseId) {
    await prisma.routineExercise.update({
      where: { id: we.routineExerciseId },
      data: {
        sets: Math.max(we.routineExercise?.sets ?? we.targetSets, nextSetNumber),
      },
    });
  }

  return actionSuccess({ setNumber: nextSetNumber });
}

export async function skipExercise(workoutExerciseId: string) {
  const user = await requireUser();

  const we = await prisma.workoutExercise.findFirst({
    where: {
      id: workoutExerciseId,
      workout: { userId: user.id, status: "IN_PROGRESS" },
    },
  });
  if (!we) return actionError("Ejercicio no encontrado");

  await prisma.workoutExercise.update({
    where: { id: workoutExerciseId },
    data: { skipped: true },
  });

  return actionSuccess(undefined);
}

export async function pairWorkoutExercise(
  workoutExerciseId: string,
  newExerciseId: string,
  targetSets: number,
) {
  const user = await requireUser();
  const parsed = swapWorkoutExerciseSchema.safeParse({ workoutExerciseId, newExerciseId, targetSets });
  if (!parsed.success || !parsed.data.targetSets) return actionError("Datos inválidos");

  const result = await prisma.$transaction(async tx => {
    const workout = await tx.workout.findFirst({
      where: { userId: user.id, status: "IN_PROGRESS", exercises: { some: { id: workoutExerciseId } } },
      include: workoutInclude,
    });
    if (!workout) return actionError("Sesión no encontrada");
    const anchor = workout.exercises.find(e => e.id === workoutExerciseId);
    const available = (e: SessionWorkout["exercises"][number]) =>
      !e.skipped && !e.pairAnchorId && !e.routineExercise?.supersetGroupId &&
      e.sets.length < e.targetSets;
    if (!anchor || !available(anchor) || anchor.exerciseId === newExerciseId)
      return actionError("El ejercicio actual ya no está disponible para entrelazar.");

    const matches = workout.exercises.filter(e => e.exerciseId === newExerciseId);
    let partner = matches.find(available);
    if (!partner) {
      if (matches.length) return actionError("Ese ejercicio ya no tiene series disponibles para entrelazar.");
      const exercise = await tx.exercise.findFirst({
        where: { id: newExerciseId, OR: [{ userId: user.id }, { isGlobal: true }] },
      });
      if (!exercise) return actionError("Ejercicio no encontrado");
      partner = await tx.workoutExercise.create({
        data: {
          workoutId: workout.id, exerciseId: newExerciseId, targetSets,
          order: Math.max(...workout.exercises.map(e => e.order)) + 1,
          repsMin: anchor.repsMin, repsMax: anchor.repsMax, restSeconds: anchor.restSeconds,
        },
        include: workoutInclude.exercises.include,
      });
      workout.exercises.push(partner);
    }
    const partnerId = partner.id;
    for (const e of [anchor, partner]) {
      e.pairAnchorId = anchor.id;
      e.setsBeforePair = e.sets.map(set => set.setNumber);
      await tx.workoutExercise.update({
        where: { id: e.id },
        data: { pairAnchorId: anchor.id, setsBeforePair: e.setsBeforePair },
      });
    }
    const index = sessionSteps(workout).findIndex(step =>
      step.workoutExerciseId === partnerId && !partner.setsBeforePair.includes(step.setNumber));
    return actionSuccess({ workoutId: workout.id, index });
  }, { isolationLevel: "Serializable" });
  if (result.success) revalidatePath(`/train/${result.data.workoutId}`);
  return result;
}

const resizeSchema = swapWorkoutExerciseSchema.omit({ newExerciseId: true }).required();

export async function changeWorkoutSets(workoutExerciseId: string, targetSets: number) {
  const user = await requireUser();
  if (!resizeSchema.safeParse({ workoutExerciseId, targetSets }).success) {
    return actionError("Número de series inválido");
  }

  const [updated] = await prisma.workoutExercise.updateManyAndReturn({
    where: {
      id: workoutExerciseId,
      workout: { userId: user.id, status: "IN_PROGRESS" },
      skipped: false,
      sets: { none: { setNumber: { gt: targetSets } } },
    },
    data: { targetSets },
    select: { workoutId: true },
  });
  if (!updated) return actionError("Comprueba que la sesión sigue activa y que incluyes todas las series registradas.");

  revalidatePath(`/train/${updated.workoutId}`);
  return actionSuccess(undefined);
}

export async function swapWorkoutExercise(
  workoutExerciseId: string,
  newExerciseId: string,
  targetSets?: number,
) {
  const user = await requireUser();

  const parsed = swapWorkoutExerciseSchema.safeParse({
    workoutExerciseId,
    newExerciseId,
    targetSets,
  });
  if (!parsed.success) {
    return actionError(parsed.error.issues[0]?.message ?? "Datos inválidos");
  }

  const we = await prisma.workoutExercise.findFirst({
    where: {
      id: parsed.data.workoutExerciseId,
      workout: { userId: user.id, status: "IN_PROGRESS" },
    },
  });
  if (!we) return actionError("Ejercicio no encontrado");

  if (we.exerciseId === parsed.data.newExerciseId) {
    return actionError("Ya estás usando este ejercicio");
  }

  const exercise = await prisma.exercise.findFirst({
    where: {
      id: parsed.data.newExerciseId,
      OR: [{ userId: user.id }, { isGlobal: true }],
    },
  });
  if (!exercise) return actionError("Ejercicio no encontrado");

  const index = await prisma.$transaction(async (tx) => {
    await tx.workoutSet.deleteMany({
      where: { workoutExerciseId: parsed.data.workoutExerciseId },
    });

    await tx.workoutExercise.update({
      where: { id: parsed.data.workoutExerciseId },
      data: {
        exerciseId: parsed.data.newExerciseId,
        setsBeforePair: [],
        targetSets: parsed.data.targetSets,
      },
    });
    if (!we.pairAnchorId) return undefined;
    const updated = await tx.workout.findUniqueOrThrow({
      where: { id: we.workoutId },
      include: workoutInclude,
    });
    return sessionSteps(updated).findIndex(step => step.workoutExerciseId === we.id);
  });

  revalidatePath(`/train/${we.workoutId}`);
  return actionSuccess({ index });
}

export async function finishWorkout(workoutId: string) {
  const user = await requireUser();

  const workout = await prisma.workout.findFirst({
    where: { id: workoutId, userId: user.id, status: "IN_PROGRESS" },
    include: workoutInclude,
  });
  if (!workout) return actionError("Entrenamiento no encontrado");

  const completedAt = new Date();
  const durationSeconds = Math.floor(
    (completedAt.getTime() - workout.startedAt.getTime()) / 1000,
  );

  const personalRecords = await prisma.$transaction(async (transaction) => {
    const updated = await transaction.workout.updateMany({
      where: { id: workoutId, userId: user.id, status: "IN_PROGRESS" },
      data: {
        status: "COMPLETED",
        completedAt,
        durationSeconds,
      },
    });
    if (updated.count === 0) return null;

    return getWorkoutPersonalRecords(user.id, workoutId, transaction);
  });
  if (!personalRecords) return actionError("Entrenamiento no encontrado");

  const progressionResults = computeWorkoutProgressionResults(workout.exercises);

  revalidatePath("/history");
  revalidatePath("/dashboard");
  revalidatePath("/train");

  const totalSets = workout.exercises.reduce(
    (acc, we) => acc + we.sets.length,
    0,
  );
  const totalVolume = calculateWorkoutVolume(workout.exercises);

  return actionSuccess({
    durationSeconds,
    totalSets,
    totalVolume,
    progressionResults,
    personalRecords,
  });
}

export async function getRoutineStartHints(routineId: string) {
  const user = await requireUser();

  const routine = await prisma.routine.findFirst({
    where: { id: routineId, userId: user.id },
    include: {
      exercises: {
        orderBy: { order: "asc" },
        include: { exercise: true },
      },
    },
  });
  if (!routine) return [];

  const previousByExercise = await getPreviousPerformanceByExercise(
    user.id,
    routine.exercises.map((slot) => slot.exerciseId),
    { preferRoutineId: routineId },
  );

  return computeStartTrainingHints(
    routine.exercises.map((slot) => ({
      exerciseName: slot.exercise.name,
      repsMin: slot.repsMin,
      repsMax: slot.repsMax,
      loadProgression: slot.loadProgression,
      previousSets: previousByExercise[slot.exerciseId]?.sets,
    })),
  );
}

export async function cancelWorkout(workoutId: string) {
  const user = await requireUser();

  const { count } = await prisma.workout.updateMany({
    where: { id: workoutId, userId: user.id, status: "IN_PROGRESS" },
    data: { status: "CANCELLED", completedAt: new Date() },
  });

  revalidatePath("/train");
  revalidatePath(`/train/${workoutId}`);
  if (!count) return actionError("Entrenamiento no encontrado");
  return actionSuccess(undefined);
}

export async function getDashboardStats() {
  const user = await requireUser();

  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  weekStart.setHours(0, 0, 0, 0);

  const [lastWorkout, latestRoutine, weekCount, recentExercises] =
    await Promise.all([
      prisma.workout.findFirst({
        where: { userId: user.id, status: "COMPLETED" },
        include: { routine: { select: { name: true } } },
        orderBy: { date: "desc" },
      }),
      prisma.routine.findFirst({
        where: { userId: user.id, isActive: true },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.workout.count({
        where: {
          userId: user.id,
          status: "COMPLETED",
          date: { gte: weekStart },
        },
      }),
      prisma.workoutExercise.findMany({
        where: { workout: { userId: user.id, status: "COMPLETED" } },
        include: { exercise: { select: { name: true, id: true } } },
        orderBy: { workout: { date: "desc" } },
        take: 20,
        distinct: ["exerciseId"],
      }),
    ]);

  const lastUsedRoutine = lastWorkout
    ? await prisma.routine.findFirst({
        where: { id: lastWorkout.routineId, userId: user.id },
      })
    : null;

  return {
    lastWorkout,
    latestRoutine,
    lastUsedRoutine,
    weekCount,
    recentExercises: recentExercises.map((e) => e.exercise),
  };
}
