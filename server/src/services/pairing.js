// Swiss pairing. Plain functions on plain ids: no database and no Express.
//
// players: ["id1", "id2", ...]
// previousRounds: the Round shape from docs/api-contract.md, with player ids as strings
// returns: [{ player1: "id", player2: "id" | null }, ...]   (null = bye)
import { computeStandings } from "./standings.js";

/** How many rounds an event runs: each one about halves the undefeated players. */
export function totalRounds(playerCount) {
  return Math.ceil(Math.log2(playerCount));
}

function shuffle(items, rng) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Who has played whom, as a Map from each player to a Set of opponents. A bye
// puts null in the Set, so met.get(id).has(null) means "already had a bye".
function opponentsMet(players, rounds) {
  const met = new Map(players.map((id) => [id, new Set()]));
  for (const { matches } of rounds) {
    for (const { player1, player2 } of matches) {
      met.get(player1)?.add(player2);
      met.get(player2)?.add(player1);
    }
  }
  return met;
}

// Pairs the first player with the nearest one they haven't met, then pairs
// everyone left the same way. If that leaves someone with no new opponent, it
// comes back and tries the next one. Returns null if nothing works.
function pairWithoutRematches(order, met) {
  if (order.length === 0) return [];
  const [player1, ...rest] = order;
  for (const player2 of rest) {
    if (met.get(player1).has(player2)) continue;
    const others = pairWithoutRematches(
      rest.filter((id) => id !== player2),
      met,
    );
    if (others) return [{ player1, player2 }, ...others];
  }
  return null;
}

function pairInOrder(order) {
  const pairs = [];
  for (let i = 0; i < order.length; i += 2) {
    pairs.push({ player1: order[i], player2: order[i + 1] ?? null });
  }
  return pairs;
}

/**
 * Pairs one round. Players with the same points are in random order, and meet
 * each other first. Nobody meets the same opponent twice, and nobody gets a
 * second bye. In round 1 everyone has 0 points, so the order is fully random.
 */
export function pairRound(players, previousRounds = [], rng = Math.random) {
  const met = opponentsMet(players, previousRounds);
  const points = new Map(
    computeStandings(players, previousRounds).map((s) => [
      s.playerId,
      s.points,
    ]),
  );
  // sort() is stable, so the shuffle decides the order among equal points.
  const order = shuffle(players, rng).sort(
    (a, b) => points.get(b) - points.get(a),
  );

  if (order.length % 2 === 0) {
    const pairs = pairWithoutRematches(order, met);
    if (pairs) return pairs;
  } else {
    // The bye goes to the lowest player who hasn't had one. If nobody else can
    // be paired that way, try the next lowest.
    for (const bye of [...order].reverse()) {
      if (met.get(bye).has(null)) continue;
      const rest = order.filter((id) => id !== bye);
      const pairs = pairWithoutRematches(rest, met);
      if (pairs) return [...pairs, { player1: bye, player2: null }];
    }
  }

  // Only possible past totalRounds(). A rematch is better than an event that
  // can't continue.
  return pairInOrder(order);
}
