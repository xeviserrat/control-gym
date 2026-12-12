ALTER TABLE "workout_exercises"
  ADD COLUMN "pair_anchor_id" UUID,
  ADD COLUMN "sets_before_pair" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
