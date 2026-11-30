// PBI-21: GET /api/tournaments/:id/rounds/current and /standings. Also covers
// PBI-23's "displayed standings match the underlying match data" over HTTP;
// standings.test.js covers the calculation itself.
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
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

const pub = (user) => ({ id: user.id, displayName: user.displayName });
const score = (wins1, wins2, draws = 0) => ({ wins1, wins2, draws });
const match = (table, player1, player2, result = null) => ({
  table,
  player1: player1.id,
  player2: player2 && player2.id,
  result,
});

let organizer;
let ajani;
let bolas;
let chandra;

beforeEach(async () => {
  organizer = await addUser("Owner", "organizer");
  ajani = await addUser("Ajani");
  bolas = await addUser("Bolas");
  chandra = await addUser("Chandra");
});

const addTournament = (fields = {}) =>
  Tournament.create({
    name: "Friday Night Magic",
    format: "Modern",
    date: "2099-12-05",
    time: "6:30 PM",
    venue: "Dragon's Lair Games",
    capacity: 8,
    fee: "$10",
    organizer: organizer.id,
    players: [ajani.id, bolas.id, chandra.id],
    ...fields,
  });

const started = (rounds, fields) =>
  addTournament({ status: "in_progress", rounds, ...fields });

const get = (id, path) => request(app).get(`/api/tournaments/${id}/${path}`);

describe.each(["rounds/current", "standings"])("GET .../%s", (path) => {
  it("returns 409 before the tournament starts", async () => {
    const t = await addTournament();
    const res = await get(t.id, path);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("The tournament hasn't started yet.");
  });

  it.each([
    ["an unknown id", "000000000000000000000001"],
    ["something that isn't an id", "not-an-id"],
  ])("returns 404 for %s", async (_label, id) => {
    const res = await get(id, path);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Tournament not found.");
  });

  it("is public, and never shows an email", async () => {
    const t = await started([
      { number: 1, matches: [match(1, ajani, bolas), match(2, chandra, null)] },
    ]);
    const res = await get(t.id, path);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("@");
  });

  it("works right after a real start", async () => {
    const t = await addTournament();
    await request(app)
      .post(`/api/tournaments/${t.id}/start`)
      .set("Authorization", `Bearer ${signToken(organizer)}`)
      .expect(200);
    expect((await get(t.id, path)).status).toBe(200);
  });
});

describe("GET .../rounds/current", () => {
  it("returns the contract's Round, with results and a bye", async () => {
    const t = await started([
      {
        number: 1,
        matches: [
          match(1, ajani, bolas, score(2, 1)),
          match(2, chandra, null, score(2, 0)),
        ],
      },
    ]);
    const ids = t.rounds[0].matches.map((m) => m.id);
    expect((await get(t.id, "rounds/current")).body).toEqual({
      number: 1,
      totalRounds: 2,
      matches: [
        {
          id: ids[0],
          table: 1,
          player1: pub(ajani),
          player2: pub(bolas),
          result: score(2, 1),
        },
        {
          id: ids[1],
          table: 2,
          player1: pub(chandra),
          player2: null,
          result: score(2, 0),
        },
      ],
    });
  });

  it("sends null for a result that isn't reported yet", async () => {
    const t = await started([{ number: 1, matches: [match(1, ajani, bolas)] }]);
    const { matches } = (await get(t.id, "rounds/current")).body;
    expect(matches[0].result).toBeNull();
  });

  it.each(["in_progress", "completed"])(
    "returns the latest round of an event that is %s",
    async (status) => {
      const t = await started(
        [
          { number: 1, matches: [match(1, ajani, bolas, score(2, 0))] },
          { number: 2, matches: [match(1, bolas, chandra)] },
        ],
        { status },
      );
      const { body } = await get(t.id, "rounds/current");
      expect(body.number).toBe(2);
      expect(body.matches[0].player1).toEqual(pub(bolas));
    },
  );
});

describe("GET .../standings", () => {
  it("adds up results from every round, best first", async () => {
    const t = await started([
      {
        number: 1,
        matches: [
          match(1, ajani, bolas, score(0, 2)),
          match(2, chandra, null, score(2, 0)),
        ],
      },
      {
        number: 2,
        matches: [
          match(1, chandra, bolas, score(1, 1, 1)),
          match(2, ajani, null, score(2, 0)),
        ],
      },
    ]);
    const { body } = await get(t.id, "standings");
    // Bolas and Chandra tie on 4 points, so compare that pair in any order.
    const row = (player, points, wins, losses, draws) => ({
      player: pub(player),
      points,
      wins,
      losses,
      draws,
    });
    expect(body).toHaveLength(3);
    expect(body.slice(0, 2)).toEqual(
      expect.arrayContaining([
        row(bolas, 4, 1, 0, 1),
        row(chandra, 4, 1, 0, 1),
      ]),
    );
    expect(body[2]).toEqual(row(ajani, 3, 1, 1, 0));
  });

  it("includes a player who has nothing reported yet", async () => {
    const t = await started([
      { number: 1, matches: [match(1, ajani, bolas), match(2, chandra, null)] },
    ]);
    const { body } = await get(t.id, "standings");
    expect(body.map((r) => r.points)).toEqual([3, 0, 0]);
    expect(body[0].player).toEqual(pub(chandra));
  });

  it("follows a corrected result", async () => {
    const t = await started([
      { number: 1, matches: [match(1, ajani, bolas, score(2, 0))] },
    ]);
    const first = async () =>
      (await get(t.id, "standings")).body[0].player.displayName;
    expect(await first()).toBe("Ajani");

    t.rounds[0].matches[0].result = score(0, 2);
    await t.save();
    expect(await first()).toBe("Bolas");
  });
});
