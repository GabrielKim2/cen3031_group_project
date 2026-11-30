import { describe, expect, it } from "vitest";
import type { Round } from "../types";
import {
  allReported,
  findPlayerMatch,
  formatResult,
  isLastRound,
  opponentOf,
  roundLabel,
} from "./rounds";

const ana = { id: "ana", displayName: "Ana" };
const ben = { id: "ben", displayName: "Ben" };
const cy = { id: "cy", displayName: "Cy" };

const round: Round = {
  number: 1,
  matches: [
    { id: "m1", table: 1, player1: ana, player2: ben, result: null },
    {
      id: "m2",
      table: 2,
      player1: cy,
      player2: null,
      result: { wins1: 2, wins2: 0, draws: 0 },
    },
  ],
};

describe("round helpers", () => {
  it("shows drawn games only when there are some", () => {
    expect(formatResult({ wins1: 2, wins2: 1, draws: 0 })).toBe("2–1");
    expect(formatResult({ wins1: 1, wins2: 1, draws: 1 })).toBe("1–1–1");
  });

  it("finds a player's match and opponent from either seat", () => {
    const match = findPlayerMatch(round, "ben")!;
    expect(match.id).toBe("m1");
    expect(opponentOf(match, "ben")).toEqual(ana);
    expect(opponentOf(match, "ana")).toEqual(ben);
    expect(opponentOf(findPlayerMatch(round, "cy")!, "cy")).toBeNull();
  });

  it("finds no match for a visitor or someone who isn't playing", () => {
    expect(findPlayerMatch(round, undefined)).toBeUndefined();
    expect(findPlayerMatch(round, "someone-else")).toBeUndefined();
  });

  it("waits for every played match, but not for byes", () => {
    expect(allReported(round)).toBe(false);
    const result = { wins1: 2, wins2: 0, draws: 0 };
    const matches = round.matches.map((m) => ({ ...m, result }));
    expect(allReported({ ...round, matches })).toBe(true);
  });

  it("handles a server that doesn't send the number of rounds", () => {
    expect(roundLabel(round)).toBe("Round 1");
    expect(isLastRound(round)).toBe(false);
    expect(roundLabel({ ...round, totalRounds: 2 })).toBe("Round 1 of 2");
    expect(isLastRound({ ...round, totalRounds: 2 })).toBe(false);
    expect(isLastRound({ ...round, totalRounds: 1 })).toBe(true);
  });
});
