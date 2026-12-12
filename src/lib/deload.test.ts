import { describe, expect, it } from "vitest";
import { readDeload, deloadMessage, monday } from "./deload";

describe("deload reminders", () => {
  const settings = { enabled: true, interval: 4, start: "2026-03-04" };
  const current = "Esta semana toca descarga";
  const upcoming = "La próxima semana toca descarga";

  it.each([
    ["2026-03-02", current], ["2026-03-22", null],
    ["2026-03-23", upcoming], ["2026-03-29", upcoming],
    ["2026-03-30", current], ["2026-04-05", current],
    ["2026-04-06", null], ["2026-04-27", current],
  ] as const)("shows the expected message on %s", (day, expected) => {
    expect(deloadMessage(readDeload(settings), day)).toBe(expected);
  });

  it("uses calendar Mondays across years", () => {
    expect(monday("2027-01-03")).toBe("2026-12-28");
    expect(monday("2027-01-04")).toBe("2027-01-04");
  });

  it("ignores disabled or invalid preferences", () => {
    for (const change of [{ enabled: false }, { interval: 1 }, { interval: 2.5 }, { start: "2026-02-30" }]) {
      expect(deloadMessage(readDeload({ ...settings, ...change }), "2026-03-02")).toBeNull();
    }
    expect(readDeload(undefined)).toBeNull();
  });
});
