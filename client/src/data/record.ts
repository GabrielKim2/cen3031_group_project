// A player's overall match record, added up from each event's standings.
import type { Standing, Tournament } from "../types";

export type MatchRecord = Pick<Standing, "wins" | "losses" | "draws">;

/**
 * The events that count toward a player's record. Upcoming events have no
 * standings yet, and an organizer isn't a player in the events they host.
 */
export function eventsPlayed(tournaments: Tournament[], playerId: string) {
  return tournaments.filter(
    (t) => t.status !== "upcoming" && t.organizerId !== playerId,
  );
}

export function totalRecord(
  standings: Standing[][],
  playerId: string,
): MatchRecord {
  const total = { wins: 0, losses: 0, draws: 0 };
  for (const row of standings.flat()) {
    if (row.player.id !== playerId) continue;
    total.wins += row.wins;
    total.losses += row.losses;
    total.draws += row.draws;
  }
  return total;
}
