import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { CONNECTION_PORT } from "@shared/connection";
import { z } from "zod";
import { HIGHEST_CONNECTION_PORT, isConnectionPort } from "./userDataDir";

/**
 * The port a first mate listens on for its paired devices
 * (docs/first-mates-on-one-computer.md, "Its port"). Paired devices keep
 * `host:port`, so the port is saved in the first mate's own folder and read
 * at every later start: the unnamed first mate keeps `CONNECTION_PORT` until
 * it is asked for another, and a named one takes the lowest free port above
 * it that no other named first mate saved, at its first start.
 */

/** The file in a first mate's folder that holds its port. */
export const CONNECTION_PORT_FILE = "connection-port.json";

/** The first port a named first mate may take, the one above the unnamed first mate's. */
export const FIRST_NAMED_PORT = CONNECTION_PORT + 1;

const SavedPortSchema = z.object({ port: z.number().int() });

/** The port saved in a first mate's folder, or undefined with none, or one unreadable. */
export function savedConnectionPort(dataDir: string): number | undefined {
  try {
    const parsed = SavedPortSchema.safeParse(
      JSON.parse(readFileSync(join(dataDir, CONNECTION_PORT_FILE), "utf8")),
    );
    return parsed.success && isConnectionPort(parsed.data.port) ? parsed.data.port : undefined;
  } catch {
    return undefined;
  }
}

/** Saves a first mate's port whole: written beside the file, then put in its place. */
export function saveConnectionPort(dataDir: string, port: number): void {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = join(dataDir, CONNECTION_PORT_FILE);
  const pending = `${path}.pending`;
  writeFileSync(pending, `${JSON.stringify({ port })}\n`, { mode: 0o600 });
  renameSync(pending, path);
}

/** Whether a program here can listen on `port` right now. */
export function canListenOn(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "0.0.0.0", exclusive: true }, () =>
      server.close(() => resolve(true)),
    );
  });
}

export type ConnectionPortChoice = {
  port: number;
  /** The port saved before, when the start asked for another one. */
  changedFrom?: number;
};

/**
 * The port this start listens on: the one asked for (`--connection-port`,
 * or `INFINITARY_CONNECTION_PORT` in a run from source), saved when it
 * differs from the saved one; else the saved one; else, for the unnamed
 * first mate, `CONNECTION_PORT`, saving nothing, so its folder stays as it
 * was; else, for a named first mate, the lowest port from `FIRST_NAMED_PORT`
 * that no other named first mate in `siblingsDir` saved and that is free
 * now, saved at once.
 */
export async function chooseConnectionPort(input: {
  dataDir: string;
  asked?: number;
  /** The folder holding every named first mate's folder; absent for the unnamed first mate. */
  siblingsDir?: string;
  canListen?: (port: number) => Promise<boolean>;
}): Promise<ConnectionPortChoice> {
  const saved = savedConnectionPort(input.dataDir);
  if (input.asked !== undefined) {
    if (input.asked === saved) return { port: saved };
    saveConnectionPort(input.dataDir, input.asked);
    return { port: input.asked, ...(saved !== undefined ? { changedFrom: saved } : {}) };
  }
  if (saved !== undefined) return { port: saved };
  if (!input.siblingsDir) return { port: CONNECTION_PORT };
  const taken = new Set(siblingPorts(input.siblingsDir, input.dataDir));
  const canListen = input.canListen ?? canListenOn;
  for (let port = FIRST_NAMED_PORT; port <= HIGHEST_CONNECTION_PORT; port += 1) {
    if (taken.has(port) || !(await canListen(port))) continue;
    saveConnectionPort(input.dataDir, port);
    return { port };
  }
  throw new Error("no port is free for this first mate; start it with --connection-port=<port>");
}

/** The ports the other named first mates beside `dataDir` saved. */
function siblingPorts(siblingsDir: string, dataDir: string): number[] {
  if (!existsSync(siblingsDir)) return [];
  let names: string[];
  try {
    names = readdirSync(siblingsDir);
  } catch {
    return [];
  }
  return names
    .map((name) => join(siblingsDir, name))
    .filter((dir) => dir !== dataDir)
    .flatMap((dir) => savedConnectionPort(dir) ?? []);
}

/** The folder of every named first mate beside this one. */
export function siblingsDirOf(dataDir: string): string {
  return dirname(dataDir);
}

/**
 * What a start prints when it was asked for a port other than the saved one
 * (`ConnectionPortChoice.changedFrom`): paired computers keep the old port,
 * so it says how each finds the first mate again.
 */
export function portChangedWords(choice: ConnectionPortChoice): string | null {
  if (choice.changedFrom === undefined) return null;
  // i18n-exempt: a command line's own words, in English as every command's are (docs/run.md); a window start prints it to its terminal alone
  return `This first mate now listens on port ${choice.port}, not ${choice.changedFrom}: a paired computer on the same network finds it again by itself, and any other joins again with a new link.`;
}
