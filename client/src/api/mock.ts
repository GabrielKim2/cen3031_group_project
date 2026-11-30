// In-browser stand-in for the Express API. Mirrors the endpoints in
// docs/api-contract.md, including error shapes, so pages behave the same in
// mock and live mode. Accounts are saved in this browser's localStorage so a
// demo session survives a reload; tournaments reset. Nothing here is secure.
import { sampleTournaments, today } from "../data/events";
import { allReported, isLastRound } from "../data/rounds";
import type {
  AuthResponse,
  CreateTournamentInput,
  LoginInput,
  Match,
  MatchResult,
  Player,
  RegisterInput,
  Round,
  Standing,
  Tournament,
  TournamentFilters,
  User,
} from "../types";
import { ApiError, getAuthToken } from "./client";

type MockAccount = { user: User; password: string };

const ACCOUNTS_KEY = "cc.mockAccounts";

function loadAccounts(): MockAccount[] {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function saveAccounts() {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Storage blocked; accounts last until reload.
  }
}

const accounts: MockAccount[] = loadAccounts();

// Failed logins per email, so the demo shows the lockout the backend enforces
// (docs/api-contract.md). Kept in memory, so a reload clears it.
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 60_000;
const failedLogins = new Map<string, { count: number; lockedUntil: number }>();

function tooManyAttempts(lockedUntil: number) {
  const seconds = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
  return new ApiError(
    "Too many login attempts. Try again later.",
    429,
    {},
    seconds,
  );
}
const tournaments: Tournament[] = sampleTournaments.map((t) => ({
  ...t,
  players: (t.players ?? []).map((p) => ({ ...p })),
}));

const delay = () => new Promise((resolve) => setTimeout(resolve, 250));
const newId = () => crypto.randomUUID();

function session(user: User): AuthResponse {
  return { token: `mock-token-${user.id}`, user };
}

// A tournament needs an opponent for everyone in round 1.
export const MIN_PLAYERS_TO_START = 2;

const registrationClosed = () =>
  new ApiError(
    "Registration is closed because the tournament has started.",
    409,
  );

// Every round so far per tournament id; the last one is the current round.
const rounds = new Map<string, Round[]>();
const BYE_RESULT: MatchResult = { wins1: 2, wins2: 0, draws: 0 };

/**
 * Pairs `players` (best first) for the next round. A simple stand-in for the
 * server's Swiss pairing: each player meets the closest-ranked player they
 * haven't played, and the lowest-ranked player without a bye gets the bye.
 * If only rematches are left, it allows one.
 */
function pairNextRound(players: Player[], previous: Round[]): Round {
  const played = previous.flatMap((r) => r.matches);
  const hadBye = (p: Player) =>
    played.some((m) => !m.player2 && m.player1.id === p.id);
  const havePlayed = (a: Player, b: Player) =>
    played.some(
      (m) =>
        (m.player1.id === a.id && m.player2?.id === b.id) ||
        (m.player1.id === b.id && m.player2?.id === a.id),
    );

  const waiting = [...players];
  let bye: Player | undefined;
  if (waiting.length % 2) {
    const lowestFirst = [...waiting].reverse();
    bye = lowestFirst.find((p) => !hadBye(p)) ?? lowestFirst[0];
    waiting.splice(waiting.indexOf(bye), 1);
  }

  const pairs: [Player, Player | null][] = [];
  while (waiting.length) {
    const player = waiting.shift()!;
    const fresh = waiting.findIndex((p) => !havePlayed(player, p));
    pairs.push([player, waiting.splice(Math.max(fresh, 0), 1)[0]]);
  }
  if (bye) pairs.push([bye, null]);

  return {
    number: previous.length + 1,
    // Enough rounds to leave at most one undefeated player.
    totalRounds: Math.ceil(Math.log2(players.length)),
    matches: pairs.map(([player1, player2], i): Match => ({
      id: newId(),
      table: i + 1,
      player1,
      player2,
      // An odd player out gets a bye, which counts as a 2–0 win.
      result: player2 ? null : { ...BYE_RESULT },
    })),
  };
}

// Match points only; the server also applies the Swiss tiebreakers.
function rankPlayers(players: Player[], played: Round[]): Standing[] {
  const matches = played.flatMap((r) => r.matches);
  const standings = players.map((player) => {
    const row = { player: { ...player }, wins: 0, losses: 0, draws: 0 };
    for (const { player1, player2, result } of matches) {
      if (!result) continue;
      const diff = result.wins1 - result.wins2;
      const mine =
        player.id === player1.id
          ? diff
          : player.id === player2?.id
            ? -diff
            : null;
      if (mine === null) continue;
      if (mine > 0) row.wins += 1;
      else if (mine < 0) row.losses += 1;
      else row.draws += 1;
    }
    return { ...row, points: row.wins * 3 + row.draws };
  });
  return standings.sort((a, b) => b.points - a.points);
}

