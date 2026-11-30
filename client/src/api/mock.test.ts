import { describe, expect, it } from "vitest";
import type { RegisterInput, TournamentFilters } from "../types";
import { ApiError, setAuthToken } from "./client";
import { mockApi } from "./mock";

// The mock keeps state for the whole file, so every test uses its own email.
let n = 0;
function newAccount(overrides: Partial<RegisterInput> = {}): RegisterInput {
  n += 1;
  return {
    displayName: `Test User ${n}`,
    email: `test.user${n}@example.test`,
    password: "testpass123",
    role: "player",
    ...overrides,
  };
}

async function signUp(overrides: Partial<RegisterInput> = {}) {
  const session = await mockApi.register(newAccount(overrides));
  setAuthToken(session.token);
  return session.user;
}

async function expectApiError(promise: Promise<unknown>, status: number) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(status);
  return error as ApiError;
}

describe("accounts", () => {
  it("registers a user and returns a token without the password", async () => {
    const input = newAccount({ role: "organizer" });
    const { token, user } = await mockApi.register(input);
    expect(token).toBeTruthy();
    expect(user).toMatchObject({
      displayName: input.displayName,
      email: input.email,
      role: "organizer",
    });
    expect(user).not.toHaveProperty("password");
  });

  it("rejects a duplicate email, ignoring case", async () => {
    const input = newAccount();
    await mockApi.register(input);
    const error = await expectApiError(
      mockApi.register({ ...input, email: input.email.toUpperCase() }),
      409,
    );
    expect(error.fields.email).toBeTruthy();
  });

  it("logs in with the right password only", async () => {
    const input = newAccount();
    await mockApi.register(input);
    const { user } = await mockApi.login({
      email: input.email,
      password: input.password,
    });
    expect(user.email).toBe(input.email);
    await expectApiError(
      mockApi.login({ email: input.email, password: "wrongpass1" }),
      401,
    );
  });

  it("gives the same error for an unknown email and a wrong password", async () => {
    const input = newAccount();
    await mockApi.register(input);
    const wrongPassword = await expectApiError(
      mockApi.login({ email: input.email, password: "wrongpass1" }),
      401,
    );
    const unknownEmail = await expectApiError(
      mockApi.login({
        email: "no.account.here@example.test",
        password: input.password,
      }),
      401,
    );
    expect(unknownEmail.message).toBe(wrongPassword.message);
    expect(unknownEmail.fields).toEqual(wrongPassword.fields);
  });

  it("locks login after five failed attempts, even with the right password", async () => {
    const input = newAccount();
    await mockApi.register(input);
    for (let i = 0; i < 5; i += 1) {
      await expectApiError(
        mockApi.login({ email: input.email, password: "wrongpass1" }),
        401,
      );
    }
    const error = await expectApiError(
      mockApi.login({ email: input.email, password: input.password }),
      429,
    );
    expect(error.retryAfter).toBeGreaterThan(0);
  });

  it("resets the failed-login count after a successful login", async () => {
    const input = newAccount();
    await mockApi.register(input);
    const fail = () =>
      expectApiError(
        mockApi.login({ email: input.email, password: "wrongpass1" }),
        401,
      );
    for (let i = 0; i < 4; i += 1) await fail();
    await mockApi.login({ email: input.email, password: input.password });
    for (let i = 0; i < 4; i += 1) await fail();
  });

  it("returns the signed-in user from me()", async () => {
    const user = await signUp();
    expect((await mockApi.me()).user.id).toBe(user.id);
    setAuthToken(null);
    await expectApiError(mockApi.me(), 401);
  });
});

describe("tournaments", () => {
  it("lets only organizers create tournaments", async () => {
    const input = {
      name: "Test Tuesday Modern",
      format: "Modern" as const,
      date: "2099-01-05",
      time: "6:30 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "$5",
      description: "",
    };
    await signUp({ role: "player" });
    await expectApiError(mockApi.createTournament(input), 403);

    const organizer = await signUp({ role: "organizer" });
    const created = await mockApi.createTournament(input);
    expect(created).toMatchObject({
      organizerId: organizer.id,
      playerCount: 0,
    });
    const listed = await mockApi.listTournaments();
    expect(listed.some((t) => t.id === created.id)).toBe(true);
  });

  it("returns 404 for an unknown tournament", async () => {
    await expectApiError(mockApi.getTournament("does-not-exist"), 404);
  });
});

