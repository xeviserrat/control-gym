import { z } from "zod";

const week = 7 * 86400000;

export function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
}

// UTC represents calendar dates only, so DST cannot shorten a calendar week.
export function monday(day: string) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

const schema = z.object({
  enabled: z.boolean(),
  interval: z.number().int().safe().min(2),
  start: z.string().date().transform(monday),
});

export type Deload = z.infer<typeof schema>;

export function readDeload(value: unknown): Deload | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

export function deloadMessage(settings: Deload | null, today: string) {
  if (!settings?.enabled) return null;
  const elapsed = (Date.parse(monday(today)) - Date.parse(settings.start)) / week;
  if (elapsed < 0) return null;
  const position = elapsed % settings.interval;
  if (position === 0) return "Esta semana toca descarga";
  if (position === settings.interval - 1) return "La próxima semana toca descarga";
  return null;
}
