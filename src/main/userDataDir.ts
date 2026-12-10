import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OWN_IDENTITY, readSpellings, type Spelling } from "@shared/codeNames";
import { settingFrom } from "@shared/envSettings";
import {
  BUILD_FLAVOR_KEY,
  type BuildFlavor,
  homeFolderOf,
  OLDER_BUILD_FLAVOR_KEY,
  userDataFolderOf,
} from "@shared/userDataFolders";

/**
 * Which userData directory this process opens (src/shared/userDataFolders.ts
 * names the folders). Decided once, at the top of main, before the
 * single-instance lock or any path helper reads userData.
 */
export type UserDataChoice =
  /** `INFINITARY_USER_DATA_DIR` on an unpackaged run: e2e and throwaway dev state. */
  | { kind: "isolated"; dir: string }
  /**
   * Chromium's `--user-data-dir` already set userData (the release launch
   * gate boots into a throwaway profile this way); it is left alone.
   */
  | { kind: "switch" }
  | { kind: "flavor"; flavor: BuildFlavor; dir: string }
  /**
   * A named first mate (`--first-mate=<name>`, docs/first-mates-on-one-computer.md):
   * a folder of its own under the flavor's `infinitary[-dev]-homes`, which
   * shares nothing with the flavor's own first mate and sets up nothing
   * outside it.
   */
  | { kind: "home"; name: string; flavor: BuildFlavor; dir: string };

export type UserDataInput = {
  packaged: boolean;
  env: Record<string, string | undefined>;
  hasUserDataDirSwitch: boolean;
  /** Electron's `appData` path. */
  appData: string;
  /** The app's own package.json, read only for a packaged build. */
  readAppPackageJson: () => string;
  /** Whose folders this run opens (`folderSpellingFor`); this build's own unless given. */
  spelling?: Spelling;
  /** A named first mate's name, already read and checked (`readStartSwitches`). */
  firstMate?: string;
};

export function chooseUserDataDir(input: UserDataInput): UserDataChoice {
  // Ignored in packaged builds: a release never takes its data dir from the
  // environment.
  const isolated = input.packaged ? undefined : settingFrom(input.env, "USER_DATA_DIR")?.trim();
  if (isolated) return { kind: "isolated", dir: isolated };
  if (input.hasUserDataDirSwitch) return { kind: "switch" };
  const flavor = runFlavor({ ...input, isolated: false });
  if (input.firstMate)
    return {
      kind: "home",
      name: input.firstMate,
      flavor,
      dir: join(input.appData, homeFolderOf(flavor, input.firstMate)),
    };
  const spelling = input.spelling ?? OWN_IDENTITY;
  return { kind: "flavor", flavor, dir: join(input.appData, userDataFolderOf(spelling, flavor)) };
}

/**
 * Whose data folders this run opens: this build's own identity's
 * (`OWN_IDENTITY`, `@shared/codeNames`). A development run may stand in Infinitary's with
 * `INFINITARY_FOLDER_SPELLING=inf`, so it opens `infinitary` and first moves
 * `firstmate-3000` into it: the one-time move, rehearsed on a throwaway
 * home (docs/saved-data-compatibility.md, "The one-time move"). A packaged
 * app ignores it.
 */
export function folderSpellingFor(input: {
  packaged: boolean;
  env: Record<string, string | undefined>;
}): Spelling {
  if (input.packaged) return OWN_IDENTITY;
  return (
    readSpellings([settingFrom(input.env, "FOLDER_SPELLING")?.trim() ?? ""])?.[0] ?? OWN_IDENTITY
  );
}

/**
 * The flavor whose folders and background labels a run uses
 * (src/shared/userDataFolders.ts): a packaged build's own, from its stamp;
 * a run from source with nothing isolating it (`pnpm dev`) the release's,
 * so it opens the person's own saved data, as the installed app does; and a
 * run from source that a test or an experiment isolated - its data folder or
 * its work folder named - the development flavor's, so its background never
 * takes the installed app's label.
 */
export function runFlavor(input: {
  packaged: boolean;
  readAppPackageJson: () => string;
  isolated: boolean;
}): BuildFlavor {
  if (input.packaged) return packagedFlavor(input.readAppPackageJson);
  return input.isolated ? "dev" : "release";
}

