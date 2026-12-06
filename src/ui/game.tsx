"use client";

import Link from "next/link";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  LOCK_SECONDS,
  MAX_DECISION_LENGTH,
  MIN_DECISION_LENGTH,
} from "@/core/limits";
import {
  ApiFailure,
  api,
  describeFailure,
  newRequestId,
  type PublicSession,
  toFailure,
} from "./api";
import {
  buttonClass,
  cardClass,
  chipClass,
  ErrorBox,
  MetricsRow,
  Waiting,
} from "./parts";
import { type Attempt, isReusableFailure, nextAttempt } from "./request-id";

const POLL_MS = 3_000;
const POLL_LIMIT_MS = (LOCK_SECONDS + 5) * 1000;

type Round = PublicSession["rounds"][number];
type Failed = { failure: ApiFailure; retry: (() => void) | null };

export function Game({ id }: { id: string }) {
  const [session, setSession] = useState<PublicSession | null>(null);
  const [loadFailure, setLoadFailure] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState<"choose" | "decide" | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pollExpired, setPollExpired] = useState(false);
  const [pollSince, setPollSince] = useState(0);
  const loadSeq = useRef(0);
  const attempt = useRef<Attempt | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const { session } = await api.get(id);
      if (seq !== loadSeq.current) return null;
      setSession(session);
      setLoadFailure(null);
      return session;
    } catch (error) {
      if (seq === loadSeq.current) setLoadFailure(toFailure(error));
      return null;
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const stage = session ? `${session.status}:${session.currentRound}` : "";
  useEffect(() => {
    if (stage) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [stage]);

  const generating = session?.status === "generating";
  useEffect(() => {
    if (!generating || busy) return;
    setPollExpired(false);
    const started = Math.max(Date.now(), pollSince);
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const tick = async () => {
      if (Date.now() - started > POLL_LIMIT_MS) {
        setPollExpired(true);
        return;
      }
      await load();
      if (active) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [generating, busy, load, pollSince]);

  function requestIdFor(key: string) {
    attempt.current = nextAttempt(attempt.current, key, newRequestId);
    return attempt.current.requestId;
  }

  async function run(
    kind: "choose" | "decide",
    key: string,
    call: (requestId: string) => Promise<{ session: PublicSession }>,
  ): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    const requestId = requestIdFor(key);
    setBusy(kind);
    setFailed(null);
    setNotice(null);
    try {
      const result = await call(requestId);
      attempt.current = null;
      setSession(result.session);
      return true;
    } catch (error) {
      const failure = toFailure(error);
      const current = attempt.current;
      if (current) {
        current.reusable = isReusableFailure(failure);
      }
      if (failure.code === "DECISION_REJECTED") {
        setNotice(failure.message);
      } else if (
        failure.code === "STALE" ||
        failure.code === "IN_PROGRESS" ||
        failure.code === "REQUEST_ID_REUSED" ||
        failure.code === "CONFLICT"
      ) {
        if (failure.code !== "IN_PROGRESS") attempt.current = null;
        if (!(await load())) {
          setFailed({
            failure: new ApiFailure(
              0,
              "RELOAD_FAILED",
              "Could not refresh the story. Check your connection.",
              true,
            ),
            retry: () => void load(),
          });
        }
      } else {
        setFailed({
          failure,
          retry: isReusableFailure(failure)
            ? () => void run(kind, key, call)
            : null,
        });
      }
      return false;
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  if (loadFailure && !session) {
    return loadFailure.code === "NOT_FOUND" ? (
      <div className="flex flex-col gap-4">
        <p>This story does not exist, or it was started in another browser.</p>
        <Link href="/" className={buttonClass}>
          Start a new story
        </Link>
      </div>
    ) : (
      <ErrorBox
        message={describeFailure(loadFailure)}
        onRetry={() => void load()}
      />
    );
  }

  if (!session) return <GameSkeleton />;

  const choose = (turningPointId: string) =>
    void run("choose", `choose:${turningPointId}`, (requestId) =>
      api.choose(session.id, turningPointId, requestId),
    );

  const decide = (decision: string) =>
    run("decide", `decide:${session.currentRound}:${decision}`, (requestId) =>
      api.decide(session.id, decision, session.currentRound, requestId),
    );

  const errorBox = failed ? (
    <ErrorBox
      message={describeFailure(failed.failure)}
      onRetry={failed.retry ?? undefined}
    />
  ) : null;

  const stillWriting =
    generating && !busy ? (
      pollExpired ? (
        <ErrorBox
          message="This is taking longer than expected."
          onRetry={() => setPollSince(Date.now())}
          retryLabel="Check again"
        />
      ) : (
        <Waiting label="Still writing the next scene…" />
      )
    ) : null;

  return (
    <div className="flex flex-col gap-8">
      <GameHeader session={session} />
      {session.currentRound === 0 && session.status !== "ended" ? (
        <ChooseMoment
          session={session}
          busy={busy !== null || generating}
          onChoose={choose}
        />
      ) : session.status === "ended" ? (
        <EndingView session={session} />
      ) : (
        <Scene
          key={session.currentRound}
          session={session}
          busy={busy !== null || generating}
          notice={notice}
          onDecide={decide}
        />
      )}
      {busy === "choose" ? <Waiting label="Writing your first scene…" /> : null}
      {busy === "decide" ? (
        <Waiting
          label={
            session.currentRound >= session.maxRounds
              ? "Writing the ending…"
              : "Playing out your decision…"
          }
        />
      ) : null}
      {stillWriting}
      {errorBox}
    </div>
  );
}

function GameHeader({ session }: { session: PublicSession }) {
  const chosen = session.turningPoints.find(
    (p) => p.id === session.chosenTurningPointId,
  );
  const progress =
    session.status === "ended"
      ? "Finished"
      : session.currentRound === 0
        ? "Choose a moment"
        : `Round ${session.currentRound} of ${session.maxRounds}`;
  return (
    <header className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4 text-sm text-zinc-500">
        <Link href="/" className="hover:text-zinc-900 dark:hover:text-zinc-100">
          ← New story
        </Link>
        <span>{progress}</span>
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">
        {session.leaderName}
      </h1>
      {chosen ? (
        <p className="text-zinc-600 dark:text-zinc-400">
          {chosen.year} · {chosen.title}
        </p>
      ) : null}
    </header>
  );
}

function ChooseMoment({
  session,
  busy,
  onChoose,
}: {
  session: PublicSession;
  busy: boolean;
  onChoose: (id: string) => void;
}) {
  return (
    <section className="flex flex-col gap-4">
      <p className="text-zinc-600 dark:text-zinc-400">
        Pick a real turning point from {session.leaderName}'s career. You will
        face it yourself.
      </p>
      <ul className="flex flex-col gap-3">
        {session.turningPoints.map((point) => (
          <li key={point.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onChoose(point.id)}
              className={`${cardClass} flex w-full flex-col gap-2 text-left transition hover:border-zinc-900 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:border-zinc-300`}
            >
              <span className="text-sm font-medium text-zinc-500">
                {point.year}
              </span>
              <span className="text-lg font-semibold">{point.title}</span>
              <span className="text-zinc-700 dark:text-zinc-300">
                {point.context}
              </span>
              <span className="text-sm text-zinc-500">
                At stake: {point.stakes}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PastRound({ round }: { round: Round }) {
  if (!round.consequence) return null;
  return (
    <details className="rounded-lg border border-zinc-200 px-4 py-3 dark:border-zinc-800">
      <summary className="cursor-pointer text-sm text-zinc-600 dark:text-zinc-400">
        Round {round.idx}: {round.scenario.title}
      </summary>
      <div className="mt-3 flex flex-col gap-2 text-sm">
        <p>
          <span className="font-medium">You decided:</span> {round.decision}
        </p>
        <p className="text-zinc-700 dark:text-zinc-300">
          {round.consequence.outcome}
        </p>
      </div>
    </details>
  );
}

function Consequence({ round }: { round: Round }) {
  if (!round.consequence) return null;
  return (
    <section className={`${cardClass} flex flex-col gap-3`}>
      <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-500">
        What your decision led to
      </h2>
      <p className="text-sm text-zinc-500">You decided: {round.decision}</p>
      <p className="leading-relaxed">{round.consequence.outcome}</p>
      <MetricsRow metrics={round.consequence.metrics} />
    </section>
  );
}

function Scene({
  session,
  busy,
  notice,
  onDecide,
}: {
  session: PublicSession;
  busy: boolean;
  notice: string | null;
  onDecide: (decision: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const current = session.rounds.find((r) => r.idx === session.currentRound);
  const previous = session.rounds.filter((r) => r.idx < session.currentRound);
  const last = previous.at(-1);
  const trimmed = text.trim();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (trimmed.length < MIN_DECISION_LENGTH || busy) return;
    await onDecide(trimmed);
  }

  if (!current) return null;
  const scenario = current.scenario;

  return (
    <div className="flex flex-col gap-6">
      {previous.length > 1 ? (
        <div className="flex flex-col gap-2">
          {previous.slice(0, -1).map((round) => (
            <PastRound key={round.idx} round={round} />
          ))}
        </div>
      ) : null}
      {last ? <Consequence round={last} /> : null}
      {previous.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span className="text-sm text-zinc-500">Standing so far</span>
          <MetricsRow metrics={session.metrics} />
        </div>
      ) : null}

      <article className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-semibold">{scenario.title}</h2>
          <p className="text-sm text-zinc-500">{scenario.setting}</p>
        </div>
        <p className="whitespace-pre-line leading-relaxed">
          {scenario.narrative}
        </p>
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span className="font-medium">Pressure:</span> {scenario.pressure}
        </p>
        <p className="text-sm text-zinc-500">
          In the room: {scenario.stakeholders.join(", ")}
        </p>
      </article>

      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <label htmlFor="decision" className="font-medium">
          What do you do?
        </label>
        <div className="flex flex-wrap gap-2">
          {[...new Set(scenario.suggestedOptions)].map((option) => (
            <button
              key={option}
              type="button"
              disabled={busy}
              onClick={() => setText(option)}
              className={chipClass}
            >
              {option}
            </button>
          ))}
        </div>
        <textarea
          id="decision"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_DECISION_LENGTH}
          rows={4}
          disabled={busy}
          placeholder="Pick an option above or write your own decision."
          className="rounded-lg border border-zinc-300 bg-transparent px-4 py-3 outline-none focus:border-zinc-900 disabled:opacity-60 dark:border-zinc-700 dark:focus:border-zinc-300"
        />
        {notice ? (
          <p
            role="alert"
            className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
          >
            {notice}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm tabular-nums text-zinc-500">
            {text.length}/{MAX_DECISION_LENGTH}
          </span>
          <button
            type="submit"
            disabled={busy || trimmed.length < MIN_DECISION_LENGTH}
            className={buttonClass}
          >
            {session.currentRound >= session.maxRounds
              ? "Make the final call"
              : "Decide"}
          </button>
        </div>
      </form>
    </div>
  );
}

function EndingView({ session }: { session: PublicSession }) {
  const last = session.rounds.at(-1);
  const ending = session.ending;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        {session.rounds.slice(0, -1).map((round) => (
          <PastRound key={round.idx} round={round} />
        ))}
      </div>
      {last ? <Consequence round={last} /> : null}
      {ending ? (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-2xl font-semibold">Epilogue</h2>
            <p className="whitespace-pre-line leading-relaxed">
              {ending.epilogue}
            </p>
            <p className="font-medium">{ending.verdict}</p>
            <span className="text-sm text-zinc-500">Final standing</span>
            <MetricsRow metrics={session.metrics} />
          </section>
          {ending.whatActuallyHappened ? (
            <section className="flex flex-col gap-3 rounded-xl border-2 border-zinc-900 p-5 dark:border-zinc-100">
              <h2 className="text-sm font-medium uppercase tracking-wide">
                What really happened
              </h2>
              <p className="leading-relaxed">{ending.whatActuallyHappened}</p>
              <p className="text-zinc-600 dark:text-zinc-400">
                {ending.historyComparison}
              </p>
            </section>
          ) : (
            <p className="text-zinc-600 dark:text-zinc-400">
              {ending.historyComparison}
            </p>
          )}
        </>
      ) : null}
      <Link href="/" className={buttonClass}>
        Play another leader
      </Link>
    </div>
  );
}

export function GameSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-4" aria-busy="true">
      <div className="h-4 w-32 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-8 w-64 rounded bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-32 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-32 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}
