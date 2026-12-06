"use client";

import { useEffect, useRef, useState } from "react";
import type { Metrics } from "@/core/schemas/story";

export function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

function useRevealOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return ref;
}

export function Waiting({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);
  const ref = useRevealOnMount<HTMLParagraphElement>();
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <p
      ref={ref}
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400"
    >
      <Spinner />
      <span>
        {label}
        <span aria-hidden>{seconds >= 3 ? ` ${seconds} s` : ""}</span>
        {seconds >= 15 ? " · still working, the model is slow today" : ""}
      </span>
    </p>
  );
}

export function ErrorBox({
  message,
  onRetry,
  retryLabel = "Try again",
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const ref = useRevealOnMount<HTMLDivElement>();
  return (
    <div
      ref={ref}
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100"
    >
      <span>{message}</span>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md bg-red-900 px-3 py-1.5 font-medium text-white hover:bg-red-800 dark:bg-red-200 dark:text-red-950"
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

const METRIC_LABELS: Record<keyof Metrics, string> = {
  reputation: "Reputation",
  cash: "Cash",
  morale: "Morale",
};

function signed(value: number) {
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${Math.abs(value)}`;
  return "0";
}

export function MetricsRow({ metrics }: { metrics: Metrics }) {
  return (
    <dl className="flex flex-wrap gap-2 text-sm">
      {(Object.keys(METRIC_LABELS) as (keyof Metrics)[]).map((key) => {
        const value = metrics[key];
        const tone =
          value > 0
            ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            : value < 0
              ? "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
              : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
        return (
          <div
            key={key}
            className={`flex gap-1.5 rounded-full px-3 py-1 ${tone}`}
          >
            <dt>{METRIC_LABELS[key]}</dt>
            <dd className="font-semibold tabular-nums">{signed(value)}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";

export const chipClass =
  "rounded-2xl border border-zinc-300 px-3 py-1.5 text-left text-sm transition hover:border-zinc-900 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:border-zinc-300 dark:hover:bg-zinc-900";

export const cardClass =
  "rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950";
