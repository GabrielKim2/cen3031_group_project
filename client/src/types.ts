// Shared data shapes for the frontend and the Express API.
// Keep in sync with docs/api-contract.md and the backend's Mongoose models.

export type UserRole = "player" | "organizer";

export type MagicFormat = "Standard" | "Modern" | "Commander";

export const formats: MagicFormat[] = ["Standard", "Modern", "Commander"];

/** The signed-in account. Never includes the password hash. */
export type User = {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
  createdAt: string;
};

/** Public view of a player, as shown on rosters and standings. */
export type Player = {
  id: string;
  displayName: string;
};

/** "upcoming" until the organizer starts it; "completed" after the last round. */
export type TournamentStatus = "upcoming" | "in_progress" | "completed";

export type Tournament = {
  id: string;
  name: string;
  format: MagicFormat;
  /** Calendar date, YYYY-MM-DD. */
  date: string;
  /** Display time, e.g. "6:30 PM". */
  time: string;
  venue: string;
  capacity: number;
  playerCount: number;
  /** Display fee, e.g. "$10" or "Free". */
  fee: string;
  description: string;
  organizerId: string;
  status: TournamentStatus;
  /** Present on GET /tournaments/:id, omitted from list responses. */
  players?: Player[];
};

/** Games won in a best-of-three: player 1, player 2, and drawn games. */
export type MatchResult = {
  wins1: number;
  wins2: number;
  draws: number;
};

/** One table in a round. A bye has no player 2 and counts as a 2–0 win. */
export type Match = {
  id: string;
  table: number;
  player1: Player;
  player2: Player | null;
  /** Null until the organizer reports it. */
  result: MatchResult | null;
};

export type Round = {
  number: number;
  /** How many rounds the event has. Missing until the backend sends it. */
  totalRounds?: number;
  matches: Match[];
};

/** One player's record so far. Lists of these are sorted best first. */
export type Standing = {
  player: Player;
  /** Match points: 3 per win, 1 per draw. */
  points: number;
  wins: number;
  losses: number;
  draws: number;
};

export type CreateTournamentInput = Pick<
  Tournament,
  | "name"
  | "format"
  | "date"
  | "time"
  | "venue"
  | "capacity"
  | "fee"
  | "description"
>;

/** Optional filters for GET /tournaments. Several filters must all match. */
export type TournamentFilters = {
  format?: MagicFormat;
  status?: TournamentStatus;
  /** An organizer's user id. */
  organizer?: string;
};

export type RegisterInput = {
  displayName: string;
  email: string;
  password: string;
  role: UserRole;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type AuthResponse = {
  token: string;
  user: User;
};

/** Error body returned by the API for any non-2xx response. */
export type ApiErrorBody = {
  error: {
    message: string;
    /** Per-field validation messages, keyed by input name. */
    fields?: Record<string, string>;
  };
};