describe("registration", () => {
  it("registers and drops a player and keeps the count in sync", async () => {
    const player = await signUp();
    const before = await mockApi.getTournament("friday-night");

    const joined = await mockApi.registerForTournament("friday-night");
    expect(joined.playerCount).toBe(before.playerCount + 1);
    expect(joined.players?.some((p) => p.id === player.id)).toBe(true);
    await expectApiError(mockApi.registerForTournament("friday-night"), 409);

    const dropped = await mockApi.dropFromTournament("friday-night");
    expect(dropped.playerCount).toBe(before.playerCount);
    expect(dropped.players?.some((p) => p.id === player.id)).toBe(false);
    await expectApiError(mockApi.dropFromTournament("friday-night"), 409);
  });

  it("refuses registration once a tournament is full", async () => {
    const event = await mockApi.getTournament("commander-social");
    const seatsLeft = event.capacity - event.playerCount;
    for (let i = 0; i < seatsLeft; i++) {
      await signUp();
      await mockApi.registerForTournament("commander-social");
    }
    await signUp();
    const error = await expectApiError(
      mockApi.registerForTournament("commander-social"),
      409,
    );
    expect(error.message).toMatch(/full/i);
  });

  it("stops organizers registering for their own tournament", async () => {
    await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Own Event",
      format: "Standard",
      date: "2099-02-01",
      time: "7:00 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "Free",
      description: "",
    });
    await expectApiError(mockApi.registerForTournament(event.id), 403);
  });
});

describe("starting a tournament", () => {
  async function newTournament() {
    const organizer = await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Start Test",
      format: "Modern",
      date: "2099-03-01",
      time: "7:00 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "Free",
      description: "",
    });
    return { organizer, event };
  }

  // Signs in fresh players and registers each one for the tournament.
  async function addPlayers(id: string, count: number) {
    for (let i = 0; i < count; i++) {
      await signUp();
      await mockApi.registerForTournament(id);
    }
  }

  // Signs back in as an existing account, by its session token.
  function actAs(userId: string) {
    setAuthToken(`mock-token-${userId}`);
  }

  it("starts as upcoming and lets the organizer start it", async () => {
    const { organizer, event } = await newTournament();
    expect(event.status).toBe("upcoming");
    await addPlayers(event.id, 2);
    actAs(organizer.id);
    const started = await mockApi.startTournament(event.id);
    expect(started.status).toBe("in_progress");
  });

  it("refuses anyone but the tournament's organizer", async () => {
    const { event } = await newTournament();
    await addPlayers(event.id, 2);
    await expectApiError(mockApi.startTournament(event.id), 403);
    await signUp({ role: "organizer" });
    await expectApiError(mockApi.startTournament(event.id), 403);
  });

  it("needs at least two players and can't start twice", async () => {
    const { organizer, event } = await newTournament();
    await addPlayers(event.id, 1);
    actAs(organizer.id);
    await expectApiError(mockApi.startTournament(event.id), 409);
    await addPlayers(event.id, 1);
    actAs(organizer.id);
    await mockApi.startTournament(event.id);
    await expectApiError(mockApi.startTournament(event.id), 409);
  });

  it("closes registration and dropping once started", async () => {
    const { organizer, event } = await newTournament();
    await addPlayers(event.id, 2);
    const registeredPlayer = await signUp();
    await mockApi.registerForTournament(event.id);
    actAs(organizer.id);
    await mockApi.startTournament(event.id);

    await signUp();
    await expectApiError(mockApi.registerForTournament(event.id), 409);
    actAs(registeredPlayer.id);
    await expectApiError(mockApi.dropFromTournament(event.id), 409);
  });
});

