import { describe, expect, it } from "vitest";
import type { Standing, Tournament, TournamentStatus } from "../types";
import { eventsPlayed, totalRecord } from "./record";

const row = (
  id: string,
  wins: number,
  losses: number,
  draws: number,
): Standing => ({
  player: { id, displayName: id },
  points: wins * 3 + draws,
  wins,
  losses,
  draws,
});

describe("totalRecord", () => {
  it("adds up only this player's results from every event", () => {
    const standings = [
      [row("ana", 2, 0, 1), row("ben", 1, 2, 0)],
      [row("ben", 3, 0, 0), row("ana", 1, 2, 0)],
    ];
    expect(totalRecord(standings, "ana")).toEqual({
      wins: 3,
      losses: 2,
      draws: 1,
    });
  });

  it("is all zeros without any results", () => {
    const none = { wins: 0, losses: 0, draws: 0 };
    expect(totalRecord([], "ana")).toEqual(none);
    expect(totalRecord([[row("ben", 1, 0, 0)]], "ana")).toEqual(none);
  });
});

describe("eventsPlayed", () => {
  const event = (
    id: string,
    status: TournamentStatus,
    organizerId = "olivia",
  ) => ({ id, status, organizerId }) as Tournament;

  it("skips upcoming events and events the user hosts", () => {
    const events = [
      event("upcoming", "upcoming"),
      event("started", "in_progress"),
      event("finished", "completed"),
      event("hosted", "completed", "ana"),
    ];
    expect(eventsPlayed(events, "ana").map((e) => e.id)).toEqual([
      "started",
      "finished",
    ]);
  });
});
