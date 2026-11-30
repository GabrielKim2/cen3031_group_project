// PBI-24/26/27: POST /api/tournaments/:id/matches/:matchId/result.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";
import { User } from "../src/models/User.js";
import { signToken } from "../src/services/auth.service.js";
import { validateMatchResult } from "../src/validation/tournament.validation.js";

// No passwords are checked here, so users skip bcrypt (slow on purpose).
const addUser = (name, role = "player") =>
  User.create({
    displayName: name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: "not-used",
    role,
  });

const score = (wins1, wins2, draws = 0) => ({ wins1, wins2, draws });
const BYE = score(2, 0);
const pub = (user) => ({ id: user.id, displayName: user.displayName });

let organizer;
let players;
let t;

// Round 1: table 1 and table 2 are unreported, table 3 is a bye.
const roundOne = () => ({
  number: 1,
  matches: [
    { table: 1, player1: players[0].id, player2: players[1].id },
    { table: 2, player1: players[2].id, player2: players[3].id },
    { table: 3, player1: players[4].id, player2: null, result: BYE },
  ],
});
const roundTwo = () => ({
  number: 2,
  matches: [{ table: 1, player1: players[0].id, player2: players[2].id }],
});

beforeEach(async () => {
  organizer = await addUser("Owner", "organizer");
  players = await Promise.all(
    ["Ajani", "Bolas", "Chandra", "Domri", "Elspeth"].map((n) => addUser(n)),
  );
  t = await Tournament.create({
    name: "Friday Night Magic",
    format: "Modern",
    date: "2099-12-05",
    time: "6:30 PM",
    venue: "Dragon's Lair Games",
    capacity: 8,
    fee: "$10",
    organizer: organizer.id,
    players: players.map((p) => p.id),
    status: "in_progress",
    rounds: [roundOne()],
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const matchId = (table, round = 0) => t.rounds[round].matches[table - 1].id;

const report = (
  match,
  result,
  { user = organizer, tournamentId = t.id } = {},
) => {
  const req = request(app)
    .post(`/api/tournaments/${tournamentId}/matches/${match}/result`)
    .send(result);
  return user ? req.set("Authorization", `Bearer ${signToken(user)}`) : req;
};

// Every stored result, round by round.
async function savedResults() {
  const saved = await Tournament.findById(t.id);
  return saved.rounds.map((r) =>
    r.matches.map((m) => m.result?.toObject() ?? null),
  );
}
const expectUnchanged = async () =>
  expect(await savedResults()).toEqual([[null, null, BYE]]);

describe("reporting a result", () => {
  it("saves it and returns the updated round", async () => {
    const res = await report(matchId(1), score(2, 1));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      number: 1,
      totalRounds: 3,
      matches: [
        {
          id: matchId(1),
          table: 1,
          player1: pub(players[0]),
          player2: pub(players[1]),
          result: score(2, 1),
        },
        {
          id: matchId(2),
          table: 2,
          player1: pub(players[2]),
          player2: pub(players[3]),
          result: null,
        },
        {
          id: matchId(3),
          table: 3,
          player1: pub(players[4]),
          player2: null,
          result: BYE,
        },
      ],
    });
    expect(await savedResults()).toEqual([[score(2, 1), null, BYE]]);
  });

  it("changes nothing else about the tournament", async () => {
    const before = (await Tournament.findById(t.id)).toObject();
    await report(matchId(2), score(1, 1, 1));
    const after = (await Tournament.findById(t.id)).toObject();
    before.rounds[0].matches[1].result = score(1, 1, 1);
    before.__v += 1; // so that advancing the round notices
    expect({ ...after, updatedAt: null }).toEqual({
      ...before,
      updatedAt: null,
    });
  });

  it("replaces the result when reported again", async () => {
    await report(matchId(1), score(2, 1));
    const res = await report(matchId(1), score(0, 2));
    expect(res.status).toBe(200);
    expect(res.body.matches[0].result).toEqual(score(0, 2));
    expect(await savedResults()).toEqual([[score(0, 2), null, BYE]]);
  });

  it("shows up in the round and the standings, and so does a correction", async () => {
    const get = async (path) =>
      (await request(app).get(`/api/tournaments/${t.id}/${path}`)).body;
    const pointsOf = async (player) =>
      (await get("standings")).find((s) => s.player.id === player.id).points;

    await report(matchId(1), score(2, 0));
    expect((await get("rounds/current")).matches[0].result).toEqual(
      score(2, 0),
    );
    expect(await pointsOf(players[0])).toBe(3);
    expect(await pointsOf(players[1])).toBe(0);

    await report(matchId(1), score(0, 2));
    expect(await pointsOf(players[0])).toBe(0);
    expect(await pointsOf(players[1])).toBe(3);
  });

  it("only stores the three counts", async () => {
    const res = await report(matchId(1), {
      ...score(2, 0),
      winner: "me",
      player1: players[4].id,
    });
    expect(res.status).toBe(200);
    expect(res.body.matches[0].player1).toEqual(pub(players[0]));
    expect(await savedResults()).toEqual([[score(2, 0), null, BYE]]);
  });

  it("works on the current round and leaves earlier rounds alone", async () => {
    t.rounds.push(roundTwo());
    await t.save();
    const res = await report(matchId(1, 1), score(1, 2));
    expect(res.status).toBe(200);
    expect(res.body.number).toBe(2);
    expect(await savedResults()).toEqual([[null, null, BYE], [score(1, 2)]]);
  });
});

describe("permissions", () => {
  it.each([
    ["nobody signed in", () => null, 401],
    ["a player in the match", () => players[0], 403],
    ["another organizer", () => addUser("Rival", "organizer"), 403],
  ])("refuses %s", async (_label, who, status) => {
    const res = await report(matchId(1), score(2, 0), { user: await who() });
    expect(res.status).toBe(status);
    await expectUnchanged();
  });

  it("refuses an owner who is no longer an organizer", async () => {
    await User.findByIdAndUpdate(organizer.id, { role: "player" });
    expect((await report(matchId(1), score(2, 0))).status).toBe(403);
    await expectUnchanged();
  });

  it("says why another organizer was refused", async () => {
    const rival = await addUser("Rival", "organizer");
    const res = await report(matchId(1), score(2, 0), { user: rival });
    expect(res.body.error.message).toBe(
      "Only this tournament's organizer can report results.",
    );
  });
});

describe("matches that can't be reported", () => {
  it.each([
    ["an unknown id", "000000000000000000000001"],
    ["something that isn't an id", "not-an-id"],
  ])("returns 404 for a tournament with %s", async (_label, tournamentId) => {
    const res = await report(matchId(1), score(2, 0), { tournamentId });
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Tournament not found.");
  });

  it.each([
    ["an unknown id", "000000000000000000000001"],
    ["something that isn't an id", "not-an-id"],
  ])("returns 404 for a match with %s", async (_label, id) => {
    const res = await report(id, score(2, 0));
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Match not found.");
    await expectUnchanged();
  });

  it("returns 404 for a match from an earlier round", async () => {
    t.rounds.push(roundTwo());
    await t.save();
    const res = await report(matchId(1), score(2, 0));
    expect(res.status).toBe(404);
    expect(await savedResults()).toEqual([[null, null, BYE], [null]]);
  });

  it("returns 404 for another tournament's match", async () => {
    const other = await Tournament.create({
      ...t.toObject(),
      _id: undefined,
      rounds: [roundOne()],
    });
    const res = await report(other.rounds[0].matches[0].id, score(2, 0));
    expect(res.status).toBe(404);
    const saved = await Tournament.findById(other.id);
    expect(saved.rounds[0].matches[0].result).toBeNull();
  });

  it("returns 409 for a bye", async () => {
    const res = await report(matchId(3), score(0, 2));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("A bye doesn't need a result.");
    await expectUnchanged();
  });

  it("returns 409 before the tournament starts", async () => {
    const id = matchId(1);
    await Tournament.updateOne(
      { _id: t.id },
      { status: "upcoming", rounds: [] },
    );
    const res = await report(id, score(2, 0));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("The tournament hasn't started yet.");
  });

  it("returns 409 after the tournament is completed", async () => {
    await Tournament.updateOne({ _id: t.id }, { status: "completed" });
    const res = await report(matchId(1), score(2, 0));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("This tournament is over.");
    await expectUnchanged();
  });
});

describe("changes while reporting", () => {
  // Runs `change` after the service has read the tournament, right before it
  // saves, so each race happens on every run.
  function beforeSaving(change) {
    const save = Tournament.findOneAndUpdate.bind(Tournament);
    vi.spyOn(Tournament, "findOneAndUpdate").mockImplementationOnce(
      async (...args) => {
        await change();
        return save(...args);
      },
    );
  }

  it("keeps both results when two tables are reported at once", async () => {
    beforeSaving(() => report(matchId(2), score(0, 2)).expect(200));
    const res = await report(matchId(1), score(2, 0));
    expect(res.status).toBe(200);
    expect(res.body.matches[1].result).toEqual(score(0, 2));
    expect(await savedResults()).toEqual([[score(2, 0), score(0, 2), BYE]]);
  });

  it("refuses if the next round was paired meanwhile", async () => {
    beforeSaving(() =>
      Tournament.updateOne({ _id: t.id }, { $push: { rounds: roundTwo() } }),
    );
    const res = await report(matchId(1), score(2, 0));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/round just ended/);
    expect(await savedResults()).toEqual([[null, null, BYE], [null]]);
  });

  it("refuses if the tournament was completed meanwhile", async () => {
    beforeSaving(() =>
      Tournament.updateOne({ _id: t.id }, { status: "completed" }),
    );
    expect((await report(matchId(1), score(2, 0))).status).toBe(409);
    await expectUnchanged();
  });
});

describe("invalid results", () => {
  it.each([
    ["an impossible score", score(2, 2)],
    ["missing counts", {}],
    ["no body", undefined],
    ["a database operator", { wins1: { $gt: 0 }, wins2: 0, draws: 0 }],
  ])("returns 400 for %s and saves nothing", async (_label, body) => {
    const res = await report(matchId(1), body);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(
      "That isn't a possible best-of-three result.",
    );
    expect(res.body.error.fields.result).toBeTruthy();
    await expectUnchanged();
  });

  it("doesn't erase a result that was already saved", async () => {
    await report(matchId(1), score(2, 1));
    expect((await report(matchId(1), score(3, 0))).status).toBe(400);
    expect(await savedResults()).toEqual([[score(2, 1), null, BYE]]);
  });
});

describe("validateMatchResult", () => {
  // Tries every score from 0 to 4 and compares with a list written by hand.
  it("accepts exactly the possible best-of-three scores", () => {
    const accepted = [];
    for (let w1 = 0; w1 <= 4; w1++) {
      for (let w2 = 0; w2 <= 4; w2++) {
        for (let d = 0; d <= 4; d++) {
          const { errors } = validateMatchResult(score(w1, w2, d));
          if (!Object.keys(errors).length) accepted.push(`${w1}-${w2}-${d}`);
        }
      }
    }
    expect(accepted).toEqual([
      "0-0-1",
      "0-0-2",
      "0-0-3",
      "0-1-0",
      "0-1-1",
      "0-1-2",
      "0-2-0",
      "0-2-1",
      "1-0-0",
      "1-0-1",
      "1-0-2",
      "1-1-0",
      "1-1-1",
      "1-2-0",
      "2-0-0",
      "2-0-1",
      "2-1-0",
    ]);
  });

  it.each([-1, 1.5, "2", null, undefined, true, NaN, [1]])(
    "rejects %s as any of the counts",
    (bad) => {
      for (const key of ["wins1", "wins2", "draws"]) {
        const { errors } = validateMatchResult({ ...score(1, 0), [key]: bad });
        expect(errors.result).toMatch(/whole numbers/);
      }
    },
  );
});
