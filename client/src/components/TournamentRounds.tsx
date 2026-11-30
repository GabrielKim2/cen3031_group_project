import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth/AuthContext";
import {
  findPlayerMatch,
  formatResult,
  opponentOf,
  roundLabel,
} from "../data/rounds";
import type { Round, Standing, Tournament } from "../types";
import ReportResults from "./ReportResults";

const errorMessage = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : "Something went wrong. Please try again.";

/** Tells a signed-in player where to sit and who they're playing. */
function YourMatch({ round, userId }: { round: Round; userId?: string }) {
  const match = findPlayerMatch(round, userId);
  if (!match || !userId) return null;
  const opponent = opponentOf(match, userId);
  return (
    <p className="registered-note" role="status">
      {opponent ? (
        <>
          <strong>You're at table {match.table}</strong>, playing{" "}
          {opponent.displayName}.
        </>
      ) : (
        <>
          <strong>You have a bye this round.</strong> It counts as a 2–0 win.
        </>
      )}
    </p>
  );
}

function Pairings({ round, userId }: { round: Round; userId?: string }) {
  const mine = findPlayerMatch(round, userId);
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">Table</th>
          <th scope="col">Players</th>
          <th scope="col">Result</th>
        </tr>
      </thead>
      <tbody>
        {round.matches.map((match) => (
          <tr key={match.id} className={match === mine ? "own-row" : undefined}>
            <td>{match.table}</td>
            <td>
              {match.player1.displayName}
              {match.player2 && (
                <>
                  {" "}
                  <span className="muted">vs</span> {match.player2.displayName}
                </>
              )}
            </td>
            <td>
              {!match.player2 ? (
                "Bye"
              ) : match.result ? (
                formatResult(match.result)
              ) : (
                <span className="muted">Not reported</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Standings({
  standings,
  userId,
}: {
  standings: Standing[];
  userId?: string;
}) {
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">Rank</th>
          <th scope="col">Player</th>
          <th scope="col">Points</th>
          <th scope="col">
            <abbr title="Wins, losses, and draws">W–L–D</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        {standings.map(({ player, points, wins, losses, draws }, i) => (
          <tr
            key={player.id}
            className={player.id === userId ? "own-row" : undefined}
          >
            {/* The server sends these best first, with tiebreakers applied. */}
            <td>{i + 1}</td>
            <td>
              {player.displayName}
              {player.id === userId && <span className="muted"> (you)</span>}
            </td>
            <td>{points}</td>
            <td>
              {wins}–{losses}–{draws}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Pairings and standings for a tournament that has started, plus the
 * organizer's controls. Calls `onChange` with the latest tournament after a
 * refresh or a new round, because its status may have changed.
 */
export default function TournamentRounds({
  tournament,
  onChange,
}: {
  tournament: Tournament;
  onChange: (next: Tournament) => void;
}) {
  const { user } = useAuth();
  const { id, status } = tournament;
  const [round, setRound] = useState<Round | null>(null);
  const [standings, setStandings] = useState<Standing[] | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Adding 1 loads the round and standings again. The old ones stay on screen
  // meanwhile, so the organizer doesn't lose results they haven't saved yet.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let active = true;
    Promise.all([api.getCurrentRound(id), api.getStandings(id)]).then(
      ([nextRound, nextStandings]) => {
        if (!active) return;
        setRound(nextRound);
        setStandings(nextStandings);
        setError("");
      },
      (err: unknown) => active && setError(errorMessage(err)),
    );
    return () => {
      active = false;
    };
  }, [id, version]);

  async function refresh() {
    setRefreshing(true);
    try {
      onChange(await api.getTournament(id));
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRefreshing(false);
    }
  }

  const problem = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

  if (!round || !standings) {
    return (
      <section className="panel section">
        <h2>Pairings and standings</h2>
        {problem || (
          <p className="muted" role="status">
            Loading the round…
          </p>
        )}
        {error && (
          <button className="button light" onClick={reload}>
            Try again
          </button>
        )}
      </section>
    );
  }

  const completed = status === "completed";
  const pairingsPanel = (
    <section className="panel section" key="pairings">
      <div className="panel-heading">
        <h2>
          {completed
            ? `Last round: round ${round.number}`
            : `${roundLabel(round)} pairings`}
        </h2>
        {!completed && (
          <button
            className="button light small"
            disabled={refreshing}
            onClick={refresh}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        )}
      </div>
      {!completed && <YourMatch round={round} userId={user?.id} />}
      <Pairings round={round} userId={user?.id} />
    </section>
  );
  const standingsPanel = (
    <section className="panel section" key="standings">
      <h2>{completed ? "Final standings" : "Standings"}</h2>
      {completed ? (
        <p className="registered-note">
          <strong>{standings[0]?.player.displayName}</strong> finished first.
        </p>
      ) : (
        <p>These update as the organizer reports results.</p>
      )}
      <Standings standings={standings} userId={user?.id} />
    </section>
  );

  return (
    <>
      {problem}
      {status === "in_progress" && user?.id === tournament.organizerId && (
        <ReportResults
          tournament={tournament}
          round={round}
          onSaved={(next) => {
            setRound(next);
            reload();
          }}
          onAdvanced={(next) => {
            onChange(next);
            reload();
          }}
        />
      )}
      {completed
        ? [standingsPanel, pairingsPanel]
        : [pairingsPanel, standingsPanel]}
    </>
  );
}
