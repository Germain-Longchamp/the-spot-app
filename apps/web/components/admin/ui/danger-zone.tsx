import type { ReactNode } from "react";

/** Where irreversible actions live, set apart and said so; the blocks inside carry their own red frame. */
export function DangerZone({ children }: { children: ReactNode }) {
  return (
    <section
      aria-labelledby="danger-zone-title"
      data-testid="danger-zone"
      className="flex flex-col gap-2"
    >
      <h2 id="danger-zone-title" className="pt-2 text-xs font-semibold uppercase tracking-wide text-danger">
        Action irréversible
      </h2>
      {children}
    </section>
  );
}
