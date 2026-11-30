// Small helpers for showing rounds. Pairing and ranking happen on the server.
import type { Match, MatchResult, Round } from "../types";

/** "2–1", or "1–1–1" when games were drawn (wins, losses, draws). */
export function formatResult({ wins1, wins2, draws }: MatchResult) {
  return draws ? `${wins1}–${wins2}–${draws}` : `${wins1}–${wins2}`;
}

/** "Round 2 of 3", or "Round 2" when the server doesn't send the total. */
export function roundLabel({ number, totalRounds }: Round) {
  return totalRounds ? `Round ${number} of ${totalRounds}` : `Round ${number}`;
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

/** False when the server doesn't say how many rounds there are. */
export function isLastRound({ number, totalRounds }: Round) {
  return totalRounds !== undefined && number >= totalRounds;
}
