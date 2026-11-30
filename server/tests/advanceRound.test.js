// PBI-29/31: POST /api/tournaments/:id/rounds/next.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";
import { User } from "../src/models/User.js";
import { signToken } from "../src/services/auth.service.js";

// No passwords are checked here, so users skip bcrypt (slow on purpose).
const addUser = (name, role = "player") =>
  User.create({
    displayName: name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: "not-used",
    role,
  });

const WIN = { wins1: 2, wins2: 0, draws: 0 };
const LOSS = { wins1: 0, wins2: 2, draws: 0 };

let organizer;
let players;
let t;

const as = (user) => ({ Authorization: `Bearer ${signToken(user)}` });
const base = () => `/api/tournaments/${t.id}`;
const advance = (user = organizer, id = t.id) => {
  const req = request(app).post(`/api/tournaments/${id}/rounds/next`);
  return user ? req.set(as(user)) : req;
};
const getRound = async () =>
  (await request(app).get(`${base()}/rounds/current`)).body;
const report = (matchId, result) =>
  request(app)
    .post(`${base()}/matches/${matchId}/result`)
    .set(as(organizer))
    .send(result);
const load = () => Tournament.findById(t.id);

// Reports a win for player 1 at every table of the current round.
async function reportAll() {
  for (const m of (await getRound()).matches) {
    if (m.player2) await report(m.id, WIN).expect(200);
  }
}

// A started event. `results` fills in round 1, table by table.
async function startedEvent(size, results = []) {
  players = await Promise.all(
    Array.from({ length: size }, (_, i) => addUser(`Player${i + 1}`)),
  );
  const matches = [];
  for (let i = 0; i < size; i += 2) {
    const player2 = players[i + 1]?.id ?? null;
    const table = matches.length + 1;
    const result = player2 ? (results[table - 1] ?? null) : WIN;
    matches.push({ table, player1: players[i].id, player2, result });
  }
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
    rounds: [{ number: 1, matches }],
  });
}

// The tournament must still be in round 1, exactly as it was.
async function expectStillRoundOne() {
  const saved = await load();
  expect(saved.rounds).toHaveLength(1);
  expect(saved.status).toBe("in_progress");
}

beforeEach(async () => {
  organizer = await addUser("Owner", "organizer");
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("pairing the next round", () => {
  it("returns the tournament, and the new round becomes the current one", async () => {
    await startedEvent(4, [WIN, LOSS]);
    const res = await advance();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: t.id,
      status: "in_progress",
      playerCount: 4,
      players: players.map((p) => ({ id: p.id, displayName: p.displayName })),
    });

    const round = await getRound();
    expect(round).toMatchObject({ number: 2, totalRounds: 2 });
    expect(round.matches.map((m) => [m.table, m.result])).toEqual([
      [1, null],
      [2, null],
    ]);
    // Winners (players 1 and 4) meet at table 1, and the losers at table 2.
    const ids = round.matches.map((m) => [m.player1.id, m.player2.id].sort());
    const pair = (a, b) => [players[a].id, players[b].id].sort();
    expect(ids).toEqual([pair(0, 3), pair(1, 2)]);
  });

  it("keeps earlier rounds and their results", async () => {
    await startedEvent(4, [WIN, LOSS]);
    const before = (await load()).rounds[0].toObject();
    await advance();
    expect((await load()).rounds[0].toObject()).toEqual(before);
  });

  it("gives the bye to someone new, recorded as a 2-0 win", async () => {
    await startedEvent(3, [WIN]); // player 3 has the bye, player 2 lost
    await advance();
    const { matches } = await getRound();
    const bye = matches.find((m) => m.player2 === null);
    expect(bye.player1.id).toBe(players[1].id);
    expect(bye.result).toEqual(WIN);
  });

  it("uses a corrected result", async () => {
    await startedEvent(4, [WIN, WIN]);
    await report(t.rounds[0].matches[0].id, LOSS).expect(200);
    await advance().expect(200);
    const top = (await getRound()).matches[0];
    expect([top.player1.id, top.player2.id].sort()).toEqual(
      [players[1].id, players[2].id].sort(),
    );
  });
});

