"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LOCK_SECONDS } from "@/core/limits";
import {
  ApiFailure,
  api,
  newRequestId,
  type PublicSession,
  toFailure,
} from "../api";
import { type Attempt, isReusableFailure, nextAttempt } from "../request-id";

const POLL_MS = 3_000;
const POLL_LIMIT_MS = (LOCK_SECONDS + 5) * 1000;
const RELOAD_CODES = new Set([
  "STALE",
  "IN_PROGRESS",
  "REQUEST_ID_REUSED",
  "CONFLICT",
]);

export type Busy = "choose" | "decide" | null;
export type Failed = { failure: ApiFailure; retry: (() => void) | null };

export function useGameSession(id: string) {
  const [session, setSession] = useState<PublicSession | null>(null);
  const [loadFailure, setLoadFailure] = useState<ApiFailure | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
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
      } else if (RELOAD_CODES.has(failure.code)) {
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

  const choose = (session: PublicSession, turningPointId: string) =>
    void run("choose", `choose:${turningPointId}`, (requestId) =>
      api.choose(session.id, turningPointId, requestId),
    );

  const decide = (session: PublicSession, decision: string) =>
    run("decide", `decide:${session.currentRound}:${decision}`, (requestId) =>
      api.decide(session.id, decision, session.currentRound, requestId),
    );

  return {
    session,
    loadFailure,
    busy,
    failed,
    notice,
    pollExpired,
    generating,
    load,
    choose,
    decide,
    checkAgain: () => setPollSince(Date.now()),
  };
}
