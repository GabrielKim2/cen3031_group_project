// PBI-9: the Tournament schema on its own, without HTTP. These rules are the
// last line of defense if a future endpoint forgets to validate its input.
import { beforeEach, describe, expect, it } from "vitest";
import { Tournament, toTournamentJSON } from "../src/models/Tournament.js";
import { registerUser } from "../src/services/auth.service.js";

let organizer;
let player;

beforeEach(async () => {
  ({ user: organizer } = await registerUser({
    displayName: "Store Owner",
    email: "owner@example.com",
    password: "password1",
    role: "organizer",
  }));
  ({ user: player } = await registerUser({
    displayName: "Nissa",
    email: "nissa@example.com",
    password: "password1",
    role: "player",
  }));
});

const valid = () => ({
  name: "Friday Night Magic",
  format: "Modern",
  date: "2099-12-05",
  time: "6:30 PM",
  venue: "Dragon's Lair Games",
  capacity: 16,
  fee: "$10",
  organizer: organizer.id,
});

// Runs the schema validators without saving; returns the failing field names.
async function invalidFields(overrides) {
  const error = await new Tournament({ ...valid(), ...overrides })
    .validate()
    .catch((e) => e);
  return error ? Object.keys(error.errors) : [];
}

describe("Tournament schema", () => {
  it("accepts a valid tournament and fills in the defaults", async () => {
    const t = await Tournament.create(valid());
    expect(t.status).toBe("upcoming");
    expect(t.players).toEqual([]);
    expect(t.description).toBe("");
    expect(t.createdAt).toBeInstanceOf(Date);
  });

  it("requires every core field", async () => {
    const t = new Tournament({});
    const error = await t.validate().catch((e) => e);
    expect(Object.keys(error.errors).sort()).toEqual(
      [
        "capacity",
        "date",
        "fee",
        "format",
        "name",
        "organizer",
        "time",
        "venue",
      ].sort(),
    );
  });

  it.each([
    ["an unknown format", { format: "Pauper" }, "format"],
    ["an unknown status", { status: "cancelled" }, "status"],
    ["capacity below 2", { capacity: 1 }, "capacity"],
    ["capacity above 256", { capacity: 257 }, "capacity"],
    ["a fractional capacity", { capacity: 2.5 }, "capacity"],
    ["a date that isn't YYYY-MM-DD", { date: "12/05/2099" }, "date"],
    ["a 2-character name", { name: "FN" }, "name"],
  ])("rejects %s", async (_label, overrides, field) => {
    expect(await invalidFields(overrides)).toEqual([field]);
  });

  it("accepts the capacity limits themselves", async () => {
    expect(await invalidFields({ capacity: 2 })).toEqual([]);
    expect(await invalidFields({ capacity: 256 })).toEqual([]);
  });
});

describe("toTournamentJSON", () => {
  it("sends the contract's fields and no database names", async () => {
    const t = await Tournament.create(valid());
    const json = toTournamentJSON(t);
    expect(json).toEqual({
      id: t.id,
      name: "Friday Night Magic",
      format: "Modern",
      date: "2099-12-05",
      time: "6:30 PM",
      venue: "Dragon's Lair Games",
      capacity: 16,
      playerCount: 0,
      fee: "$10",
      description: "",
      organizerId: organizer.id,
      status: "upcoming",
    });
    // List responses leave out the roster.
    expect(json).not.toHaveProperty("players");
  });

  it("includes a populated roster with only public fields", async () => {
    const created = await Tournament.create({
      ...valid(),
      players: [player.id],
    });
    const t = await Tournament.findById(created.id).populate(
      "players",
      "displayName",
    );
    const json = toTournamentJSON(t, { withPlayers: true });
    expect(json.playerCount).toBe(1);
    expect(json.players).toEqual([{ id: player.id, displayName: "Nissa" }]);
  });
});
