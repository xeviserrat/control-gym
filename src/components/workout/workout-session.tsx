"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppRouter } from "@/hooks/use-app-router";
import { usePendingAction } from "@/hooks/use-pending-action";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AppLink } from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { NextExercisePreview } from "@/components/workout/next-exercise-preview";
import { RestTimer } from "@/components/workout/rest-timer";
import {
  SetInputPanel,
  type SetInputValues,
} from "@/components/workout/set-input-panel";
import { useWorkoutGuard } from "@/hooks/use-workout-guard";
import { WorkoutSummary } from "@/components/workout/workout-summary";
import { AddExercisePicker } from "@/components/routines/add-exercise-picker";
import {
  completeSet,
  finishWorkout,
  skipExercise,
  changeWorkoutSets,
  swapWorkoutExercise,
  pairWorkoutExercise,
  cancelWorkout,
} from "@/lib/actions/workouts";
import type { WorkoutSessionData } from "@/lib/workout/types";
import { MAX_SWAP_SETS } from "@/lib/validations/workout";
import type { WorkoutStep } from "@/lib/workout/steps";

const STORAGE_KEY = "workout-session-state";

interface PersistedState {
  workoutId: string;
  stepIndex: number;
  phase: "set" | "rest";
  draft?: SetInputValues;
}

function getCompletedSetKey(step: WorkoutStep) {
  return `${step.workoutExerciseId}-${step.setNumber}`;
}

function findStepIndex(steps: WorkoutStep[], completedKeys: Set<string>): number {
  const idx = steps.findIndex(
    (s) => !completedKeys.has(getCompletedSetKey(s)),
  );
  return idx === -1 ? Math.max(0, steps.length - 1) : idx;
}

function loadPersistedState(
  workoutId: string,
  steps: WorkoutStep[],
  completedKeys: Set<string>,
): { stepIndex: number; phase: "set" | "rest"; draft?: SetInputValues } {
  if (typeof window === "undefined") {
    return { stepIndex: findStepIndex(steps, completedKeys), phase: "set" };
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed: PersistedState = JSON.parse(stored);
      if (parsed.workoutId === workoutId) {
        return {
          stepIndex: parsed.stepIndex,
          phase: parsed.phase === "rest" ? "rest" : "set",
          draft: parsed.draft,
        };
      }
    }
  } catch {
    // ignore
  }

  return { stepIndex: findStepIndex(steps, completedKeys), phase: "set" };
}

interface WorkoutSessionProps {
  session: WorkoutSessionData;
  exercises: { id: string; name: string; muscleGroup: string | null }[];
}

