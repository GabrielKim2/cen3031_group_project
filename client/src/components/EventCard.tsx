import { Link } from "react-router-dom";
import { dateLabel, eventPhase } from "../data/events";
import type { Tournament } from "../types";
import { Emblem, formatEmblem } from "./Emblem";

/** Upcoming events are the usual case, so they don't get a label. */
function phaseLabel(event: Tournament) {
  if (event.status === "completed") return "Finished";
  const phase = eventPhase(event);
  if (phase === "in_progress") return "In progress";
  return phase === "past" ? "Past" : null;
}

export default function EventCard({ event }: { event: Tournament }) {
  const label = phaseLabel(event);
  return (
    <article className="event-card">
      <div
        className={`event-art art-${event.format.toLowerCase()}`}
        aria-hidden="true"
      >
        <span className="art-symbol">
          <Emblem name={formatEmblem(event.format)} />
        </span>
      </div>
      <div className="event-body">
        <div className="row">
          <span className="tag-group">
            <span className="tag">{event.format}</span>
            {label && <span className="tag">{label}</span>}
          </span>
          <span className="muted">{dateLabel(event.date)}</span>
        </div>
        <h3>
          <Link to={`/tournaments/${event.id}`}>{event.name}</Link>
        </h3>
        <p className="muted">{event.venue}</p>
        <div className="event-meta">
          <span>{event.time}</span>
          <span>
            {event.playerCount}/{event.capacity} players
          </span>
        </div>
        <div className="card-bottom">
          <strong>
            {event.fee}{" "}
            <small>{event.fee === "Free" ? "entry" : "/ entry"}</small>
          </strong>
          <Link className="text-link" to={`/tournaments/${event.id}`}>
            View event
          </Link>
        </div>
      </div>
    </article>
  );
}
