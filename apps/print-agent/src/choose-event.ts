import { createClient } from "@supabase/supabase-js";
import { readFile, writeFile } from "fs/promises";
import { createInterface } from "readline/promises";

/**
 * Which event this computer prints (SCRUM-76), asked when start.sh launches
 * the agent: a numbered list of the open events, Enter keeps the one offered.
 * The answer goes to a file start.sh reads; .env is never rewritten. Only an
 * event's name, date and short code are shown: no photo, no guest data.
 */

export interface EventChoice {
  id: string;
  name: string;
  eventDate: string | null;
  shortCode: string;
}

/** An event found by its short code, open or not. */
export interface CodeMatch extends EventChoice {
  open: boolean;
}

export interface ChooserDeps {
  /** Open events, newest first; throws when the network is down. */
  listOpen: () => Promise<EventChoice[]>;
  /** Events with this short code (upper case), whatever their state. */
  findByCode: (code: string) => Promise<CodeMatch[]>;
  /** null: no terminal to ask in (Enter is assumed). */
  ask: ((question: string) => Promise<string>) | null;
  say: (line: string) => void;
}

export type Outcome = { kind: "chosen"; event: EventChoice } | { kind: "stop"; message: string };

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export function dateText(date: string | null): string {
  if (!date) return "sans date";
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function lineFor(event: EventChoice, index: number, offered: boolean): string {
  const mark = offered ? "  ← proposé" : "";
  return `  ${String(index + 1).padStart(2)}. ${event.name} · ${dateText(event.eventDate)} · ${event.shortCode}${mark}`;
}

/** The answer to the question: a number in the list, or Enter for the offer. */
export function readAnswer(answer: string, events: EventChoice[], offered: number | null): EventChoice | null {
  const text = answer.trim();
  if (text === "") return offered === null ? null : events[offered];
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= events.length ? events[n - 1] : null;
}

/** The event offered by Enter: the last one printed here, else .env's. */
export function offeredIndex(events: EventChoice[], last: string | null, fromEnv: string | null): number | null {
  for (const id of [last, fromEnv]) {
    const i = id ? events.findIndex((e) => e.id === id) : -1;
    if (i >= 0) return i;
  }
  return events.length === 1 ? 0 : null;
}

export async function chooseEvent(
  deps: ChooserDeps,
  options: { code: string | null; last: { id: string; name: string } | null; fromEnv: string | null }
): Promise<Outcome> {
  const { say } = deps;

  if (options.code) {
    const code = options.code.trim().toUpperCase();
    let matches: CodeMatch[];
    try {
      matches = await deps.findByCode(code);
    } catch {
      return { kind: "stop", message: "Pas de connexion à The Spot : vérifiez le Wi-Fi ou le partage de connexion, puis relancez." };
    }
    const open = matches.find((m) => m.open);
    if (open) return { kind: "chosen", event: { id: open.id, name: open.name, eventDate: open.eventDate, shortCode: open.shortCode } };
    if (matches.length > 0) {
      return { kind: "stop", message: `L'événement « ${matches[0].name} » (${code}) est fermé : rouvrez-le dans l'admin, ou choisissez-en un autre.` };
    }
    return { kind: "stop", message: `Aucun événement n'a le code ${code}. Vérifiez le code court dans l'admin.` };
  }

  let events: EventChoice[];
  try {
    events = await deps.listOpen();
  } catch {
    const offline = "Pas de connexion à The Spot : vérifiez le Wi-Fi ou le partage de connexion, puis relancez.";
    const last = options.last;
    if (!last) return { kind: "stop", message: offline };
    // The agent waits for the network on its own: printing the last event is safe.
    say("Pas de connexion à The Spot pour l'instant.");
    const keep = deps.ask ? await deps.ask(`Garder le dernier événement, « ${last.name} » ? (O/n) `) : "";
    if (/^(o|oui|y|yes)?$/i.test(keep.trim())) {
      return { kind: "chosen", event: { id: last.id, name: last.name, eventDate: null, shortCode: "" } };
    }
    return { kind: "stop", message: offline };
  }
  if (events.length === 0) {
    return { kind: "stop", message: "Aucun événement ouvert : ouvrez-en un dans l'admin, puis relancez." };
  }

  const offered = offeredIndex(events, options.last?.id ?? null, options.fromEnv);
  say("");
  say("Quel événement imprimer sur cet ordinateur ?");
  events.forEach((event, i) => say(lineFor(event, i, i === offered)));
  say("");

  if (!deps.ask) {
    if (offered === null) {
      return { kind: "stop", message: "Aucun événement proposé : relancez dans un Terminal pour choisir, ou passez son code court (start.sh CODE)." };
    }
    return { kind: "chosen", event: events[offered] };
  }

  const question = offered === null ? "Numéro de l'événement : " : "Numéro de l'événement (Entrée : celui proposé) : ";
  for (;;) {
    const chosen = readAnswer(await deps.ask(question), events, offered);
    if (chosen) return { kind: "chosen", event: chosen };
    say(`Tapez un numéro entre 1 et ${events.length}.`);
  }
}

type Row = { id: string; name: string; event_date: string | null; short_code: string; status: string; purge_started_at: string | null };
const toChoice = (row: Row): EventChoice => ({ id: row.id, name: row.name, eventDate: row.event_date, shortCode: row.short_code });

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const outAt = args.indexOf("--out");
  const out = outAt >= 0 ? args[outAt + 1] : null;
  const code = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--out") ?? null;
  const lastFile = ".last-event";
  const say = (line: string) => process.stdout.write(`${line}\n`);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!out || !url || !key) {
    say("Réglages de l'agent incomplets : copier .env.example vers .env et le remplir.");
    return 1;
  }

  const client = createClient(url, key, { auth: { persistSession: false } });
  const columns = "id, name, event_date, short_code, status, purge_started_at";
  const rl = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const [lastId, lastName] = (await readFile(lastFile, "utf8").catch(() => "")).split("\n").map((l) => l.trim());
  const last = lastId ? { id: lastId, name: lastName || "dernier événement" } : null;

  try {
    const outcome = await chooseEvent(
      {
        async listOpen() {
          const { data, error } = await client
            .from("events")
            .select(columns)
            .eq("status", "open")
            .is("purge_started_at", null)
            .order("event_date", { ascending: false, nullsFirst: false })
            .order("created_at", { ascending: false });
          if (error) throw error;
          return (data as Row[]).map(toChoice);
        },
        async findByCode(c) {
          const { data, error } = await client.from("events").select(columns).eq("short_code", c);
          if (error) throw error;
          return (data as Row[]).map((row) => ({ ...toChoice(row), open: row.status === "open" && !row.purge_started_at }));
        },
        ask: rl ? (q) => rl.question(q) : null,
        say,
      },
      { code, last, fromEnv: process.env.EVENT_ID?.trim() || null }
    );
    if (outcome.kind === "stop") {
      say(outcome.message);
      return 1;
    }
    await writeFile(out, `${outcome.event.id}\n${outcome.event.name}\n`);
    await writeFile(lastFile, `${outcome.event.id}\n${outcome.event.name}\n`);
    say(`Événement imprimé : « ${outcome.event.name} ».`);
    return 0;
  } finally {
    rl?.close();
  }
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    () => {
      process.stdout.write("Le choix de l'événement a échoué. Relancez.\n");
      process.exit(1);
    }
  );
}
