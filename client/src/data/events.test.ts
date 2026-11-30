import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eventPhase } from "./events";

describe("eventPhase", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 30, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts events from today on as upcoming", () => {
    for (const date of ["2026-11-30", "2026-12-01"]) {
      expect(eventPhase({ status: "upcoming", date })).toBe("upcoming");
    }
  });

  it("counts an event that was never started as past after its date", () => {
    expect(eventPhase({ status: "upcoming", date: "2026-11-29" })).toBe("past");
  });

  it("keeps a started event in progress, even after its date", () => {
    for (const date of ["2026-11-29", "2026-12-01"]) {
      expect(eventPhase({ status: "in_progress", date })).toBe("in_progress");
    }
  });

  it("counts a finished event as past, whatever its date", () => {
    for (const date of ["2026-11-29", "2026-12-01"]) {
      expect(eventPhase({ status: "completed", date })).toBe("past");
    }
  });
});
