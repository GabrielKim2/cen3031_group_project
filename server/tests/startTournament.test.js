// PBI-18: POST /api/tournaments/:id/start.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";
import { User } from "../src/models/User.js";
import { signToken } from "../src/services/auth.service.js";

// No passwords are checked here, so users skip bcrypt (slow on purpose).
let n = 0;
const addUser = (role = "player") => {
  n += 1;
  return User.create({
    displayName: `User ${n}`,
    email: `start${n}@example.com`,
    passwordHash: "not-used",
    role,
  });
};
const addPlayers = (count) =>
  Promise.all(Array.from({ length: count }, () => addUser()));

const addTournament = (players, fields = {}) =>
  Tournament.create({
    name: "Friday Night Magic",
    format: "Modern",
    date: "2099-12-05",
    time: "6:30 PM",
    venue: "Dragon's Lair Games",
    capacity: 8,
    fee: "$10",
    organizer: organizer.id,
    players: players.map((p) => p.id),
    ...fields,
  });

const start = (id, user = organizer) => {
  const req = request(app).post(`/api/tournaments/${id}/start`);
  return user ? req.set("Authorization", `Bearer ${signToken(user)}`) : req;
};

// The tournament must still be exactly as it was before the request.
async function expectNotStarted(id) {
  const t = await Tournament.findById(id);
  expect(t.status).toBe("upcoming");
  expect(t.rounds).toHaveLength(0);
}

let organizer;
beforeEach(async () => {
  organizer = await addUser("organizer");
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/tournaments/:id/start", () => {
  it("starts the event and returns it with its roster", async () => {
    const players = await addPlayers(4);
    const t = await addTournament(players);
    const res = await start(t.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: t.id,
      name: "Friday Night Magic",
      format: "Modern",
      date: "2099-12-05",
      time: "6:30 PM",
      venue: "Dragon's Lair Games",
      capacity: 8,
      playerCount: 4,
      fee: "$10",
      description: "",
      organizerId: organizer.id,
      status: "in_progress",
      players: players.map((p) => ({ id: p.id, displayName: p.displayName })),
    });
  });

  it.each([
    [2, 1],
    [4, 2],
    [8, 4],
  ])("pairs %i players at %i tables", async (count, tables) => {
    const players = await addPlayers(count);
    const t = await addTournament(players);
    await start(t.id);

    const { rounds } = await Tournament.findById(t.id);
    expect(rounds).toHaveLength(1);
    expect(rounds[0].number).toBe(1);
    const { matches } = rounds[0];
    expect(matches.map((m) => m.table)).toEqual(
      Array.from({ length: tables }, (_, i) => i + 1),
    );
    expect(matches.every((m) => m.id && m.result === null)).toBe(true);
    // Everyone is paired exactly once.
    const paired = matches.flatMap((m) => [m.player1, m.player2]).map(String);
    expect(paired.sort()).toEqual(players.map((p) => p.id).sort());
  });

  it("records a bye as a 2-0 win for an odd number of players", async () => {
    const players = await addPlayers(5);
    const t = await addTournament(players);
    await start(t.id);

    const { matches } = (await Tournament.findById(t.id)).rounds[0];
    expect(matches).toHaveLength(3);
    const byes = matches.filter((m) => m.player2 === null);
    expect(byes).toHaveLength(1);
    expect(byes[0].result.toObject()).toEqual({ wins1: 2, wins2: 0, draws: 0 });
  });

  it("closes registration", async () => {
    const players = await addPlayers(2);
    const t = await addTournament(players);
    await start(t.id);

    const path = `/api/tournaments/${t.id}/registration`;
    const late = signToken(await addUser());
    const join = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${late}`);
    expect(join.status).toBe(409);
    const drop = await request(app)
      .delete(path)
      .set("Authorization", `Bearer ${signToken(players[0])}`);
    expect(drop.status).toBe(409);
  });

  it("doesn't put rounds in the list or detail responses", async () => {
    const t = await addTournament(await addPlayers(2));
    await start(t.id);
    const list = await request(app).get("/api/tournaments");
    const detail = await request(app).get(`/api/tournaments/${t.id}`);
    expect(list.body[0].status).toBe("in_progress");
    expect(list.body[0]).not.toHaveProperty("rounds");
    expect(detail.body).not.toHaveProperty("rounds");
  });

  describe("permissions", () => {
    it.each([
      ["nobody signed in", () => null, 401],
      ["a registered player", (players) => players[0], 403],
      ["another organizer", () => addUser("organizer"), 403],
    ])("refuses %s", async (_label, who, status) => {
      const players = await addPlayers(2);
      const t = await addTournament(players);
      const res = await start(t.id, await who(players));
      expect(res.status).toBe(status);
      await expectNotStarted(t.id);
    });

    it("refuses an owner who is no longer an organizer", async () => {
      const t = await addTournament(await addPlayers(2));
      await User.findByIdAndUpdate(organizer.id, { role: "player" });
      expect((await start(t.id)).status).toBe(403);
      await expectNotStarted(t.id);
    });

    it.each([
      ["an unknown id", "000000000000000000000001"],
      ["something that isn't an id", "not-an-id"],
    ])("returns 404 for %s", async (_label, id) => {
      const res = await start(id);
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe("Tournament not found.");
    });
  });

  describe("eligibility (409)", () => {
    it.each([0, 1])("refuses with %i players", async (count) => {
      const t = await addTournament(await addPlayers(count));
      const res = await start(t.id);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/At least 2 players/);
      await expectNotStarted(t.id);
    });

    it("starts with a full event but not an overfull one", async () => {
      const players = await addPlayers(3);
      const over = await addTournament(players, { capacity: 2 });
      const res = await start(over.id);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/More players .* than .* seats/);
      await expectNotStarted(over.id);

      const full = await addTournament(players, { capacity: 3 });
      expect((await start(full.id)).status).toBe(200);
    });

    it.each(["in_progress", "completed"])(
      "refuses an event that is %s",
      async (status) => {
        const t = await addTournament(await addPlayers(2), { status });
        const res = await start(t.id);
        expect(res.status).toBe(409);
        expect(res.body.error.message).toMatch(/already started/);
        expect((await Tournament.findById(t.id)).status).toBe(status);
      },
    );
  });

  describe("changes while starting (409)", () => {
    // Runs `change` after the service has read the tournament and paired it,
    // right before it saves, so each race happens on every run.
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

    it("lets only one of two starts succeed", async () => {
      const t = await addTournament(await addPlayers(4));
      const results = await Promise.all([start(t.id), start(t.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it("keeps the first start's pairings", async () => {
      const t = await addTournament(await addPlayers(4));
      let first;
      beforeSaving(async () => {
        expect((await start(t.id)).status).toBe(200);
        first = (await Tournament.findById(t.id)).rounds[0].toObject();
      });
      const res = await start(t.id);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/already started/);
      const { rounds } = await Tournament.findById(t.id);
      expect(rounds[0].toObject()).toEqual(first);
    });

    it.each([
      ["registers", (_players, extra) => ({ $push: { players: extra.id } })],
      ["drops", (players) => ({ $pull: { players: players[0].id } })],
    ])("refuses if a player %s meanwhile", async (_label, change) => {
      const players = await addPlayers(4);
      const extra = await addUser();
      const t = await addTournament(players);
      beforeSaving(() =>
        Tournament.updateOne({ _id: t.id }, change(players, extra)),
      );
      const res = await start(t.id);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/just changed/);
      await expectNotStarted(t.id);

      // Trying again pairs the new roster.
      expect((await start(t.id)).status).toBe(200);
    });
  });
});