/**
 * Whether something isolates a run from source from the person's own
 * folders: its data folder named (`INFINITARY_USER_DATA_DIR`, Chromium's
 * `--user-data-dir`, or a folder a test handed the window) or its work folder
 * named (`INFINITARY_HELPER_DATA_DIR`). Every name a run derives from its
 * flavor - its folders, its background and run labels, its standby lock, the
 * folder it looks for on another computer - reads `runFlavor` with this.
 */
export function sourceRunIsolated(input: {
  env: Record<string, string | undefined>;
  hasUserDataDirSwitch: boolean;
  isolatedUserData?: string | undefined;
}): boolean {
  return (
    Boolean(settingFrom(input.env, "HELPER_DATA_DIR")?.trim()) ||
    Boolean(input.isolatedUserData) ||
    Boolean(settingFrom(input.env, "USER_DATA_DIR")?.trim()) ||
    input.hasUserDataDirSwitch
  );
}

/**
 * A packaged build is the release unless its package.json carries the dev
 * stamp. An unreadable or unparseable file reads as the release: the
 * installed app must keep opening the folder it always has.
 */
export function packagedFlavor(readAppPackageJson: () => string): BuildFlavor {
  try {
    const parsed: unknown = JSON.parse(readAppPackageJson());
    if (
      parsed &&
      typeof parsed === "object" &&
      [BUILD_FLAVOR_KEY, OLDER_BUILD_FLAVOR_KEY].some((key) => Reflect.get(parsed, key) === "dev")
    ) {
      return "dev";
    }
  } catch {}
  return "release";
}

export function readPackageJsonAt(appPath: string): () => string {
  return () => readFileSync(join(appPath, "package.json"), "utf8");
}

/** The switch that names a first mate of its own (docs/first-mates-on-one-computer.md). */
export const FIRST_MATE_SWITCH = "first-mate";
/** The switch that names the port a first mate listens on for paired devices. */
export const CONNECTION_PORT_SWITCH = "connection-port";

/**
 * A first mate's name: 1 to 32 of `a-z`, `0-9` and `-`, starting and ending
 * with a letter or digit. Lowercase only, since a Mac's and a Windows PC's
 * folders ignore case; the name also goes into Keychain and Bonjour names.
 */
const FIRST_MATE_NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

export function isFirstMateName(name: string): boolean {
  return FIRST_MATE_NAME.test(name);
}

/** The ports a first mate may listen on: any a program may take without an administrator. */
export const LOWEST_CONNECTION_PORT = 1024;
export const HIGHEST_CONNECTION_PORT = 65_535;

export function isConnectionPort(port: number): boolean {
  return (
    Number.isInteger(port) && port >= LOWEST_CONNECTION_PORT && port <= HIGHEST_CONNECTION_PORT
  );
}

/** What a start asked for beside its command word: a first mate's name and a port. */
export type StartSwitches = { firstMate?: string; connectionPort?: number };

export type StartSwitchesReading = ({ ok: true } & StartSwitches) | { ok: false; reason: string };

/**
 * What a start says of its switches in its terminal (`readStartSwitches`):
 * the usage, printed with a refusal and exit code 2, and each refusal's
 * reason.
 */
// i18n-exempt: a command line's own words, in English as every command's usage is (docs/run.md); the window shows none of them
const START_SWITCHES_WORDS = {
  usage: [
    "Usage: infinitary [--first-mate=<name>] [--connection-port=<port>] [run | status | link]",
    "--first-mate starts a first mate of its own, which shares nothing with your other first mates.",
    "A name is 1 to 32 lowercase letters, digits and dashes, starting and ending with a letter or digit.",
    `--connection-port is the port it listens on for paired devices, from ${LOWEST_CONNECTION_PORT} to ${HIGHEST_CONNECTION_PORT}; it is saved, so later starts need it no more.`,
  ],
  twice: (name: string) => `--${name} is given twice.`,
  notAName: (value: string) => `"${value}" is not a first mate's name.`,
  notAPort: (value: string) => `"${value}" is not a port a first mate can listen on.`,
  folderNamed: (by: string) =>
    `--${FIRST_MATE_SWITCH} cannot open a first mate beside a data folder already named by ${by}.`,
  setsUpOutside: (command: string) =>
    `${command} cannot be used with --${FIRST_MATE_SWITCH} or --${CONNECTION_PORT_SWITCH}: a first mate started this way sets up nothing outside its own folder.`,
} as const;

