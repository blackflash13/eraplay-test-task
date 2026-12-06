"use client";

import Link from "next/link";
import type { PublicSession } from "../api";
import { buttonClass, MetricsRow } from "../parts";
import { Consequence, PastRound } from "./rounds";

export function EndingView({ session }: { session: PublicSession }) {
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