describe("finishing the event", () => {
  it("completes it after the last round, with no new round", async () => {
    await startedEvent(2, [WIN]);
    const res = await advance();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("completed");
    const saved = await load();
    expect(saved.status).toBe("completed");
    expect(saved.rounds).toHaveLength(1);
  });

  it("leaves the last round and the standings readable", async () => {
    await startedEvent(2, [WIN]);
    await advance();
    expect((await getRound()).number).toBe(1);
    const { body } = await request(app).get(`${base()}/standings`);
    expect(body.map((s) => [s.player.id, s.points])).toEqual([
      [players[0].id, 3],
      [players[1].id, 0],
    ]);
  });

  it("refuses more results and more rounds (409)", async () => {
    await startedEvent(2, [WIN]);
    await advance();
    const again = await advance();
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe("This tournament is over.");
    expect((await report(t.rounds[0].matches[0].id, LOSS)).status).toBe(409);
  });

  it.each([
    [2, 1],
    [3, 2],
    [5, 3],
    [8, 3],
  ])("runs a whole event for %i players in %i rounds", async (size, rounds) => {
    await startedEvent(size);
    for (let number = 1; number <= rounds; number++) {
      expect(await getRound()).toMatchObject({ number, totalRounds: rounds });
      await reportAll();
      const { body } = await advance().expect(200);
      expect(body.status).toBe(number < rounds ? "in_progress" : "completed");
    }
    const { body } = await request(app).get(`${base()}/standings`);
    expect(body).toHaveLength(size);
    for (const s of body) expect(s.wins + s.losses).toBe(rounds);
  });
});

describe("refusals", () => {
  it.each([
    ["nobody signed in", () => null, 401],
    ["a registered player", () => players[0], 403],
    ["another organizer", () => addUser("Rival", "organizer"), 403],
  ])("refuses %s", async (_label, who, status) => {
    await startedEvent(4, [WIN, WIN]);
    expect((await advance(await who())).status).toBe(status);
    await expectStillRoundOne();
  });

  it("refuses an owner who is no longer an organizer", async () => {
    await startedEvent(4, [WIN, WIN]);
    await User.findByIdAndUpdate(organizer.id, { role: "player" });
    expect((await advance()).status).toBe(403);
    await expectStillRoundOne();
  });

  it.each([
    ["an unknown id", "000000000000000000000001"],
    ["something that isn't an id", "not-an-id"],
  ])("returns 404 for %s", async (_label, id) => {
    expect((await advance(organizer, id)).status).toBe(404);
  });

  it("returns 409 before the tournament starts", async () => {
    await startedEvent(4);
    await Tournament.updateOne(
      { _id: t.id },
      { status: "upcoming", rounds: [] },
    );
    const res = await advance();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("The tournament hasn't started yet.");
  });

  it.each([
    ["every", []],
    ["one", [WIN]],
  ])("returns 409 while %s result is missing", async (_label, results) => {
    await startedEvent(4, results);
    const res = await advance();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      "Report every result in this round first.",
    );
    await expectStillRoundOne();
  });
});

describe("changes while advancing (409)", () => {
  // Runs `change` after the service has paired the next round, right before it
  // saves, so each race happens on every run.
  function beforeSaving(change) {
    const save = Tournament.findOneAndUpdate.bind(Tournament);
    vi.spyOn(Tournament, "findOneAndUpdate").mockImplementationOnce(
      (...args) => ({
        populate: async (...fields) => {
          await change();
          return save(...args).populate(...fields);
        },
      }),
    );
  }

  it("pairs one round when the button is pressed twice", async () => {
    await startedEvent(4, [WIN, WIN]);
    beforeSaving(() => advance().expect(200));
    const res = await advance();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/just changed/);
    expect((await load()).rounds).toHaveLength(2);
  });

  it("refuses if a result is corrected meanwhile, and works when retried", async () => {
    await startedEvent(4, [WIN, WIN]);
    beforeSaving(() => report(t.rounds[0].matches[0].id, LOSS).expect(200));
    expect((await advance()).status).toBe(409);
    await expectStillRoundOne();

    expect((await advance()).status).toBe(200);
    const top = (await getRound()).matches[0];
    expect([top.player1.id, top.player2.id]).toContain(players[1].id);
  });

  it("doesn't finish the event on a result that was just corrected", async () => {
    await startedEvent(2, [WIN]);
    beforeSaving(() => report(t.rounds[0].matches[0].id, LOSS).expect(200));
    expect((await advance()).status).toBe(409);
    await expectStillRoundOne();
  });
});
