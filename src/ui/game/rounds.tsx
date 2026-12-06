"use client";

import type { PublicSession } from "../api";
import { cardClass, MetricsRow } from "../parts";

type Round = PublicSession["rounds"][number];

export function PastRound({ round }: { round: Round }) {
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

export function Consequence({ round }: { round: Round }) {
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
