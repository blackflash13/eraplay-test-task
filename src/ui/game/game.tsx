"use client";

import Link from "next/link";
import { describeFailure, type PublicSession } from "../api";
import { buttonClass, ErrorBox, Waiting } from "../parts";
import { ChooseMoment } from "./choose-moment";
import { EndingView } from "./ending";
import { Scene } from "./scene";
import { useGameSession } from "./use-game-session";

export function Game({ id }: { id: string }) {
  const game = useGameSession(id);
  const { session, loadFailure, busy, failed, generating } = game;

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
        onRetry={() => void game.load()}
      />
    );
  }

  if (!session) return <GameSkeleton />;

  const locked = busy !== null || generating;

  return (
    <div className="flex flex-col gap-8">
      <GameHeader session={session} />
      {session.currentRound === 0 && session.status !== "ended" ? (
        <ChooseMoment
          session={session}
          busy={locked}
          onChoose={(pointId) => game.choose(session, pointId)}
        />
      ) : session.status === "ended" ? (
        <EndingView session={session} />
      ) : (
        <Scene
          key={session.currentRound}
          session={session}
          busy={locked}
          notice={game.notice}
          onDecide={(decision) => game.decide(session, decision)}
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
      {generating && !busy ? (
        game.pollExpired ? (
          <ErrorBox
            message="This is taking longer than expected."
            onRetry={game.checkAgain}
            retryLabel="Check again"
          />
        ) : (
          <Waiting label="Still writing the next scene…" />
        )
      ) : null}
      {failed ? (
        <ErrorBox
          message={describeFailure(failed.failure)}
          onRetry={failed.retry ?? undefined}
        />
      ) : null}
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