/** The usage printed with a refusal and exit code 2. */
export const START_SWITCHES_USAGE: readonly string[] = START_SWITCHES_WORDS.usage;

/** The exit code of a start whose switches are refused: a usage mistake. */
export const START_SWITCHES_EXIT = 2;

/**
 * Every value a switch was given in `argv`, Chromium's way: `--name=value`,
 * or `--name` alone as an empty value. Read in the whole command line, as
 * Chromium reads it, so the switch may stand before or after the entry.
 */
export function switchValues(argv: readonly string[], name: string): string[] {
  const values: string[] = [];
  for (const word of argv) {
    if (word === "--") break;
    if (word === `--${name}`) values.push("");
    else if (word.startsWith(`--${name}=`)) values.push(word.slice(name.length + 3));
  }
  return values;
}

/**
 * The first mate and port a start asks for (docs/first-mates-on-one-computer.md):
 * from the switches in every build, or, in a run from source only, from
 * `INFINITARY_FIRST_MATE` and `INFINITARY_CONNECTION_PORT`, since a release
 * never takes its data folder from the environment. Refused, with the
 * reason, when a name or port is not one, a switch is given twice, or a
 * first mate is named beside a folder already named
 * (`INFINITARY_USER_DATA_DIR` or Chromium's `--user-data-dir`), which would
 * otherwise silently win.
 */
export function readStartSwitches(input: {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  packaged: boolean;
}): StartSwitchesReading {
  const one = (name: string, setting: string): { value?: string } | { twice: true } => {
    const given = switchValues(input.argv, name);
    if (given.length > 1) return { twice: true };
    if (given.length === 1) return { value: given[0]?.trim() ?? "" };
    const fromEnv = input.packaged ? undefined : settingFrom(input.env, setting)?.trim();
    return fromEnv ? { value: fromEnv } : {};
  };
  const name = one(FIRST_MATE_SWITCH, "FIRST_MATE");
  if ("twice" in name) return { ok: false, reason: START_SWITCHES_WORDS.twice(FIRST_MATE_SWITCH) };
  const port = one(CONNECTION_PORT_SWITCH, "CONNECTION_PORT");
  if ("twice" in port)
    return { ok: false, reason: START_SWITCHES_WORDS.twice(CONNECTION_PORT_SWITCH) };
  const reading: StartSwitches = {};
  if (name.value !== undefined) {
    if (!isFirstMateName(name.value))
      return { ok: false, reason: START_SWITCHES_WORDS.notAName(name.value) };
    reading.firstMate = name.value;
  }
  if (port.value !== undefined) {
    const number = /^\d+$/.test(port.value) ? Number(port.value) : Number.NaN;
    if (!isConnectionPort(number))
      return { ok: false, reason: START_SWITCHES_WORDS.notAPort(port.value) };
    reading.connectionPort = number;
  }
  if (reading.firstMate) {
    const isolated = !input.packaged && Boolean(settingFrom(input.env, "USER_DATA_DIR")?.trim());
    const switched = switchValues(input.argv, "user-data-dir").length > 0;
    if (isolated || switched)
      return {
        ok: false,
        reason: START_SWITCHES_WORDS.folderNamed(
          switched ? "--user-data-dir" : "INFINITARY_USER_DATA_DIR",
        ),
      };
  }
  return { ok: true, ...reading };
}

/**
 * The lines a start ends with when its switches cannot be used
 * (`readStartSwitches`), or when it names a first mate or a port for a
 * command that sets something up outside the first mate's folder: the work
 * mode and start at boot, whose background labels are the flavor's and would
 * take the person's own first mate's place. Null when the start goes on.
 */
export function refusedStartSwitches(input: {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  packaged: boolean;
  command: "work" | "start-at-boot" | null;
}): string[] | null {
  const reading = readStartSwitches(input);
  if (!reading.ok) return [reading.reason, ...START_SWITCHES_USAGE];
  if (input.command && (reading.firstMate || reading.connectionPort !== undefined))
    return [START_SWITCHES_WORDS.setsUpOutside(input.command), ...START_SWITCHES_USAGE];
  return null;
}
