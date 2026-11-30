import request from "supertest";
import { describe, expect, it } from "vitest";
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