export function WorkoutSession({ session, exercises }: WorkoutSessionProps) {
  const router = useRouter();
  const appRouter = useAppRouter();
  const { pending, run } = usePendingAction();

  const completedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const we of session.workout.exercises) {
      for (const s of we.sets) {
        keys.add(`${we.id}-${s.setNumber}`);
      }
    }
    return keys;
  }, [session.workout.exercises]);

  const steps = session.steps;

  const [initialState] = useState(() =>
    loadPersistedState(session.workout.id, steps, completedKeys),
  );

  const [phase, setPhase] = useState<"set" | "rest" | "summary">(
    initialState.phase,
  );
  const [stepIndex, setStepIndex] = useState(initialState.stepIndex);
  const [savedDraft, setSavedDraft] = useState(initialState.draft);

  useWorkoutGuard(phase !== "summary");
  const [justCompleted, setJustCompleted] = useState(false);
  type FinishResult = Extract<Awaited<ReturnType<typeof finishWorkout>>, { success: true }>;
  const [finishData, setFinishData] = useState<FinishResult["data"] | null>(null);

  const inputValuesRef = useRef<SetInputValues>({ weight: "", reps: "" });
  const [canSubmit, setCanSubmit] = useState(false);
  const [showSwapPicker, setShowSwapPicker] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [replacementId, setReplacementId] = useState<string | null>(null);
  const [swapSets, setSwapSets] = useState("");
  const [swapError, setSwapError] = useState<string | null>(null);

  const persistState = useCallback(
    (
      index: number,
      currentPhase: "set" | "rest",
      draft?: SetInputValues,
    ) => {
      const state: PersistedState = {
        workoutId: session.workout.id,
        stepIndex: index,
        phase: currentPhase,
      };
      if (draft?.weight || draft?.reps) {
        state.draft = draft;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    },
    [session.workout.id],
  );

  const handleValuesChange = useCallback(
    (values: SetInputValues) => {
      inputValuesRef.current = values;
      setCanSubmit(Boolean(values.weight && values.reps));
      if (phase === "set") {
        persistState(stepIndex, "set", values);
      }
    },
    [phase, persistState, stepIndex],
  );

  const currentStep = steps[stepIndex];
  const nextStep =
    stepIndex < steps.length - 1 ? steps[stepIndex + 1] : null;
  const isLastStep = stepIndex >= steps.length - 1;

  const completedCount = session.workout.exercises.reduce(
    (acc, we) => acc + we.sets.length,
    0,
  );

  function goToStep(index: number) {
    const clamped = Math.max(0, Math.min(index, steps.length - 1));
    closeSwap();
    setStepIndex(clamped);
    setPhase("set");
    setJustCompleted(false);
    persistState(clamped, "set");
  }

  function handleCompleteSet() {
    if (!currentStep) return;

    closeSwap();
    const { weight, reps, rir } = inputValuesRef.current;
    const weightNum = parseFloat(weight);
    const repsNum = parseInt(reps, 10);

    if (isNaN(weightNum) || isNaN(repsNum)) return;

    run(
      async () => {
        const result = await completeSet({
          workoutId: session.workout.id,
          workoutExerciseId: currentStep.workoutExerciseId,
          setNumber: currentStep.setNumber,
          weight: weightNum,
          reps: repsNum,
          rir,
        });

        if (!result.success) return;

        setJustCompleted(true);

        if (currentStep.restSeconds > 0) {
          setPhase("rest");
          persistState(stepIndex, "rest");
        } else {
          advanceStep();
        }

        router.refresh();
      },
      { overlay: false },
    );
  }

  function advanceStep() {
    if (isLastStep) {
      handleFinish();
    } else {
      const next = stepIndex + 1;
      setStepIndex(next);
      setPhase("set");
      setJustCompleted(false);
      persistState(next, "set");
    }
  }

  function handleRestComplete() {
    advanceStep();
  }

  function closeSwap() {
    setShowSwapPicker(false);
    setPairing(false);
    setReplacementId(null);
    setSwapError(null);
  }

  function handleSwapExercise(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentStep || !replacementId || pending) return;

    if (editingSets) {
      const total = Number(swapSets);
      run(async () => {
        const result = await changeWorkoutSets(currentStep.workoutExerciseId, total);
        if (!result.success) {
          setSwapError(result.error);
          return;
        }
        closeSwap();
        if (currentStep.setNumber > total) {
          setSavedDraft(undefined);
          goToStep(steps.findIndex(step =>
            step.workoutExerciseId === currentStep.workoutExerciseId && step.setNumber === total));
        }
        router.refresh();
      }, { message: "Guardando series…" });
      return;
    }

    const firstSetIndex = steps.findIndex(
      (step) => step.workoutExerciseId === currentStep.workoutExerciseId,
    );
    setSwapError(null);
    run(
      async () => {
        const result = await (pairing ? pairWorkoutExercise : swapWorkoutExercise)(
          currentStep.workoutExerciseId,
          replacementId,
          Number(swapSets),
        );
        if (!result.success) {
          setSwapError(result.error);
          return;
        }

        inputValuesRef.current = { weight: "", reps: "" };
        setCanSubmit(false);
        setJustCompleted(false);
        setSavedDraft(undefined);
        closeSwap();
        const index = result.data.index ?? firstSetIndex;
        setStepIndex(index);
        persistState(index, "set");
        router.refresh();
      },
      { message: "Cambiando ejercicio…" },
    );
  }

  function handleFinish() {
    run(
      async () => {
        const result = await finishWorkout(session.workout.id);
        if (result.success) {
          localStorage.removeItem(STORAGE_KEY);
          setFinishData(result.data);
          setPhase("summary");
          router.refresh();
        }
      },
      { message: "Finalizando entrenamiento…" },
    );
  }

  if (phase === "summary" && finishData) {
    return (
      <WorkoutSummary
        workout={{
          ...session.workout,
          durationSeconds: finishData.durationSeconds,
        }}
        progressionResults={finishData.progressionResults}
        personalRecords={finishData.personalRecords}
        totalSets={finishData.totalSets}
        totalVolume={finishData.totalVolume}
      />
    );
  }

  if (!currentStep) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
        <AppLink href="/dashboard" className="text-sm text-muted-foreground">
          Salir del entrenamiento
        </AppLink>
        <Button
          onClick={handleFinish}
          size="lg"
          loading={pending}
          loadingText="Finalizando…"
        >
          Finalizar entrenamiento
        </Button>
      </div>
    );
  }

  const prev = session.previousPerformance[currentStep.exerciseId];
  const editingSets = !pairing && replacementId === currentStep.exerciseId;
  const currentSets = session.workout.exercises
    .find((we) => we.id === currentStep.workoutExerciseId)
    ?.sets ?? [];
  const minSets = editingSets ? Math.max(1, ...currentSets.map(s => s.setNumber)) : 1;
  const existingSet = currentSets.find((s) => s.setNumber === currentStep.setNumber);

  const stepKey = `${currentStep.workoutExerciseId}-${currentStep.exerciseId}-${currentStep.setNumber}-${existingSet?.id ?? "new"}`;

  const available = steps.filter(step =>
    !step.supersetGroupId && !completedKeys.has(getCompletedSetKey(step)));
  const canPair = available.some(step => step.workoutExerciseId === currentStep.workoutExerciseId);
  const partner = available.find(step => step.exerciseId === replacementId);
  const pairedWith = currentStep.supersetGroupId && steps.find(step =>
    step.supersetGroupId === currentStep.supersetGroupId &&
    step.workoutExerciseId !== currentStep.workoutExerciseId);
  const inSession = new Set(session.workout.exercises.map(item => item.exerciseId));
  const pendingIds = new Set(available.map(step => step.exerciseId));
  const choices = pairing ? [
    ...exercises.filter(ex => pendingIds.has(ex.id)).map(ex => ({
      ...ex, muscleGroup: "En esta sesión",
    })),
    ...exercises.filter(ex => !inSession.has(ex.id)),
  ] : exercises;

  const initialDraft =
    phase === "set" && stepIndex === initialState.stepIndex
      ? savedDraft
      : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="border-b border-border px-4 py-3">
        <div className="mb-2">
          <AppLink href="/dashboard" className="text-sm text-muted-foreground">
            Salir del entrenamiento
          </AppLink>
        </div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted-foreground">
            {session.workout.routine.name}
          </p>
          <button
            type="button"
            onClick={() => {
              if (confirm("¿Cancelar entrenamiento?")) {
                run(
                  async () => {
                    await cancelWorkout(session.workout.id);
                    localStorage.removeItem(STORAGE_KEY);
                    appRouter.push("/train");
                  },
                  { message: "Cancelando entrenamiento…" },
                );
              }
            }}
            className="text-xs text-destructive"
          >
            Cancelar
          </button>
        </div>
        <ProgressBar
          value={completedCount}
          max={session.totalSteps}
          className="mt-3"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          {completedCount} / {session.totalSteps} series
        </p>
      </div>

      {phase === "rest" ? (
        <div className="flex flex-1 flex-col px-4 pb-8">
          <RestTimer
            seconds={currentStep.restSeconds}
            onComplete={handleRestComplete}
            onSkip={handleRestComplete}
          />
          {nextStep && (
            <div className="mt-2">
              <NextExercisePreview
                nextStep={nextStep}
                currentStep={currentStep}
                previousSets={
                  session.previousPerformance[nextStep.exerciseId]?.sets
                }
              />
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex-1 px-4 py-6">
            {justCompleted && (
              <p className="mb-4 text-center text-sm font-medium text-success">
                Serie completada
              </p>
            )}

            <div className="text-center">
              <h1 className="text-2xl font-semibold tracking-tight">
                {currentStep.exerciseName}
              </h1>
              <p className="mt-2 text-lg text-muted-foreground">
                Serie {currentStep.setNumber} / {currentStep.totalSets}
              </p>
              {pairedWith && (
                <p className="mt-1 text-sm text-primary">Entrelazado con {pairedWith.exerciseName}</p>
              )}
              {replacementId ? (
                <form
                  onSubmit={handleSwapExercise}
                  className="mt-4 space-y-3 rounded-2xl border border-border bg-surface p-4 text-left"
                >
                  {pairing && (
                    <p className="text-sm">
                      Empezarás por {partner?.exerciseName ?? exercises.find(e => e.id === replacementId)?.name ?? "el nuevo ejercicio"} y
                      alternarás con {currentStep.exerciseName} solo en esta sesión. Se conservan las series registradas.
                    </p>
                  )}
                  {pairing && partner ? (
                    <p className="text-sm font-medium">
                      Ya está en tu sesión. Continuarás en la serie {partner.setNumber} de {partner.totalSets}.
                    </p>
                  ) : (
                    <label className="block text-sm font-medium">
                      {editingSets ? `Series de ${currentStep.exerciseName}` : "Series del nuevo ejercicio"}
                      <input
                        type="number"
                        min={minSets}
                        max={MAX_SWAP_SETS}
                        step={1}
                        required
                        value={swapSets}
                        onChange={(event) => setSwapSets(event.target.value)}
                        disabled={pending}
                        className="mt-1 block w-full rounded-xl border border-border bg-background px-4 py-2.5"
                      />
                    </label>
                  )}
                  {editingSets && (
                    <p className="text-sm text-muted-foreground">
                      Solo para esta sesión. Se conservan las series registradas. Mínimo: {minSets}.
                    </p>
                  )}
                  {!editingSets && !pairing && currentSets.length > 0 && (
                    <p className="text-sm text-muted-foreground">
                      Al confirmar se borrarán las series registradas del ejercicio anterior.
                    </p>
                  )}
                  {swapError && <p role="alert" className="text-sm text-destructive">{swapError}</p>}
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" loading={pending}>
                      {pairing ? "Confirmar entrelazado" : "Confirmar cambio"}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={closeSwap}>
                      Cancelar cambio
                    </Button>
                  </div>
                </form>
              ) : showSwapPicker ? (
                <div className="mt-4 text-left">
                  {!pairing && (
                    <Button type="button" size="sm" variant="secondary" className="mb-3"
                      disabled={pending} onClick={() => setReplacementId(currentStep.exerciseId)}>
                      Cambiar series de {currentStep.exerciseName}
                    </Button>
                  )}
                  {canPair && (
                    <div className="mb-3">
                      <div className="flex gap-2">
                        {[false, true].map(mode => (
                          <Button key={String(mode)} type="button" size="sm"
                            aria-pressed={pairing === mode}
                            variant={pairing === mode ? "primary" : "secondary"}
                            onClick={() => setPairing(mode)} disabled={pending}>
                            {mode ? "Entrelazar" : "Sustituir"}
                          </Button>
                        ))}
                      </div>
                      <p className="mt-2 text-sm text-muted-foreground">
                        {pairing
                          ? "Elige otro ejercicio para alternar las series pendientes. Si ya está en la sesión, se usará sin duplicarlo."
                          : "El ejercicio elegido sustituirá al actual solo en esta sesión."}
                      </p>
                    </div>
                  )}
                  <AddExercisePicker
                    key={String(pairing)}
                    exercises={choices}
                    onAdd={setReplacementId}
                    pending={pending}
                    label="Cambiar ejercicio"
                    excludeExerciseId={currentStep.exerciseId}
                    defaultOpen
                    allowCreate
                    createSubmitLabel="Crear y continuar"
                    onCancel={() => setShowSwapPicker(false)}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setPairing(false);
                    setSwapSets(String(Math.min(currentStep.totalSets, MAX_SWAP_SETS)));
                    setShowSwapPicker(true);
                  }}
                  className="mt-3 text-sm text-primary disabled:opacity-50"
                >
                  Cambiar ejercicio
                </button>
              )}
            </div>

            <div className="mt-8">
              <SetInputPanel
                key={stepKey}
                step={currentStep}
                previousSets={prev?.sets}
                existingSet={existingSet}
                initialDraft={initialDraft}
                onValuesChange={handleValuesChange}
              />
            </div>
          </div>

          <div className="sticky bottom-0 border-t border-border bg-background/95 px-4 py-4 backdrop-blur-md safe-bottom">
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => goToStep(stepIndex - 1)}
                className="flex items-center gap-1 text-sm text-primary disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </button>
              <button
                type="button"
                disabled={stepIndex >= steps.length - 1}
                onClick={() => goToStep(stepIndex + 1)}
                className="flex items-center gap-1 text-sm text-primary disabled:opacity-30"
              >
                Siguiente
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <Button
              size="xl"
              fullWidth
              disabled={!canSubmit}
              loading={pending}
              loadingText="Guardando…"
              onClick={handleCompleteSet}
            >
              Completar serie
            </Button>

            {currentStep.isOptional && (
              <Button
                variant="ghost"
                fullWidth
                className="mt-2"
                loading={pending}
                loadingText="Saltando…"
                onClick={() =>
                  run(
                    async () => {
                      await skipExercise(currentStep.workoutExerciseId);
                      advanceStep();
                    },
                    { overlay: false },
                  )
                }
              >
                Saltar ejercicio
              </Button>
            )}

            {isLastStep && (
              <Button
                variant="secondary"
                fullWidth
                className="mt-2"
                loading={pending}
                loadingText="Finalizando…"
                onClick={handleFinish}
              >
                Finalizar entrenamiento
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
