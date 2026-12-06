"use client";

import type { PublicSession } from "../api";
import { cardClass } from "../parts";

export function ChooseMoment({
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
