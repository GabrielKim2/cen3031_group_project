import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";

let counter = 0;

// Creates an account through the real endpoint and returns its token + user.
async function signUp(role = "player") {
  counter += 1;
  const res = await request(app)
    .post("/api/users/register")
    .send({
      displayName: `Test User ${counter}`,
      email: `reg-test-${counter}@example.com`,
      password: "password123",
      role,
    });
  return res.body;
}

const auth = (account) => ({ Authorization: `Bearer ${account.token}` });

// Creates a tournament through the real endpoint, as the given organizer.
async function makeTournament(organizer, overrides = {}) {
  const res = await request(app)
    .post("/api/tournaments")
    .set(auth(organizer))
    .send({
      name: "Friday Night Magic",
      format: "Standard",
      date: "2099-01-01",
      time: "6:30 PM",
      venue: "The Local Game Store",
      capacity: 4,
      fee: "$10",
      description: "",
      ...overrides,
    });
  return res.body;
}

const register = (account, id) =>
  request(app).post(`/api/tournaments/${id}/registration`).set(auth(account));
const drop = (account, id) =>
  request(app).delete(`/api/tournaments/${id}/registration`).set(auth(account));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/tournaments/:id/registration", () => {
  it("registers the signed-in player and returns the roster", async () => {
    const organizer = await signUp("organizer");
    const player = await signUp();
    const t = await makeTournament(organizer);

    const res = await register(player, t.id);
    expect(res.status).toBe(201);
    expect(res.body.playerCount).toBe(1);
    expect(res.body.players).toEqual([
      { id: player.user.id, displayName: player.user.displayName },
    ]);
  });

  it("requires a login", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    const res = await request(app).post(
      `/api/tournaments/${t.id}/registration`,
    );
    expect(res.status).toBe(401);
  });

  it("rejects the organizer of the tournament (403)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    const res = await register(organizer, t.id);
    expect(res.status).toBe(403);
  });

  it("rejects a duplicate registration (409)", async () => {
    const organizer = await signUp("organizer");
    const player = await signUp();
    const t = await makeTournament(organizer);
    await register(player, t.id);
    const res = await register(player, t.id);
    expect(res.status).toBe(409);
  });

  it("rejects registration when the tournament is full (409)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer, { capacity: 2 });
    await register(await signUp(), t.id);
    await register(await signUp(), t.id);
    const res = await register(await signUp(), t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/full/i);
  });

  // Runs `change` after the service has checked the tournament, right before it
  // saves, so the race happens on every run.
  function beforeSaving(change) {
    const save = Tournament.updateOne.bind(Tournament);
    vi.spyOn(Tournament, "updateOne").mockImplementationOnce(
      async (...args) => {
        await change();
        return save(...args);
      },
    );
  }

  it("gives the last seat to only one of two players (409)", async () => {
    const organizer = await signUp("organizer");
    const [first, winner, late] = [
      await signUp(),
      await signUp(),
      await signUp(),
    ];
    const t = await makeTournament(organizer, { capacity: 2 });
    await register(first, t.id);

    beforeSaving(() => register(winner, t.id).expect(201));
    const res = await register(late, t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/full/i);
    const { players } = await Tournament.findById(t.id);
    expect(players.map(String)).toEqual([first.user.id, winner.user.id]);
  });

  it("rejects registration if the tournament starts meanwhile (409)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    for (let i = 0; i < 2; i++) await register(await signUp(), t.id);

    beforeSaving(() =>
      request(app)
        .post(`/api/tournaments/${t.id}/start`)
        .set(auth(organizer))
        .expect(200),
    );
    const res = await register(await signUp(), t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/started/i);
    expect((await Tournament.findById(t.id)).players).toHaveLength(2);
  });

  it("rejects registration after the tournament has started (409)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    await Tournament.updateOne({ _id: t.id }, { status: "in_progress" });
    const res = await register(await signUp(), t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/started/i);
  });

  it("rejects registration after the date has passed (409)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    await Tournament.updateOne({ _id: t.id }, { date: "2020-01-01" });
    const res = await register(await signUp(), t.id);
    expect(res.status).toBe(409);
  });

  it("returns 404 for an unknown or malformed tournament id", async () => {
    const player = await signUp();
    expect((await register(player, "not-an-id")).status).toBe(404);
    expect((await register(player, "64b64b64b64b64b64b64b64b")).status).toBe(
      404,
    );
  });
});

describe("DELETE /api/tournaments/:id/registration", () => {
  it("drops a registered player", async () => {
    const organizer = await signUp("organizer");
    const player = await signUp();
    const t = await makeTournament(organizer);
    await register(player, t.id);

    const res = await drop(player, t.id);
    expect(res.status).toBe(200);
    expect(res.body.playerCount).toBe(0);
    expect(res.body.players).toEqual([]);
  });

  it("rejects dropping when not registered (409)", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer);
    const res = await drop(await signUp(), t.id);
    expect(res.status).toBe(409);
  });

  it("rejects dropping after the tournament has started (409)", async () => {
    const organizer = await signUp("organizer");
    const player = await signUp();
    const t = await makeTournament(organizer);
    await register(player, t.id);
    await Tournament.updateOne({ _id: t.id }, { status: "in_progress" });
    const res = await drop(player, t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/started/i);
  });

  it("rejects a drop if the tournament starts meanwhile (409)", async () => {
    const organizer = await signUp("organizer");
    const players = [await signUp(), await signUp()];
    const t = await makeTournament(organizer);
    for (const p of players) await register(p, t.id);

    // Starts the event after the service has checked that it is upcoming, right
    // before it saves, so the race happens on every run.
    const save = Tournament.updateOne.bind(Tournament);
    vi.spyOn(Tournament, "updateOne").mockImplementationOnce(
      async (...args) => {
        await request(app)
          .post(`/api/tournaments/${t.id}/start`)
          .set(auth(organizer))
          .expect(200);
        return save(...args);
      },
    );
    const res = await drop(players[0], t.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/started/i);

    // Everyone who is paired is still on the roster.
    const saved = await Tournament.findById(t.id);
    expect(saved.status).toBe("in_progress");
    expect(saved.players.map(String)).toEqual(players.map((p) => p.user.id));
  });

  it("frees the seat so someone else can register", async () => {
    const organizer = await signUp("organizer");
    const t = await makeTournament(organizer, { capacity: 2 });
    const a = await signUp();
    const b = await signUp();
    const c = await signUp();
    await register(a, t.id);
    await register(b, t.id);
    await drop(a, t.id);
    expect((await register(c, t.id)).status).toBe(201);
  });
});
