import type { ReactNode } from "react";

/** One figure and its name; "—" when it could not be read. */
export function StatCard({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: number | string | null;
  hint?: ReactNode;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums" data-testid={testId ? `${testId}-value` : undefined}>
        {value ?? "—"}
      </dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
}
