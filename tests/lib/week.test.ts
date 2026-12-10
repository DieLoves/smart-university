import { describe, expect, it } from "vitest";
import { PAIRS, pairOf, pairRange } from "@/lib/pairs";
import { parseWeek, shiftWeek, weekDays, weekLabel } from "@/lib/week";

describe("parseWeek", () => {
  const wed = new Date("2026-12-09T10:00:00+05:00");
  it("garbage or empty → current Monday", () => {
    expect(parseWeek("garbage", wed)).toBe("2026-12-07");
    expect(parseWeek(undefined, wed)).toBe("2026-12-07");
    expect(parseWeek("2026-02-31", wed)).toBe("2026-12-07");
  });
  it("any day of a week → its Monday", () => {
    expect(parseWeek("2026-12-09", wed)).toBe("2026-12-07");
    expect(parseWeek("2026-12-13", wed)).toBe("2026-12-07");
    expect(parseWeek("2026-12-14", wed)).toBe("2026-12-14");
  });
  it("Sunday 23:30 local is still the same week; Monday 00:30 local starts the next", () => {
    expect(parseWeek(undefined, new Date("2026-12-13T23:30:00+05:00"))).toBe("2026-12-07");
    expect(parseWeek(undefined, new Date("2026-12-14T00:30:00+05:00"))).toBe("2026-12-14");
  });
});

describe("week helpers", () => {
  it("weekDays is Mon–Sat, shiftWeek moves by weeks", () => {
    expect(weekDays("2026-12-07")).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12",
    ]);
    expect(shiftWeek("2026-12-28", 1)).toBe("2027-01-04");
    expect(shiftWeek("2026-12-07", -1)).toBe("2026-11-30");
  });
  it("weekLabel", () => {
    expect(weekLabel("2026-12-07")).toBe("7–13 декабря 2026");
    expect(weekLabel("2026-12-08")).toBe("8–14 декабря 2026");
    expect(weekLabel("2026-11-30")).toBe("30 ноября – 6 декабря 2026");
    expect(weekLabel("2026-12-28")).toBe("28 декабря 2026 – 3 января 2027");
  });
});

describe("pairs", () => {
  it("pairOf uses local time", () => {
    expect(pairOf(new Date("2026-12-09T09:00:00+05:00"))).toBe(0);
    expect(pairOf(new Date("2026-12-09T16:10:00+05:00"))).toBe(4);
    expect(pairOf(new Date("2026-12-09T08:00:00+05:00"))).toBeNull();
    expect(pairOf(new Date("2026-12-09T09:00:00Z"))).toBeNull();
  });
  it("pairRange builds local pair times", () => {
    const { startsAt, endsAt } = pairRange("2026-12-09", 1);
    expect(startsAt.toISOString()).toBe("2026-12-09T05:40:00.000Z");
    expect(endsAt.toISOString()).toBe("2026-12-09T07:10:00.000Z");
    expect(PAIRS).toHaveLength(5);
    expect(() => pairRange("2026-12-09", 5)).toThrow();
  });
});
