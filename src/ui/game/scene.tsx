"use client";

import { type FormEvent, useState } from "react";
import { MAX_DECISION_LENGTH, MIN_DECISION_LENGTH } from "@/core/limits";
import type { PublicSession } from "../api";
import { buttonClass, chipClass, MetricsRow } from "../parts";
import { Consequence, PastRound } from "./rounds";

export function Scene({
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
