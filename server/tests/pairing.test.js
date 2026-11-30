import { describe, it, expect } from "vitest";
import { pairRound } from "../src/services/pairing.js";

// Always returns 0, which makes the shuffle deterministic.
const zeroRng = () => 0;

const idsIn = (pairs) =>
  pairs.flatMap((p) => [p.player1, p.player2]).filter((id) => id !== null);

describe("pairRound, round 1", () => {
  it("pairs an even number of players with no bye", () => {
    const pairs = pairRound(["a", "b", "c", "d"], []);
    expect(pairs).toHaveLength(2);
    expect(pairs.every((p) => p.player2 !== null)).toBe(true);
  });

  it("gives exactly one bye when the count is odd", () => {
    const pairs = pairRound(["a", "b", "c", "d", "e"], []);
    expect(pairs).toHaveLength(3);
    expect(pairs.filter((p) => p.player2 === null)).toHaveLength(1);
  });

  it("uses every player exactly once", () => {
    const players = ["a", "b", "c", "d", "e", "f", "g"];
    for (let run = 0; run < 50; run++) {
      const ids = idsIn(pairRound(players, []));
      expect([...ids].sort()).toEqual([...players].sort());
    }
  });

  it("never pairs a player with themselves", () => {
    const players = ["a", "b", "c", "d", "e", "f"];
    for (let run = 0; run < 50; run++) {
      const pairs = pairRound(players, []);
      expect(pairs.every((p) => p.player1 !== p.player2)).toBe(true);
    }
  });

  it("shuffles instead of pairing in list order", () => {
    // With rng fixed at 0, ["a","b","c","d"] shuffles to ["b","c","d","a"].
    expect(pairRound(["a", "b", "c", "d"], [], zeroRng)).toEqual([
      { player1: "b", player2: "c" },
      { player1: "d", player2: "a" },
    ]);
  });

  it("gives the bye to the last player after the shuffle", () => {
    // With rng fixed at 0, ["a","b","c"] shuffles to ["b","c","a"].
    expect(pairRound(["a", "b", "c"], [], zeroRng)).toEqual([
      { player1: "b", player2: "c" },
      { player1: "a", player2: null },
    ]);
  });

  it("does not change the input array", () => {
    const players = ["a", "b", "c", "d"];
    pairRound(players, [], zeroRng);
    expect(players).toEqual(["a", "b", "c", "d"]);
  });

  it("handles no players", () => {
    expect(pairRound([], [])).toEqual([]);
  });

  it("gives a lone player a bye", () => {
    expect(pairRound(["a"], [])).toEqual([{ player1: "a", player2: null }]);
  });

  it("produces different orders across runs", () => {
    const players = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const seen = new Set();
    for (let run = 0; run < 30; run++) {
      seen.add(JSON.stringify(pairRound(players, [])));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("pairRound, later rounds (naive until PBI-28)", () => {
  it("still pairs in list order and keeps the bye", () => {
    const previousRounds = [{ number: 1, matches: [] }];
    expect(pairRound(["a", "b", "c"], previousRounds)).toEqual([
      { player1: "a", player2: "b" },
      { player1: "c", player2: null },
    ]);
  });
});
