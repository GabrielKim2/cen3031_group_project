// PBI-10: POST /api/tournaments (organizers only), plus GET /api/tournaments/:id
// so the create form can open the new event's page.
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";
import { registerUser } from "../src/services/auth.service.js";
import { today } from "../src/validation/tournament.validation.js";

// What the create form sends (see client/src/pages/Organizer.tsx).
const input = () => ({
  name: "Friday Night Magic",
  format: "Modern",
  capacity: 16,
  venue: "Dragon's Lair Games",
  date: "2099-12-05",
  time: "6:30 PM",
  fee: "$10",
  description: "Bring a 60-card deck.",
});

let organizerToken;
let organizer;
let playerToken;

beforeEach(async () => {
  ({ token: organizerToken, user: organizer } = await registerUser({
    displayName: "Store Owner",
    email: "owner@example.com",
    password: "password1",
    role: "organizer",
  }));
  ({ token: playerToken } = await registerUser({
    displayName: "Nissa",
    email: "nissa@example.com",
    password: "password1",
    role: "player",
  }));
});

const create = (body, token = organizerToken) => {
  const req = request(app).post("/api/tournaments");
  return (token ? req.set("Authorization", `Bearer ${token}`) : req).send(body);
};

describe("POST /api/tournaments", () => {
  it("creates the tournament for the signed-in organizer (201)", async () => {
    const res = await create(input());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      ...input(),
      id: expect.any(String),
      organizerId: organizer.id,
      status: "upcoming",
      playerCount: 0,
      players: [],
    });
    // And it really was saved.
    const saved = await Tournament.findById(res.body.id);
    expect(saved.organizer.toString()).toBe(organizer.id);
  });

  it("trims text and treats a missing description as empty", async () => {
    const { description: _omit, ...rest } = input();
    const res = await create({
      ...rest,
      name: "  Friday Night Magic  ",
      venue: " Dragon's Lair Games ",
    });
    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Friday Night Magic");
    expect(res.body.venue).toBe("Dragon's Lair Games");
    expect(res.body.description).toBe("");
  });

  it("ignores fields only the server may set", async () => {
    const res = await create({
      ...input(),
      organizerId: "000000000000000000000001",
      organizer: "000000000000000000000001",
      status: "completed",
      playerCount: 99,
      players: ["000000000000000000000001"],
    });
    expect(res.status).toBe(201);
    expect(res.body.organizerId).toBe(organizer.id);
    expect(res.body.status).toBe("upcoming");
    expect(res.body.playerCount).toBe(0);
  });

  describe("permissions", () => {
    it("requires a signed-in user (401)", async () => {
      const res = await create(input(), null);
      expect(res.status).toBe(401);
      expect(await Tournament.countDocuments()).toBe(0);
    });

    it("refuses players (403)", async () => {
      const res = await create(input(), playerToken);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toBe("Only organizers can do this.");
      expect(await Tournament.countDocuments()).toBe(0);
    });
  });

  describe("validation (400)", () => {
    it("reports every missing field at once", async () => {
      const res = await create({});
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.error.fields).sort()).toEqual(
        ["capacity", "date", "fee", "format", "name", "time", "venue"].sort(),
      );
      expect(await Tournament.countDocuments()).toBe(0);
    });

    it.each([
      ["a 2-character name", { name: "FN" }, "name"],
      ["a 121-character name", { name: "x".repeat(121) }, "name"],
      ["an unknown format", { format: "Pauper" }, "format"],
      ["capacity 1", { capacity: 1 }, "capacity"],
      ["capacity 257", { capacity: 257 }, "capacity"],
      ["a fractional capacity", { capacity: 2.5 }, "capacity"],
      ["capacity sent as text", { capacity: "16" }, "capacity"],
      ["a blank venue", { venue: "   " }, "venue"],
      ["a past date", { date: "2000-01-01" }, "date"],
      ["an impossible date", { date: "2099-02-30" }, "date"],
      ["a date in another format", { date: "12/05/2099" }, "date"],
      ["a 24-hour time", { time: "18:30" }, "time"],
      ["a 21-character fee", { fee: "x".repeat(21) }, "fee"],
      [
        "a 1,001-character description",
        { description: "x".repeat(1001) },
        "description",
      ],
      ["a non-text description", { description: 5 }, "description"],
      ["an operator object as the name", { name: { $ne: null } }, "name"],
    ])("rejects %s", async (_label, overrides, field) => {
      const res = await create({ ...input(), ...overrides });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.error.fields)).toEqual([field]);
    });

    it("accepts the edges: capacity 2 and 256, and today's date", async () => {
      expect((await create({ ...input(), capacity: 2 })).status).toBe(201);
      expect((await create({ ...input(), capacity: 256 })).status).toBe(201);
      expect((await create({ ...input(), date: today() })).status).toBe(201);
    });
  });
});

describe("GET /api/tournaments/:id", () => {
  it("returns the tournament with its roster, to anyone", async () => {
    const created = (await create(input())).body;
    const res = await request(app).get(`/api/tournaments/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
  });

  it("shows players' display names but not their emails", async () => {
    const { id } = (await create(input())).body;
    const { user: gideon } = await registerUser({
      displayName: "Gideon",
      email: "gideon@example.com",
      password: "password1",
      role: "player",
    });
    // Registration is PBI-15, so add the player directly for now.
    await Tournament.findByIdAndUpdate(id, { players: [gideon.id] });

    const res = await request(app).get(`/api/tournaments/${id}`);
    expect(res.body.playerCount).toBe(1);
    expect(res.body.players).toEqual([
      { id: gideon.id, displayName: "Gideon" },
    ]);
    expect(JSON.stringify(res.body)).not.toContain("gideon@example.com");
  });

  it.each([
    ["an id that doesn't exist", "000000000000000000000001"],
    ["something that isn't an id", "not-an-id"],
  ])("returns 404 for %s", async (_label, id) => {
    const res = await request(app).get(`/api/tournaments/${id}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Tournament not found.");
  });
});
