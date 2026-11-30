import { describe, it, expect } from "vitest";
import { pairRound, totalRounds } from "../src/services/pairing.js";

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

// A finished match: player1 beat player2. With no player2, it's a bye.
const beat = (player1, player2 = null) => ({
  player1,
  player2,
  result: { wins1: 2, wins2: 0, draws: 0 },
});
const drew = (player1, player2) => ({
  player1,
  player2,
  result: { wins1: 1, wins2: 1, draws: 1 },
});
const round = (number, ...matches) => ({ number, matches });

// Pairs as text in a fixed order, so tests don't depend on who is player 1.
const tables = (pairs) =>
  pairs.map(({ player1, player2 }) => [player1, player2].sort().join("-"));

describe("pairRound, later rounds", () => {
  it("pairs players with the same points", () => {
    const rounds = [round(1, beat("a", "b"), beat("c", "d"))];
    for (let run = 0; run < 20; run++) {
      expect(tables(pairRound(["a", "b", "c", "d"], rounds))).toEqual([
        "a-c",
        "b-d",
      ]);
    }
  });

  it("puts the leaders at table 1", () => {
    const rounds = [
      round(1, beat("a", "b"), beat("c", "d"), beat("e", "f"), beat("g", "h")),
      round(2, beat("a", "c"), beat("e", "g"), beat("b", "d"), beat("f", "h")),
    ];
    const players = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(tables(pairRound(players, rounds))[0]).toBe("a-e");
  });

  it("varies the pairings among players with the same points", () => {
    const rounds = [
      round(1, beat("a", "b"), beat("c", "d"), beat("e", "f"), beat("g", "h")),
    ];
    const players = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const seen = new Set();
    for (let run = 0; run < 30; run++) {
      seen.add(tables(pairRound(players, rounds)).join());
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("goes back and changes a pair rather than repeat a match", () => {
    // a and b lead with 3 points each. Pairing them first would leave c and d,
    // who have met, so that pair has to be undone.
    const rounds = [
      round(1, { ...beat("c", "d"), result: null }, beat("a"), beat("b")),
    ];
    for (let run = 0; run < 20; run++) {
      const result = tables(pairRound(["a", "b", "c", "d"], rounds));
      expect([["a-c", "b-d"].join(), ["a-d", "b-c"].join()]).toContain(
        [...result].sort().join(),
      );
    }
  });

  it("gives the bye to the lowest player", () => {
    const rounds = [round(1, beat("a", "b"), beat("c"))];
    expect(pairRound(["a", "b", "c"], rounds)).toContainEqual({
      player1: "b",
      player2: null,
    });
  });

  it("never gives anyone a second bye", () => {
    // b, d, and e are all lowest, with 3 points. d and e have had byes.
    const rounds = [
      round(1, beat("a", "b"), beat("c", "d"), beat("e")),
      round(2, drew("a", "c"), beat("b", "e"), beat("d")),
    ];
    for (let run = 0; run < 20; run++) {
      const pairs = pairRound(["a", "b", "c", "d", "e"], rounds);
      expect(pairs.at(-1)).toEqual({ player1: "b", player2: null });
    }
  });

  it("gives the bye to the next lowest if the rest can't be paired", () => {
    // e is lowest, but a has met everyone else, so e has to play a.
    const rounds = [
      round(1, drew("a", "b")),
      round(2, drew("a", "c")),
      round(3, drew("a", "d")),
    ];
    for (let run = 0; run < 20; run++) {
      const pairs = pairRound(["a", "b", "c", "d", "e"], rounds);
      expect(tables(pairs)).toContain("a-e");
      expect(["b", "c", "d"]).toContain(pairs.at(-1).player1);
    }
  });

  it("allows a rematch only when nothing else is possible", () => {
    const rounds = [round(1, beat("a", "b"))];
    expect(tables(pairRound(["a", "b"], rounds))).toEqual(["a-b"]);
  });

  it("still pairs everyone once every player has had a bye", () => {
    const rounds = [
      round(1, beat("a", "b"), beat("c")),
      round(2, beat("a", "c"), beat("b")),
      round(3, beat("b", "c"), beat("a")),
    ];
    const pairs = pairRound(["a", "b", "c"], rounds);
    expect(idsIn(pairs).sort()).toEqual(["a", "b", "c"]);
    expect(pairs.at(-1).player2).toBeNull();
  });

  it("does not change its input", () => {
    const players = ["a", "b", "c", "d"];
    const rounds = [round(1, beat("a", "b"), beat("c", "d"))];
    const copy = structuredClone(rounds);
    pairRound(players, rounds);
    expect(players).toEqual(["a", "b", "c", "d"]);
    expect(rounds).toEqual(copy);
  });
});

describe("whole events", () => {
  // Plays every round with random results. Checks the promises that matter:
  // everyone is paired once, nobody meets twice, nobody gets two byes.
  function playEvent(size) {
    const players = Array.from({ length: size }, (_, i) => `p${i}`);
    const rounds = [];
    const met = new Set();
    for (let number = 1; number <= totalRounds(size); number++) {
      const pairs = pairRound(players, rounds);
      expect(idsIn(pairs).sort()).toEqual([...players].sort());
      expect(pairs.filter((p) => !p.player2)).toHaveLength(size % 2);
      for (const table of tables(pairs)) {
        expect(met.has(table)).toBe(false); // a second bye shows up here too
        met.add(table);
      }
      const matches = pairs.map((p) => {
        const draw = { wins1: 1, wins2: 1, draws: 1 };
        const lost = { wins1: 0, wins2: 2, draws: 0 };
        const won = { wins1: 2, wins2: 0, draws: 0 };
        const any = [won, won, lost, lost, draw];
        const pick = any[Math.floor(Math.random() * any.length)];
        return { ...p, result: p.player2 ? pick : won };
      });
      rounds.push({ number, matches });
    }
  }

  it("never repeats a match or a bye, for 2 to 20 players", () => {
    for (let size = 2; size <= 20; size++) {
      for (let run = 0; run < 20; run++) playEvent(size);
    }
  });

  it("handles the biggest event the app allows", () => {
    playEvent(256);
    playEvent(255);
  });
});

describe("totalRounds", () => {
  it.each([
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 3],
    [8, 3],
    [9, 4],
    [16, 4],
    [17, 5],
    [128, 7],
    [129, 8],
    [256, 8],
  ])("runs %i players for %i rounds", (size, rounds) => {
    expect(totalRounds(size)).toBe(rounds);
  });
});