describe("reporting results", () => {
  // Creates a tournament, registers `playerCount` fresh players, and starts
  // it, leaving the organizer signed in.
  async function startedTournament(playerCount: number) {
    const organizer = await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Results Test",
      format: "Standard",
      date: "2099-04-01",
      time: "7:00 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "Free",
      description: "",
    });
    for (let i = 0; i < playerCount; i++) {
      await signUp();
      await mockApi.registerForTournament(event.id);
    }
    setAuthToken(`mock-token-${organizer.id}`);
    await mockApi.startTournament(event.id);
    return event;
  }

  it("pairs round 1 on start, with a bye for an odd player out", async () => {
    const event = await startedTournament(3);
    const round = await mockApi.getCurrentRound(event.id);
    expect(round.number).toBe(1);
    expect(round.matches).toHaveLength(2);
    const bye = round.matches.find((m) => m.player2 === null);
    expect(bye?.result).toEqual({ wins1: 2, wins2: 0, draws: 0 });
  });

  it("ranks players by the results so far, counting a bye as a win", async () => {
    const event = await startedTournament(3);
    const [first, bye] = (await mockApi.getCurrentRound(event.id)).matches;
    await mockApi.reportResult(event.id, first.id, {
      wins1: 1,
      wins2: 1,
      draws: 1,
    });
    const standings = await mockApi.getStandings(event.id);
    expect(standings.map((s) => s.points)).toEqual([3, 1, 1]);
    expect(standings[0]).toEqual({
      player: bye.player1,
      points: 3,
      wins: 1,
      losses: 0,
      draws: 0,
    });
  });

  // Every mock call waits 250 ms, and this makes about 20 of them.
  it(
    "advances through every round, then completes the tournament",
    {
      timeout: 20_000,
    },
    async () => {
      const event = await startedTournament(4);
      const player1Wins = { wins1: 2, wins2: 0, draws: 0 };
      const reportAll = async () => {
        const { matches } = await mockApi.getCurrentRound(event.id);
        for (const m of matches) {
          await mockApi.reportResult(event.id, m.id, player1Wins);
        }
      };

      const first = await mockApi.getCurrentRound(event.id);
      expect(first).toMatchObject({ number: 1, totalRounds: 2 });
      // Refused while a result is missing.
      await expectApiError(mockApi.advanceRound(event.id), 409);
      await reportAll();

      const next = await mockApi.advanceRound(event.id);
      expect(next.status).toBe("in_progress");
      const second = await mockApi.getCurrentRound(event.id);
      expect(second.number).toBe(2);
      // The two winners meet.
      expect([
        second.matches[0].player1.id,
        second.matches[0].player2?.id,
      ]).toEqual(first.matches.map((m) => m.player1.id));
      await reportAll();

      expect((await mockApi.advanceRound(event.id)).status).toBe("completed");
      const standings = await mockApi.getStandings(event.id);
      expect(standings.map((s) => s.points)).toEqual([6, 3, 3, 0]);
      await expectApiError(mockApi.advanceRound(event.id), 409);
      await expectApiError(
        mockApi.reportResult(event.id, second.matches[0].id, player1Wins),
        409,
      );
    },
  );

  it("lets only the organizer advance the round", async () => {
    const event = await startedTournament(2);
    await signUp();
    await expectApiError(mockApi.advanceRound(event.id), 403);
  });

  it("has no round before the tournament starts", async () => {
    await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Not Started",
      format: "Modern",
      date: "2099-04-02",
      time: "7:00 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "Free",
      description: "",
    });
    await expectApiError(mockApi.getCurrentRound(event.id), 409);
  });

  it("records a result and lets the organizer correct it", async () => {
    const event = await startedTournament(2);
    const [match] = (await mockApi.getCurrentRound(event.id)).matches;
    const reported = await mockApi.reportResult(event.id, match.id, {
      wins1: 2,
      wins2: 1,
      draws: 0,
    });
    expect(reported.matches[0].result).toEqual({
      wins1: 2,
      wins2: 1,
      draws: 0,
    });
    const corrected = await mockApi.reportResult(event.id, match.id, {
      wins1: 0,
      wins2: 2,
      draws: 0,
    });
    expect(corrected.matches[0].result).toEqual({
      wins1: 0,
      wins2: 2,
      draws: 0,
    });
  });

  it("lets only the organizer report results", async () => {
    const event = await startedTournament(2);
    const [match] = (await mockApi.getCurrentRound(event.id)).matches;
    await signUp();
    await expectApiError(
      mockApi.reportResult(event.id, match.id, {
        wins1: 2,
        wins2: 0,
        draws: 0,
      }),
      403,
    );
  });

  it("rejects impossible results and results for a bye", async () => {
    const event = await startedTournament(3);
    const { matches } = await mockApi.getCurrentRound(event.id);
    const match = matches.find((m) => m.player2 !== null)!;
    const bye = matches.find((m) => m.player2 === null)!;
    for (const result of [
      { wins1: 2, wins2: 2, draws: 0 },
      { wins1: 0, wins2: 0, draws: 0 },
      { wins1: 3, wins2: 0, draws: 0 },
    ]) {
      await expectApiError(
        mockApi.reportResult(event.id, match.id, result),
        400,
      );
    }
    await expectApiError(
      mockApi.reportResult(event.id, bye.id, { wins1: 2, wins2: 0, draws: 0 }),
      409,
    );
  });
});

