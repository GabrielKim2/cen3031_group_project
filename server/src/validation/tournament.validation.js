// Checks input to the /api/tournaments endpoints. Same pattern as
// auth.validation.js: returns { value, errors }, where `value` holds only the
// expected fields, cleaned up, and `errors` maps field names to messages.
// The create rules mirror validate() in client/src/pages/Organizer.tsx.
import {
  FORMATS,
  MAX_CAPACITY,
  MIN_CAPACITY,
  STATUSES,
} from "../models/Tournament.js";
import { isObjectId } from "../utils/objectId.js";

// "6:30 PM": what the form's displayTime() sends.
const TIME_PATTERN = /^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/;

const isString = (v) => typeof v === "string";

/** Today as "YYYY-MM-DD" in the server's time zone. */
export function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// True for a real calendar date in "YYYY-MM-DD" form. The round trip through
// Date catches impossible dates: "2026-02-30" comes back as "2026-03-02".
function isCalendarDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(s);
}

// Trims a text field. Records an error if it is missing or outside the limits.
// Returns the trimmed text (or undefined if it wasn't a string).
function text(input, name, errors, { min = 1, max, missing }) {
  const raw = input[name];
  if (!isString(raw) || !raw.trim()) {
    errors[name] = missing;
    return undefined;
  }
  const value = raw.trim();
  if (value.length < min) errors[name] = `Use at least ${min} characters.`;
  else if (value.length > max) errors[name] = `Use ${max} characters or fewer.`;
  return value;
}

export function validateCreateTournament(body) {
  const input = body ?? {};
  const errors = {};

  const name = text(input, "name", errors, {
    min: 3,
    max: 120,
    missing: "Enter an event name.",
  });

  const { format } = input;
  if (!FORMATS.includes(format)) {
    errors.format = `Choose ${FORMATS.join(", ")}.`;
  }

  // Must be a real number, not the string "32": the form converts it.
  const { capacity } = input;
  if (capacity === undefined || capacity === null || capacity === "") {
    errors.capacity = "Enter a player capacity.";
  } else if (
    !Number.isInteger(capacity) ||
    capacity < MIN_CAPACITY ||
    capacity > MAX_CAPACITY
  ) {
    errors.capacity = `Use a whole number from ${MIN_CAPACITY} to ${MAX_CAPACITY}.`;
  }

  const venue = text(input, "venue", errors, {
    max: 120,
    missing: "Enter a store or venue name.",
  });

  const { date } = input;
  if (!isString(date) || !date) {
    errors.date = "Choose a date.";
  } else if (!isCalendarDate(date)) {
    errors.date = "Use a date in YYYY-MM-DD form.";
  } else if (date < today()) {
    // Text comparison works because the format is fixed-width, biggest unit
    // first. Today itself is allowed: a store can post a same-day event.
    errors.date = "Choose a date in the future.";
  }

  const time = isString(input.time) ? input.time.trim() : "";
  if (!time) errors.time = "Choose a start time.";
  else if (!TIME_PATTERN.test(time)) errors.time = 'Use a time like "6:30 PM".';

  const fee = text(input, "fee", errors, {
    max: 20,
    missing: 'Enter an entry fee, or "Free".',
  });

  // Optional. Missing means empty.
  let description = "";
  if (input.description !== undefined && input.description !== null) {
    if (!isString(input.description)) {
      errors.description = "Enter the description as text.";
    } else {
      description = input.description.trim();
      if (description.length > 1000) {
        errors.description = "Use 1,000 characters or fewer.";
      }
    }
  }

  // Anything else the client sent (organizerId, status, playerCount, players)
  // is dropped here: the server decides those, not the client.
  return {
    value: { name, format, capacity, venue, date, time, fee, description },
    errors,
  };
}

// Checks the query string of GET /api/tournaments. Every filter is optional,
// and `value` gets a key only for a filter that was sent: { status: undefined }
// is not the same query as {}. The keys match the schema's field names, so the
// service can use `value` as the database filter. Unknown keys are ignored.
export function validateTournamentFilters(query) {
  const { format, status, organizer } = query;
  const value = {};
  const errors = {};

  // includes() compares with ===, so an array (a repeated key) never matches.
  if (format !== undefined) {
    if (FORMATS.includes(format)) value.format = format;
    else errors.format = `Choose ${FORMATS.join(", ")}.`;
  }

  if (status !== undefined) {
    if (STATUSES.includes(status)) value.status = status;
    else errors.status = `Choose ${STATUSES.join(", ")}.`;
  }

  if (organizer !== undefined) {
    if (isObjectId(organizer)) value.organizer = organizer;
    else errors.organizer = "Use an organizer's id.";
  }

  return { value, errors };
}

// Checks a reported MatchResult: the games each player won, and drawn games.
// Same rules as isValidResult() in client/src/api/mock.ts. The 3-game limit also
// rules out 2-2. Fewer games is fine: time can run out.
export function validateMatchResult(body) {
  const { wins1, wins2, draws } = body ?? {};
  const errors = {};

  const areCounts = [wins1, wins2, draws].every(
    (n) => Number.isInteger(n) && n >= 0,
  );
  const games = wins1 + wins2 + draws;
  if (!areCounts) {
    errors.result = "Send wins1, wins2, and draws as whole numbers.";
  } else if (wins1 > 2 || wins2 > 2 || games < 1 || games > 3) {
    errors.result = "Use at most 2 wins each, and 1 to 3 games in total.";
  }

  return { value: { wins1, wins2, draws }, errors };
}