function copyRound(round: Round): Round {
  return {
    ...round,
    matches: round.matches.map((m) => ({
      ...m,
      result: m.result && { ...m.result },
    })),
  };
}

function roundsSoFar(tournamentId: string): Round[] {
  const played = rounds.get(tournamentId);
  if (!played) throw new ApiError("The tournament hasn't started yet.", 409);
  return played;
}

function currentRound(tournamentId: string): Round {
  const played = roundsSoFar(tournamentId);
  return played[played.length - 1];
}

// A possible best-of-three result: whole numbers, at most 2 wins each, not
// both 2, and between 1 and 3 games in total.
function isValidResult(r: MatchResult) {
  const counts = [r.wins1, r.wins2, r.draws];
  if (!counts.every((n) => Number.isInteger(n) && n >= 0)) return false;
  const games = r.wins1 + r.wins2 + r.draws;
  return (
    r.wins1 <= 2 &&
    r.wins2 <= 2 &&
    !(r.wins1 === 2 && r.wins2 === 2) &&
    games >= 1 &&
    games <= 3
  );
}

function findTournament(id: string): Tournament {
  const tournament = tournaments.find((t) => t.id === id);
  if (!tournament) throw new ApiError("Tournament not found.", 404);
  return tournament;
}

/** The detail-endpoint view: a copy that includes the roster. */
function detail(tournament: Tournament): Tournament {
  return { ...tournament, players: [...(tournament.players ?? [])] };
}

function currentUser(): User {
  const token = getAuthToken();
  // Demo-only fake tokens; the real server verifies signed JWTs.
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack
  const account = accounts.find((a) => `mock-token-${a.user.id}` === token);
  if (!account) throw new ApiError("Please log in first.", 401);
  return account.user;
}

