// players: ["id1", "id2", ...]
// previousRounds: the Round shape from docs/api-contract.md, with player ids as strings
// returns: [{ player1: "id", player2: "id" | null }, ...]   (null = bye)
function shuffle(items, rng) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function pairRound(players, previousRounds = [], rng = Math.random) {
  const isRoundOne = previousRounds.length === 0;
  const order = isRoundOne ? shuffle(players, rng) : [...players];

  const pairs = [];
  for (let i = 0; i < order.length; i += 2) {
    pairs.push({ player1: order[i], player2: order[i + 1] ?? null });
  }
  return pairs;
}
