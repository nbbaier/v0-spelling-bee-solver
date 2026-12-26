"use client";

import type { Derived } from "@/lib/derive";

export function ProgressSummary({ derived }: { derived: Derived }) {
  const { foundWords, totalWords } = derived;
  const pct = totalWords > 0 ? Math.round((foundWords / totalWords) * 100) : 0;
  const remaining = Math.max(0, totalWords - foundWords);

  return (
    <div className="border-border bg-card shadow-card rounded-xl border p-4 sm:p-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            Progress
          </p>
          <p className="text-card-foreground mt-1 text-2xl font-bold tabular-nums">
            {foundWords}
            <span className="text-muted-foreground">{` / ${totalWords}`}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-card-foreground text-2xl font-bold tabular-nums">
            {pct}%
          </p>
          <p className="text-muted-foreground text-xs">{remaining} to go</p>
        </div>
      </div>
      <div
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={pct}
        className="bg-muted mt-3 h-2 w-full overflow-hidden rounded-full"
        role="progressbar"
      >
        <div
          className="bg-primary h-full rounded-full transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
