"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  MAX_LEADER_INPUT_LENGTH,
  MIN_LEADER_INPUT_LENGTH,
} from "@/core/limits";
import {
  type ApiFailure,
  api,
  describeFailure,
  newRequestId,
  type SessionSummary,
  toFailure,
} from "./api";
import { buttonClass, chipClass, ErrorBox, Waiting } from "./parts";
import { type Attempt, isReusableFailure, nextAttempt } from "./request-id";

const EXAMPLES = ["Tim Cook", "Satya Nadella", "Indra Nooyi", "Jensen Huang"];

export function StartScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const lastAttempt = useRef<Attempt | null>(null);
  const inFlight = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useLayoutEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
      inFlight.current = false;
      setPending(null);
      setFailure(null);
      setName("");
    },
    [],
  );

  function cancel() {
    controller.current?.abort();
  }

  async function start(leader: string) {
    const value = leader.trim();
    if (value.length < MIN_LEADER_INPUT_LENGTH || inFlight.current) return;
    inFlight.current = true;
    const attempt = nextAttempt(lastAttempt.current, value, newRequestId);
    const { requestId } = attempt;
    lastAttempt.current = attempt;
    setName(value);
    setPending(value);
    setFailure(null);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const { session } = await api.create(value, requestId, abort.signal);
      router.push(`/s/${session.id}`);
    } catch (error) {
      if (abort.signal.aborted) {
        attempt.reusable = true;
        setPending(null);
        inFlight.current = false;
        return;
      }
      const failure = toFailure(error);
      attempt.reusable = isReusableFailure(failure);
      setFailure(failure);
      setPending(null);
      inFlight.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void start(name);
  }

  const candidates =
    failure?.code === "AMBIGUOUS" && Array.isArray(failure.details.candidates)
      ? failure.details.candidates.filter(
          (c): c is string => typeof c === "string",
        )
      : [];

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">
          Turning Points
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Step into the shoes of a famous business leader. Pick a real moment
          from their career, make the call yourself over three rounds, then see
          what really happened.
        </p>
      </header>

      <section className="flex flex-col gap-4">
        <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="leader" className="sr-only">
            Business leader
          </label>
          <input
            id="leader"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MAX_LEADER_INPUT_LENGTH}
            placeholder="Enter a business leader, e.g. Tim Cook"
            autoComplete="off"
            disabled={pending !== null}
            className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-transparent px-4 py-2.5 outline-none focus:border-zinc-900 disabled:opacity-60 dark:border-zinc-700 dark:focus:border-zinc-300"
          />
          <button
            type="submit"
            disabled={
              pending !== null || name.trim().length < MIN_LEADER_INPUT_LENGTH
            }
            className={buttonClass}
          >
            Start
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-zinc-500">Try:</span>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              disabled={pending !== null}
              onClick={() => void start(example)}
              className={chipClass}
            >
              {example}
            </button>
          ))}
        </div>

        {pending ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Waiting label={`Researching ${pending}'s career…`} />
            <button
              type="button"
              onClick={cancel}
              className="text-sm text-zinc-500 underline underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {failure ? (
          <ErrorBox
            message={describeFailure(failure)}
            onRetry={
              isReusableFailure(failure) ? () => void start(name) : undefined
            }
          />
        ) : null}

        {candidates.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-zinc-500">Did you mean:</span>
            {[...new Set(candidates)].map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => void start(candidate)}
                className={chipClass}
              >
                {candidate}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <SessionList />
    </div>
  );
}

function describeProgress(session: SessionSummary) {
  if (session.status === "ended") return "Finished";
  if (session.currentRound === 0) return "Choosing a moment";
  return `Round ${session.currentRound}/${session.maxRounds}`;
}

function SessionList() {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);

  useEffect(() => {
    let active = true;
    api
      .list()
      .then(({ sessions }) => {
        if (active) setSessions(sessions);
      })
      .catch(() => {
        if (active) setSessions([]);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!sessions || sessions.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-500">
        Your stories
      </h2>
      <ul className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {sessions.map((session) => (
          <li key={session.id}>
            <Link
              href={`/s/${session.id}`}
              className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
            >
              <span className="font-medium">{session.leaderName}</span>
              <span className="text-sm text-zinc-500">
                {session.status === "ended" ? "" : "Continue · "}
                {describeProgress(session)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