// The mock waits 250 ms per call, and these tests play several rounds.
describe("advancing rounds", { timeout: 20_000 }, () => {
  // Starts a tournament, leaving its organizer signed in.
  async function startedTournament(playerCount: number) {
    const organizer = await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Rounds Test",
      format: "Standard",
      date: "2099-06-01",
      time: "7:00 PM",
      venue: "Test Store",
      capacity: 8,
      fee: "Free",
      description: "",
    });
    for (let i = 0; i < playerCount; i++) {
      await signUp();
      await mockApi.registerForTournament(event.id);
    }
    setAuthToken(`mock-token-${organizer.id}`);
    await mockApi.startTournament(event.id);
    return event;
  }

  // Player 1 wins every match in the current round. Returns that round.
  async function reportAll(id: string) {
    const round = await mockApi.getCurrentRound(id);
    const result = { wins1: 2, wins2: 0, draws: 0 };
    for (const match of round.matches.filter((m) => m.player2)) {
      await mockApi.reportResult(id, match.id, result);
    }
    return round;
  }

  it("won't advance until every match has a result", async () => {
    const event = await startedTournament(4);
    await expectApiError(mockApi.advanceRound(event.id), 409);
    expect((await mockApi.getCurrentRound(event.id)).number).toBe(1);
  });

  it("pairs winners together and counts results from every round", async () => {
    const event = await startedTournament(4);
    const first = await reportAll(event.id);
    const next = await mockApi.advanceRound(event.id);
    expect(next.status).toBe("in_progress");

    const second = await mockApi.getCurrentRound(event.id);
    expect(second).toMatchObject({ number: 2, totalRounds: 2 });
    const winners = first.matches.map((m) => m.player1.id).sort();
    const { player1, player2 } = second.matches[0];
    expect([player1.id, player2!.id].sort()).toEqual(winners);

    await reportAll(event.id);
    const standings = await mockApi.getStandings(event.id);
    expect(standings.map((s) => s.points)).toEqual([6, 3, 3, 0]);
  });

  it("gives the bye to a different player each round", async () => {
    const event = await startedTournament(5);
    const byes = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const round = await reportAll(event.id);
      byes.add(round.matches.find((m) => !m.player2)!.player1.id);
      await mockApi.advanceRound(event.id);
    }
    expect(byes.size).toBe(3);
  });

  it("completes after the last round, then locks results", async () => {
    const event = await startedTournament(2);
    const round = await reportAll(event.id);
    expect(round.totalRounds).toBe(1);
    const finished = await mockApi.advanceRound(event.id);
    expect(finished.status).toBe("completed");

    // The last round and the standings can still be read.
    expect((await mockApi.getCurrentRound(event.id)).number).toBe(1);
    expect(await mockApi.getStandings(event.id)).toHaveLength(2);
    await expectApiError(mockApi.advanceRound(event.id), 409);
    const result = { wins1: 0, wins2: 2, draws: 0 };
    await expectApiError(
      mockApi.reportResult(event.id, round.matches[0].id, result),
      409,
    );
  });

  it("lets only the tournament's organizer advance", async () => {
    const event = await startedTournament(2);
    await reportAll(event.id);
    await signUp({ role: "organizer" });
    await expectApiError(mockApi.advanceRound(event.id), 403);
  });
});

describe("listing tournaments", () => {
  it("filters by format, status, and organizer, soonest first", async () => {
    const organizer = await signUp({ role: "organizer" });
    const input = {
      name: "Filter Event",
      format: "Modern" as const,
      time: "3:00 PM",
      venue: "Test Store",
      capacity: 16,
      fee: "Free",
      description: "",
    };
    const late = await mockApi.createTournament({
      ...input,
      date: "2099-05-02",
    });
    const soon = await mockApi.createTournament({
      ...input,
      date: "2099-05-01",
    });

    const ids = async (filters: TournamentFilters) =>
      (await mockApi.listTournaments(filters)).map((t) => t.id);
    const mine = { organizer: organizer.id };
    expect(await ids(mine)).toEqual([soon.id, late.id]);
    expect(await ids({ ...mine, format: "Standard" })).toEqual([]);
    expect(await ids({ ...mine, status: "upcoming" })).toHaveLength(2);
    expect(await ids({ ...mine, status: "completed" })).toEqual([]);
  });
});

describe("my tournaments", () => {
  it("lists tournaments a player registered for", async () => {
    await signUp();
    expect(await mockApi.listMyTournaments()).toEqual([]);
    await mockApi.registerForTournament("modern-weekend");
    const mine = await mockApi.listMyTournaments();
    expect(mine.map((t) => t.id)).toEqual(["modern-weekend"]);
  });

  it("lists tournaments an organizer created", async () => {
    await signUp({ role: "organizer" });
    const event = await mockApi.createTournament({
      name: "Organizer Event",
      format: "Commander",
      date: "2099-03-01",
      time: "3:00 PM",
      venue: "Test Store",
      capacity: 16,
      fee: "Free",
      description: "",
    });
    const mine = await mockApi.listMyTournaments();
    expect(mine.map((t) => t.id)).toEqual([event.id]);
  });
});
