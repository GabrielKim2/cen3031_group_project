# API contract (Sprint 1)

The endpoints the React client calls. The TypeScript shapes live in
`client/src/types.ts`; the client calls live in `client/src/api/index.ts`.
Backend and frontend changes to any endpoint should update this file, the
types, and the mock API (`client/src/api/mock.ts`) together.

All paths are under `/api`. Requests and responses are JSON. The backend
returns `id` (not Mongo's `_id`) and never returns password hashes.

## Authentication

Protected endpoints take `Authorization: Bearer <token>`. The token is the
JWT returned by register or login. It expires after `JWT_EXPIRES_IN` (1 day by
default). A protected endpoint returns `401` with `"Please log in first."` when
the header is missing, and `"Your session has expired. Please log in again."`
when the token is invalid, expired, or belongs to a deleted account. Either
way the client should drop the token and send the user to log in.

| Method | Path                    | Body            | Success                  |
| ------ | ----------------------- | --------------- | ------------------------ |
| POST   | `/users/register`       | `RegisterInput` | `201` `AuthResponse`     |
| POST   | `/auth/login`           | `LoginInput`    | `200` `AuthResponse`     |
| GET    | `/auth/me`              | (token)         | `200` `{ "user": User }` |
| GET    | `/users/me/tournaments` | (token)         | `200` `Tournament[]`     |

Registration uses `/users/register` to match Gabe's PBI-2 endpoint (SCRUM-5) and is implemented in `server/`, as is `/auth/me`. The login path is a proposal to confirm with the backend.

`/users/me/tournaments` returns the signed-in user's tournaments: the ones
they organize, plus the ones they're registered for. Sorted by date, soonest
first, without rosters. `401` without a token. Used by the profile page.
Implemented in `server/` (PBI-38), as is `GET /tournaments` (PBI-13).

Logout has no endpoint. Tokens are stateless JWTs, so the server keeps no
session to delete: the client logs out by discarding its token. A copied token
keeps working until it expires.

Login failures: a wrong email and a wrong password both return `401` with
`"Incorrect email or password."`, so the response never reveals which emails
have accounts. After 5 failed logins for the same email (and IP) within 15
minutes, `/auth/login` returns `429` with `"Too many login attempts. Try again
later."` and a `Retry-After` header giving the seconds until the user can try
again. Further attempts during that time get the same `429`, even with the
right password. A successful login resets the count. Accounts are never
permanently locked. The mock API locks for 60 seconds so the demo is quick.

`RegisterInput`: `displayName` (2–60 chars), `email` (stored lowercased),
`password` (8+ chars and at most 72 bytes, at least one letter and one number),
`role` (`"player"` or `"organizer"`; defaults to `"player"` if omitted).

`AuthResponse`: `{ "token": string, "user": User }`.

`User`: `id`, `displayName`, `email`, `role`, `createdAt` (ISO 8601).

## Tournaments

| Method | Path                                       | Body                            | Success                        |
| ------ | ------------------------------------------ | ------------------------------- | ------------------------------ |
| GET    | `/tournaments`                             | none                            | `200` `Tournament[]`           |
| GET    | `/tournaments/:id`                         | none                            | `200` `Tournament` + `players` |
| POST   | `/tournaments`                             | `CreateTournamentInput`         | `201` `Tournament`             |
| POST   | `/tournaments/:id/registration`            | (token)                         | `201` `Tournament` + `players` |
| DELETE | `/tournaments/:id/registration`            | (token)                         | `200` `Tournament` + `players` |
| POST   | `/tournaments/:id/start`                   | (organizer token)               | `200` `Tournament` + `players` |
| GET    | `/tournaments/:id/rounds/current`          | none                            | `200` `Round`                  |
| GET    | `/tournaments/:id/standings`               | none                            | `200` `Standing[]`             |
| POST   | `/tournaments/:id/matches/:matchId/result` | `MatchResult` (organizer token) | `200` `Round`                  |

`GET /tournaments` is public and returns every tournament, soonest date first,
without rosters. Optional query filters narrow it, and several filters must all
match: `format`, `status` (values as in `Tournament` below), and `organizer`
(an organizer's user id), e.g. `/tournaments?status=upcoming&format=Modern`. An
invalid or repeated filter returns `400` with a message in `fields`; unknown
parameters are ignored; no matches returns `[]`. With no `status`, completed
and past events are included.

Creating a tournament requires an organizer token (`401` without one, `403`
for a player). `organizerId` is set by the server from the token, not sent by
the client; `status` always starts `"upcoming"` and the roster starts empty.
The response is the new tournament with `players: []`. Implemented in
`server/` (PBI-10), as is `GET /tournaments/:id`, which returns `404` for an
unknown id.

`CreateTournamentInput`: `name` (3–120 chars), `format`, `capacity` (a whole
number from 2 to 256, sent as a number), `venue` (1–120 chars), `date`
(`YYYY-MM-DD`, today or later in the server's time zone), `time` (`"6:30 PM"`
form), `fee` (1–20 chars, e.g. `"$10"` or `"Free"`), `description` (optional,
up to 1,000 chars). Text is trimmed. Invalid fields return `400` with a
message for each one in `fields`.

Registering and dropping act on the signed-in user (from the token), so the
client sends no body. Both return the updated tournament with its roster, so
the page can redraw without a second request. Registration fails with `403` for
the tournament's own organizer and `409` when the player is already
registered, the tournament is full, or its date has passed. Dropping fails with
`409` if the player isn't registered. `playerCount` always equals the length of
`players`. Once a tournament has started, registering and dropping both fail
with `409` `"Registration is closed because the tournament has started."`

Starting a tournament moves its `status` from `"upcoming"` to `"in_progress"`
and closes registration. Only that tournament's organizer can start it (`403`
otherwise). It fails with `409` if it has already started, if fewer than 2
players (or more than `capacity`) are registered, or if someone registers or
drops at that same moment (trying again works). It sends no body and returns
the updated tournament. Starting also pairs round 1 (Swiss pairing, PBI-17),
which `/tournaments/:id/rounds/current` returns. Implemented in `server/`
(PBI-18).

`/tournaments/:id/rounds/current` returns the current round's pairings and
results. Anyone can read it. It fails with `409` before the tournament starts.
After the last round it keeps returning that round. Implemented in `server/`
(PBI-21).

`/tournaments/:id/standings` returns every player's record, best first. Anyone
can read it, and it fails with `409` before the tournament starts. It is
calculated from the results reported so far: 3 points for a match win, 1 for a
draw, then the Swiss tiebreakers (opponents' match-win %, game-win %,
opponents' game-win %). A bye counts as a win as soon as its round is paired.
Implemented in `server/` (PBI-21). The mock ranks by points only.

**Proposed, not in `server/` yet (PBI-28/29):**
`POST /tournaments/:id/rounds/next` (organizer token) returns `200` with
`Tournament` + `players`. It sends no body. If there are rounds left, it pairs
the next one, which `/tournaments/:id/rounds/current` then returns. After the
last round, it sets `status` to `"completed"` instead, and the standings become
final. It fails with `403` for anyone but that tournament's organizer, and
`409` before the tournament starts, after it is completed, or while any match
in the current round has no result. The frontend and mock already use it.

Reporting a result is organizer only (`403` for anyone but that tournament's
organizer) and returns the updated round. Reporting again replaces the result,
so organizers can correct mistakes. Only matches in the current round can be
reported. It fails with `404` for any other match, `409` for a bye (byes are
recorded as a 2–0 win automatically), before the tournament starts, after it is
completed, or if the round ends at that same moment, and `400` for a result
that isn't possible in a best-of-three: each player has at most 2 wins, not both
2, and 1 to 3 games in total. Implemented in `server/` (PBI-24/26/27).

`MatchResult`: `wins1`, `wins2`, `draws` (games won by player 1, by player 2,
and drawn games).

`Match`: `id`, `table` (1, 2, …), `player1` and `player2` (`{ id, displayName }`;
`player2` is `null` for a bye), `result` (`MatchResult`, or `null` until
reported).

`Round`: `number` (1, 2, …), `matches` (`Match[]`), and `totalRounds`
(proposed with `rounds/next`; optional until the server sends it). The mock
uses the base-2 logarithm of the player count, rounded up: 1 round for 2
players, 2 for 3–4, 3 for 5–8. With it, the page shows "Round 1 of 3" and
labels the last button "Finish tournament". Without it, the page shows
"Round 1" and "Next round".

`Standing`: `player` (`{ id, displayName }`), `points`, `wins`, `losses`,
`draws`.

`Tournament`: `id`, `name`, `format` (`"Standard"`, `"Modern"`,
`"Commander"`), `date` (`YYYY-MM-DD`), `time`, `venue`, `capacity`,
`playerCount`, `fee`, `description`, `organizerId`, `status` (`"upcoming"`,
`"in_progress"`, `"completed"`; new tournaments start as `"upcoming"`), and on
the detail endpoint `players` (`{ id, displayName }[]`).

## Errors

Any non-2xx response uses this body:

```json
{
  "error": {
    "message": "That email is already registered.",
    "fields": { "email": "That email is already registered." }
  }
}
```

`fields` is optional and maps input names to messages, so forms can show the
error next to the right input. Status codes: `400` invalid input, `401` not
logged in or wrong credentials, `403` wrong role, `404` not found, `409`
duplicate (e.g. email), `429` too many login attempts (with `Retry-After`).