export const mockApi = {
  async register(input: RegisterInput): Promise<AuthResponse> {
    await delay();
    const email = input.email.trim().toLowerCase();
    if (accounts.some((a) => a.user.email === email)) {
      throw new ApiError("That email is already registered.", 409, {
        email: "That email is already registered.",
      });
    }
    const user: User = {
      id: newId(),
      displayName: input.displayName.trim(),
      email,
      role: input.role,
      createdAt: new Date().toISOString(),
    };
    accounts.push({ user, password: input.password });
    saveAccounts();
    return session(user);
  },

  async login(input: LoginInput): Promise<AuthResponse> {
    await delay();
    const email = input.email.trim().toLowerCase();
    const record = failedLogins.get(email);
    // While locked out, even the right password is refused.
    if (record && record.lockedUntil > Date.now()) {
      throw tooManyAttempts(record.lockedUntil);
    }
    const account = accounts.find((a) => a.user.email === email);
    if (!account || account.password !== input.password) {
      // A lockout that has ended starts the count over.
      const count = (record && !record.lockedUntil ? record.count : 0) + 1;
      failedLogins.set(email, {
        count,
        lockedUntil: count >= MAX_FAILED_LOGINS ? Date.now() + LOCKOUT_MS : 0,
      });
      // Same message for an unknown email and a wrong password, so the
      // response doesn't reveal which emails have accounts.
      throw new ApiError("Incorrect email or password.", 401);
    }
    failedLogins.delete(email);
    return session(account.user);
  },

  async me(): Promise<{ user: User }> {
    await delay();
    return { user: currentUser() };
  },

  async listMyTournaments(): Promise<Tournament[]> {
    await delay();
    const user = currentUser();
    return tournaments
      .filter(
        (t) =>
          t.organizerId === user.id ||
          (t.players ?? []).some((p) => p.id === user.id),
      )
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(({ players: _players, ...summary }) => summary);
  },

  async listTournaments(
    filters: TournamentFilters = {},
  ): Promise<Tournament[]> {
    await delay();
    const { format, status, organizer } = filters;
    return tournaments
      .filter(
        (t) =>
          (!format || t.format === format) &&
          (!status || t.status === status) &&
          (!organizer || t.organizerId === organizer),
      )
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(({ players: _players, ...summary }) => summary);
  },

  async getTournament(id: string): Promise<Tournament> {
    await delay();
    return detail(findTournament(id));
  },

  async createTournament(input: CreateTournamentInput): Promise<Tournament> {
    await delay();
    const user = currentUser();
    if (user.role !== "organizer") {
      throw new ApiError("Only organizers can create tournaments.", 403);
    }
    const tournament: Tournament = {
      ...input,
      id: newId(),
      playerCount: 0,
      organizerId: user.id,
      status: "upcoming",
      players: [],
    };
    tournaments.push(tournament);
    return detail(tournament);
  },

  async registerForTournament(id: string): Promise<Tournament> {
    await delay();
    const user = currentUser();
    const tournament = findTournament(id);
    const players = (tournament.players ??= []);
    if (tournament.status !== "upcoming") throw registrationClosed();
    if (tournament.organizerId === user.id) {
      throw new ApiError("You can't register for your own tournament.", 403);
    }
    if (tournament.date < today()) {
      throw new ApiError("Registration for this tournament has closed.", 409);
    }
    if (players.some((p) => p.id === user.id)) {
      throw new ApiError("You're already registered for this tournament.", 409);
    }
    if (players.length >= tournament.capacity) {
      throw new ApiError("This tournament is full.", 409);
    }
    players.push({ id: user.id, displayName: user.displayName });
    tournament.playerCount = players.length;
    return detail(tournament);
  },

  async dropFromTournament(id: string): Promise<Tournament> {
    await delay();
    const user = currentUser();
    const tournament = findTournament(id);
    if (tournament.status !== "upcoming") throw registrationClosed();
    const players = tournament.players ?? [];
    const index = players.findIndex((p) => p.id === user.id);
    if (index === -1) {
      throw new ApiError("You aren't registered for this tournament.", 409);
    }
    players.splice(index, 1);
    tournament.playerCount = players.length;
    return detail(tournament);
  },

  async startTournament(id: string): Promise<Tournament> {
    await delay();
    const user = currentUser();
    const tournament = findTournament(id);
    if (tournament.organizerId !== user.id) {
      throw new ApiError("Only this tournament's organizer can start it.", 403);
    }
    if (tournament.status !== "upcoming") {
      throw new ApiError("This tournament has already started.", 409);
    }
    if (tournament.playerCount < MIN_PLAYERS_TO_START) {
      throw new ApiError(
        `At least ${MIN_PLAYERS_TO_START} players need to register before the tournament can start.`,
        409,
      );
    }
    tournament.status = "in_progress";
    rounds.set(id, [pairNextRound(tournament.players ?? [], [])]);
    return detail(tournament);
  },

  async advanceRound(id: string): Promise<Tournament> {
    await delay();
    const user = currentUser();
    const tournament = findTournament(id);
    if (tournament.organizerId !== user.id) {
      throw new ApiError(
        "Only this tournament's organizer can advance the round.",
        403,
      );
    }
    const played = roundsSoFar(id);
    if (tournament.status === "completed") {
      throw new ApiError("This tournament is over.", 409);
    }
    const round = currentRound(id);
    if (!allReported(round)) {
      throw new ApiError(
        "Every match needs a result before the round can end.",
        409,
      );
    }
    if (isLastRound(round)) {
      tournament.status = "completed";
    } else {
      const ranked = rankPlayers(tournament.players ?? [], played);
      const players = ranked.map((s) => s.player);
      played.push(pairNextRound(players, played));
    }
    return detail(tournament);
  },

  async getCurrentRound(id: string): Promise<Round> {
    await delay();
    findTournament(id);
    return copyRound(currentRound(id));
  },

  async getStandings(id: string): Promise<Standing[]> {
    await delay();
    const players = findTournament(id).players ?? [];
    return rankPlayers(players, roundsSoFar(id));
  },

  async reportResult(
    id: string,
    matchId: string,
    result: MatchResult,
  ): Promise<Round> {
    await delay();
    const user = currentUser();
    const tournament = findTournament(id);
    if (tournament.organizerId !== user.id) {
      throw new ApiError(
        "Only this tournament's organizer can report results.",
        403,
      );
    }
    const round = currentRound(id);
    if (tournament.status === "completed") {
      throw new ApiError("This tournament is over.", 409);
    }
    const match = round.matches.find((m) => m.id === matchId);
    if (!match) throw new ApiError("Match not found.", 404);
    if (!match.player2) {
      throw new ApiError("A bye doesn't need a result.", 409);
    }
    if (!isValidResult(result)) {
      throw new ApiError("That isn't a possible best-of-three result.", 400);
    }
    // Reporting again replaces the result, so organizers can fix mistakes.
    match.result = {
      wins1: result.wins1,
      wins2: result.wins2,
      draws: result.draws,
    };
    return copyRound(round);
  },
};
