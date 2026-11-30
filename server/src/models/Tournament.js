import mongoose from "mongoose";

// The choices the API accepts. Exported so the validator uses the same lists.
export const FORMATS = ["Standard", "Modern", "Commander"];
export const STATUSES = ["upcoming", "in_progress", "completed"];
export const MIN_CAPACITY = 2;
export const MAX_CAPACITY = 256;

// Games won by each player in one match, plus drawn games. `_id: false` because
// a result is just a value inside its match; nothing refers to it by id.
const resultSchema = new mongoose.Schema(
  {
    wins1: { type: Number, required: true },
    wins2: { type: Number, required: true },
    draws: { type: Number, required: true },
  },
  { _id: false },
);

// One table in a round. Matches keep the _id Mongoose gives them: reporting a
// result (PBI-24) finds its match by that id.
const matchSchema = new mongoose.Schema({
  table: { type: Number, required: true },
  player1: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  // null means player 1 has a bye.
  player2: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  // null until the organizer reports it.
  result: { type: resultSchema, default: null },
});

const roundSchema = new mongoose.Schema(
  {
    number: { type: Number, required: true },
    matches: [matchSchema],
  },
  { _id: false },
);

const tournamentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    format: { type: String, enum: FORMATS, required: true },
    // A calendar date as "YYYY-MM-DD", stored as text on purpose. A JavaScript
    // Date is an exact instant, so "Dec 5" saved at midnight in Florida turns
    // into Dec 4 or Dec 6 in other time zones. A store's event is on one local
    // date, and text sorts correctly ("2026-12-05" < "2026-12-10").
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // Display time, e.g. "6:30 PM". Like the date, it is the store's local time.
    time: { type: String, required: true, trim: true },
    venue: { type: String, required: true, trim: true, maxlength: 120 },
    capacity: {
      type: Number,
      required: true,
      min: MIN_CAPACITY,
      max: MAX_CAPACITY,
      validate: Number.isInteger,
    },
    // Display fee, e.g. "$10" or "Free". Text, because stores write it freely.
    fee: { type: String, required: true, trim: true, maxlength: 20 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },

    // The organizer (TO) who owns this event. Only stores the user's id; `ref`
    // tells Mongoose which model .populate() should load it from.
    organizer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: { type: String, enum: STATUSES, default: "upcoming" },
    // Registered players, as user ids, in sign-up order. Registration
    // (PBI-15) adds to this list.
    players: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Empty until the organizer starts the event (PBI-18); the last one is the
    // current round. Embedded, because a round never exists without its event.
    rounds: [roundSchema],
  },
  { timestamps: true }, // adds createdAt and updatedAt
);

export const Tournament = mongoose.model("Tournament", tournamentSchema);

/**
 * The shape the API sends, from docs/api-contract.md. Written out field by
 * field so it is obvious what leaves the server, and so database names
 * (`_id`, `organizer`) never leak into responses.
 *
 * Pass { withPlayers: true } on the detail endpoint to include the roster.
 * That needs `players` populated with displayName first; list responses leave
 * the roster out to stay small.
 */
export function toTournamentJSON(t, { withPlayers = false } = {}) {
  const json = {
    id: t.id,
    name: t.name,
    format: t.format,
    date: t.date,
    time: t.time,
    venue: t.venue,
    capacity: t.capacity,
    playerCount: t.players.length,
    fee: t.fee,
    description: t.description,
    // `organizer` may be an id or a populated user; both give the id this way.
    organizerId: String(t.organizer._id ?? t.organizer),
    status: t.status,
  };
  if (withPlayers) json.players = t.players.map(toPlayerJSON);
  return json;
}

/** The public view of a user: no email, no role. */
export function toPlayerJSON(user) {
  return { id: user.id, displayName: user.displayName };
}

/** The contract's Round. Both players of each match must be populated. */
export function toRoundJSON(round, totalRounds) {
  return {
    number: round.number,
    totalRounds,
    matches: round.matches.map((m) => ({
      id: m.id,
      table: m.table,
      player1: toPlayerJSON(m.player1),
      player2: m.player2 && toPlayerJSON(m.player2),
      result: m.result && {
        wins1: m.result.wins1,
        wins2: m.result.wins2,
        draws: m.result.draws,
      },
    })),
  };
}
