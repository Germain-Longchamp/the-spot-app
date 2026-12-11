"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

/** How long « Enregistré » stays next to a section's title (SCRUM-91). */
export const SAVED_MS = 3000;

export const DENIED_TEXT = "Votre session a expiré. Reconnectez-vous.";

interface Feedback {
  /** A setting of the section was saved: « Enregistré » by its title, for a few seconds. */
  saved: () => void;
  /** The admin's session has expired: one message at the top of the tab. */
  denied: () => void;
}

const noop = () => undefined;
const TabContext = createContext<{ denied: () => void; clear: () => void }>({ denied: noop, clear: noop });
const SectionContext = createContext<Feedback>({ saved: noop, denied: noop });

/** What a setting tells its section and its tab. */
export function useSettingFeedback(): Feedback {
  return useContext(SectionContext);
}

/**
 * The settings of a tab (SCRUM-91), with its one message for an expired
 * session; the message leaves at the next successful save.
 */
export function SettingsTab({ children, className }: { children: React.ReactNode; className?: string }) {
  const [expired, setExpired] = useState(false);
  const denied = useCallback(() => setExpired(true), []);
  const clear = useCallback(() => setExpired(false), []);
  return (
    <TabContext.Provider value={{ denied, clear }}>
      <div className={className}>
        {expired && (
          <p role="alert" data-testid="settings-session" className="rounded-xl border border-danger bg-surface px-4 py-3 text-sm font-semibold text-danger lg:col-span-2">
            {DENIED_TEXT}
          </p>
        )}
        {children}
      </div>
    </TabContext.Provider>
  );
}

/**
 * A titled card of settings (SCRUM-91). Its settings call `saved()`:
 * « Enregistré » shows by the title, read aloud, then fades.
 */
export function SettingsSection({
  title,
  hint,
  testId,
  children,
}: {
  title: string;
  hint: string;
  testId: string;
  children: React.ReactNode;
}) {
  const tab = useContext(TabContext);
  const id = useId();
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const saved = useCallback(() => {
    tab.clear();
    setSavedAt(Date.now());
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSavedAt(null), SAVED_MS);
  }, [tab]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <SectionContext.Provider value={{ saved, denied: tab.denied }}>
      <section
        aria-labelledby={id}
        data-testid={testId}
        className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4"
      >
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-3">
            <h3 id={id} className="text-lg font-bold">
              {title}
            </h3>
            {/* Always in the page, so screen readers hear it when it fills. */}
            <span role="status" data-testid={`${testId}-saved`} className="text-sm font-semibold text-success">
              {savedAt !== null && (
                <span key={savedAt} className="inline-flex items-center gap-1 motion-safe:animate-pop-in">
                  <span aria-hidden>✓</span> Enregistré
                </span>
              )}
            </span>
          </div>
          <p className="text-sm text-muted">{hint}</p>
        </div>
        {children}
      </section>
    </SectionContext.Provider>
  );
}

/** A setting's own error, in red under it, saying what to do. */
export function SettingError({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {text}
    </p>
  );
}
