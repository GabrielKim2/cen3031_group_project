// PBI-13 and PBI-38: GET /api/tournaments with filters, and
// GET /api/users/me/tournaments for the profile page.
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { Tournament } from "../src/models/Tournament.js";
import { User } from "../src/models/User.js";
import { signToken } from "../src/services/auth.service.js";

// These tests never log in with a password, so they skip bcrypt (slow on
// purpose) and create users directly.
const addUser = (name, role) =>
  User.create({
    displayName: name,
    email: `${name.toLowerCase()}@example.com`,
    passwordHash: "not-used",
    role,
  });

const addTournament = (organizer, fields) =>
  Tournament.create({
    name: "Friday Night Magic",
    format: "Modern",
    date: "2099-12-05",
    time: "6:30 PM",
    venue: "Dragon's Lair Games",
    capacity: 16,
    fee: "$10",
    organizer: organizer.id,
    ...fields,
  });

const list = (query = {}) => request(app).get("/api/tournaments").query(query);
const mine = (user) => {
  const req = request(app).get("/api/users/me/tournaments");
  return user ? req.set("Authorization", `Bearer ${signToken(user)}`) : req;
};
const names = (res) => res.body.map((t) => t.name);

let ajani;
let bolas;
let nissa;

beforeEach(async () => {
  ajani = await addUser("Ajani", "organizer");
  bolas = await addUser("Bolas", "organizer");
  nissa = await addUser("Nissa", "player");
});

describe("GET /api/tournaments", () => {
  it("returns an empty list when there are none", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns the contract's fields without the roster, to anyone", async () => {
    const t = await addTournament(ajani, { players: [nissa.id] });
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: t.id,
        name: "Friday Night Magic",
        format: "Modern",
        date: "2099-12-05",
        time: "6:30 PM",
        venue: "Dragon's Lair Games",
        capacity: 16,
        playerCount: 1,
        fee: "$10",
        description: "",
        organizerId: ajani.id,
        status: "upcoming",
      },
    ]);
  });

  it("sorts by date, then by creation order on the same day", async () => {
    await addTournament(ajani, { name: "Late", date: "2099-12-10" });
    await addTournament(ajani, { name: "First", date: "2099-12-05" });
    await addTournament(ajani, { name: "Second", date: "2099-12-05" });
    expect(names(await list())).toEqual(["First", "Second", "Late"]);
  });

  describe("filters", () => {
    beforeEach(async () => {
      await addTournament(ajani, { name: "Alpha", date: "2099-01-01" });
      await addTournament(ajani, {
        name: "Beta",
        date: "2099-01-02",
        format: "Standard",
        status: "completed",
      });
      await addTournament(bolas, { name: "Gamma", date: "2099-01-03" });
      await addTournament(bolas, {
        name: "Delta",
        date: "2099-01-04",
        status: "in_progress",
      });
    });

    it("returns every status when there is no filter", async () => {
      expect(names(await list())).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
    });

    it("filters by format", async () => {
      expect(names(await list({ format: "Standard" }))).toEqual(["Beta"]);
    });

    it.each([
      ["upcoming", ["Alpha", "Gamma"]],
      ["in_progress", ["Delta"]],
      ["completed", ["Beta"]],
    ])("filters by status %s", async (status, expected) => {
      expect(names(await list({ status }))).toEqual(expected);
    });

    it("filters by organizer, including past events", async () => {
      expect(names(await list({ organizer: ajani.id }))).toEqual([
        "Alpha",
        "Beta",
      ]);
    });

    it("requires every filter to match", async () => {
      const res = await list({
        format: "Modern",
        status: "upcoming",
        organizer: bolas.id,
      });
      expect(names(res)).toEqual(["Gamma"]);
    });

    it("returns an empty list when nothing matches", async () => {
      const res = await list({ organizer: nissa.id });
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("ignores parameters that aren't filters", async () => {
      const res = await list({ venue: "x", "players[$ne]": "x" });
      expect(names(res)).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
    });
  });

  describe("invalid filters (400)", () => {
    it.each([
      ["an unknown format", "format=Pauper", ["format"]],
      ["a format in the wrong case", "format=modern", ["format"]],
      ["an empty format", "format=", ["format"]],
      ["a repeated format", "format=Modern&format=Standard", ["format"]],
      ["an unknown status", "status=open", ["status"]],
      ["an organizer that isn't an id", "organizer=ajani", ["organizer"]],
      [
        "a repeated organizer",
        "organizer=000000000000000000000001&organizer=000000000000000000000002",
        ["organizer"],
      ],
      ["several at once", "format=x&status=y", ["format", "status"]],
    ])("rejects %s", async (_label, query, fields) => {
      const res = await request(app).get(`/api/tournaments?${query}`);
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.error.fields)).toEqual(fields);
    });
  });
});

describe("GET /api/users/me/tournaments", () => {
  it("requires a signed-in user (401)", async () => {
    const res = await mine(null);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("Please log in first.");
  });

  it("returns an empty list for a user with no tournaments", async () => {
    await addTournament(ajani);
    const res = await mine(nissa);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns only events the player is registered for", async () => {
    await addTournament(ajani, { name: "Not mine" });
    await addTournament(ajani, {
      name: "Mine",
      players: [bolas.id, nissa.id],
    });
    const res = await mine(nissa);
    expect(names(res)).toEqual(["Mine"]);
    expect(res.body[0].playerCount).toBe(2);
    expect(res.body[0]).not.toHaveProperty("players");
  });

  it("combines hosted and joined events of every status, soonest first", async () => {
    await addTournament(ajani, { name: "Hosting", date: "2099-03-01" });
    await addTournament(bolas, {
      name: "Playing",
      date: "2099-02-01",
      players: [ajani.id],
    });
    await addTournament(ajani, {
      name: "Hosted",
      date: "2020-01-01",
      status: "completed",
    });
    await addTournament(bolas, { name: "Someone else's" });
    expect(names(await mine(ajani))).toEqual(["Hosted", "Playing", "Hosting"]);
  });
});
