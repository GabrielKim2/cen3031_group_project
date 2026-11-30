// Small helpers for showing rounds. Pairing and ranking happen on the server.
import type { Match, MatchResult, Round } from "../types";

/** "2–1", or "1–1–1" when games were drawn (wins, losses, draws). */
export function formatResult({ wins1, wins2, draws }: MatchResult) {
  return draws ? `${wins1}–${wins2}–${draws}` : `${wins1}–${wins2}`;
}

/** "Round 2 of 3" */
export function roundLabel({ number, totalRounds }: Round) {
  return `Round ${number} of ${totalRounds}`;
}

export function findPlayerMatch(round: Round, playerId?: string) {
  if (!playerId) return undefined;
  return round.matches.find(
    (m) => m.player1.id === playerId || m.player2?.id === playerId,
  );
}

/** The other player at the table, or null for a bye. */
export function opponentOf(match: Match, playerId: string) {
  return match.player1.id === playerId ? match.player2 : match.player1;
}

/** Byes always have a result, so this only waits on matches that are played. */
export function allReported(round: Round) {
  return round.matches.every((m) => m.result !== null);
}

export function isLastRound({ number, totalRounds }: Round) {
  return number >= totalRounds;
}
