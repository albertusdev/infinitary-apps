import { describe, expect, it } from "vitest";
import { linkCommand } from "./linkCommand";
import { runCommand } from "./runCommand";
import { statusCommand } from "./runStatus";
import {
  chooseUserDataDir,
  folderSpellingFor,
  isFirstMateName,
  readStartSwitches,
  refusedStartSwitches,
  runFlavor,
  START_SWITCHES_USAGE,
  sourceRunIsolated,
  switchValues,
  type UserDataInput,
} from "./userDataDir";

const appData = "/Users/someone/Library/Application Support";

function input(overrides: Partial<UserDataInput> = {}): UserDataInput {
  return {
    packaged: false,
    env: {},
    hasUserDataDirSwitch: false,
    appData,
    readAppPackageJson: () => {
      throw new Error("an unpackaged run never reads the app's package.json");
    },
    ...overrides,
  };
}

const releasePackageJson = () => JSON.stringify({ name: "infinitary", version: "0.1.1" });
const devBundlePackageJson = () =>
  JSON.stringify({ name: "infinitary", version: "0.1.1", infinitaryBuildFlavor: "dev" });

describe("chooseUserDataDir", () => {
  // The captain's ask on INF-5635's plan: pnpm dev opens the person's own saved data.
  it("opens the person's own folder, the release's, on an unpackaged run", () => {
    expect(chooseUserDataDir(input())).toEqual({
      kind: "flavor",
      flavor: "release",
      dir: `${appData}/infinitary`,
    });
  });

  it("opens the dev folder in the local dev bundle", () => {
    expect(
      chooseUserDataDir(input({ packaged: true, readAppPackageJson: devBundlePackageJson })),
    ).toEqual({ kind: "flavor", flavor: "dev", dir: `${appData}/infinitary-dev` });
    // Stamped under Firstmate 3000's older key, it is still the dev bundle.
    const older = () =>
      JSON.stringify({ name: "firstmate-3000", version: "0.1.1", fm3000BuildFlavor: "dev" });
    expect(chooseUserDataDir(input({ packaged: true, readAppPackageJson: older }))).toMatchObject({
      flavor: "dev",
    });
  });

  it("opens the release's own folder, Infinitary's", () => {
    expect(
      chooseUserDataDir(input({ packaged: true, readAppPackageJson: releasePackageJson })),
    ).toEqual({ kind: "flavor", flavor: "release", dir: `${appData}/infinitary` });
  });

  it("reads an unreadable or foreign package.json as the release", () => {
    for (const readAppPackageJson of [
      () => {
        throw new Error("ENOENT");
      },
      () => "not json",
      () => JSON.stringify({ infinitaryBuildFlavor: "something-else" }),
    ]) {
      expect(chooseUserDataDir(input({ packaged: true, readAppPackageJson }))).toMatchObject({
        flavor: "release",
        dir: `${appData}/infinitary`,
      });
    }
  });

  it("lets INFINITARY_USER_DATA_DIR win on an unpackaged run", () => {
    expect(
      chooseUserDataDir(
        input({ env: { INFINITARY_USER_DATA_DIR: " /tmp/e2e " }, hasUserDataDirSwitch: true }),
      ),
    ).toEqual({ kind: "isolated", dir: "/tmp/e2e" });
  });

  it("never takes a packaged build's data dir from the environment", () => {
    expect(
      chooseUserDataDir(
        input({
          packaged: true,
          env: { FM3000_USER_DATA_DIR: "/tmp/e2e" },
          readAppPackageJson: releasePackageJson,
        }),
      ),
    ).toMatchObject({ kind: "flavor", flavor: "release" });
  });

  it("leaves Chromium's --user-data-dir in charge", () => {
    expect(
      chooseUserDataDir(
        input({
          packaged: true,
          hasUserDataDirSwitch: true,
          readAppPackageJson: releasePackageJson,
        }),
      ),
    ).toEqual({ kind: "switch" });
  });

  it("opens Firstmate 3000's own folder when a run from source stands in its spelling", () => {
    const spelling = folderSpellingFor({ packaged: false, env: { FM3000_FOLDER_SPELLING: "fm" } });
    expect(chooseUserDataDir(input({ spelling }))).toEqual({
      kind: "flavor",
      flavor: "release",
      dir: `${appData}/firstmate-3000`,
    });
  });

  it("never lets a packaged build stand in another spelling's folders", () => {
    expect(folderSpellingFor({ packaged: true, env: { INFINITARY_FOLDER_SPELLING: "fm" } })).toBe(
      "inf",
    );
    expect(folderSpellingFor({ packaged: false, env: { FM3000_FOLDER_SPELLING: "x" } })).toBe(
      "inf",
    );
  });
});

describe("runFlavor", () => {
  const unreadable = () => {
    throw new Error("an unpackaged run never reads the app's package.json");
  };

  // The work folder and the background's label follow the same flavor as the
  // window's folder, so pnpm dev's work is the installed app's, and a test's
  // isolated run never takes the installed app's background label.
  it("gives a run from source the release's folders unless something isolates it", () => {
    expect(runFlavor({ packaged: false, readAppPackageJson: unreadable, isolated: false })).toBe(
      "release",
    );
    expect(runFlavor({ packaged: false, readAppPackageJson: unreadable, isolated: true })).toBe(
      "dev",
    );
  });

  it("keeps a packaged build's own flavor, isolated or not", () => {
    for (const isolated of [false, true]) {
      expect(
        runFlavor({ packaged: true, readAppPackageJson: devBundlePackageJson, isolated }),
      ).toBe("dev");
      expect(runFlavor({ packaged: true, readAppPackageJson: releasePackageJson, isolated })).toBe(
        "release",
      );
    }
  });
});

// The review of piece 1 (F3): every name a run derives from its flavor - its
// run label, its standby lock, the folder it looks for on another computer -
// reads one isolation rule, so pnpm dev on the person's data never names the
// development folders while a test's isolated run never names the installed app's.
describe("sourceRunIsolated", () => {
  it("reads a plain pnpm dev as not isolated", () => {
    expect(sourceRunIsolated({ env: {}, hasUserDataDirSwitch: false })).toBe(false);
  });

  it("reads a named data folder, work folder, switch or test folder as isolated", () => {
    for (const env of [
      { INFINITARY_USER_DATA_DIR: "/tmp/scratch" },
      { INFINITARY_HELPER_DATA_DIR: "/tmp/work" },
    ])
      expect(sourceRunIsolated({ env, hasUserDataDirSwitch: false })).toBe(true);
    expect(sourceRunIsolated({ env: {}, hasUserDataDirSwitch: true })).toBe(true);
    expect(
      sourceRunIsolated({ env: {}, hasUserDataDirSwitch: false, isolatedUserData: "/tmp/scratch" }),
    ).toBe(true);
  });

  it("reads a blank setting as not set", () => {
    expect(
      sourceRunIsolated({ env: { INFINITARY_USER_DATA_DIR: "  " }, hasUserDataDirSwitch: false }),
    ).toBe(false);
  });
});

// Outside request #853: a personal and a work first mate side by side on one computer.
describe("a named first mate", () => {
  it("opens a folder of its own under the flavor's parent, beside the flavor's own folder", () => {
    expect(
      chooseUserDataDir(
        input({ packaged: true, readAppPackageJson: releasePackageJson, firstMate: "work" }),
      ),
    ).toEqual({
      kind: "home",
      name: "work",
      flavor: "release",
      dir: `${appData}/infinitary-homes/work`,
    });
    expect(
      chooseUserDataDir(
        input({ packaged: true, readAppPackageJson: devBundlePackageJson, firstMate: "work" }),
      ),
    ).toEqual({
      kind: "home",
      name: "work",
      flavor: "dev",
      dir: `${appData}/infinitary-dev-homes/work`,
    });
    // A run from source on the person's own folders keeps the release's names, as pnpm dev does.
    expect(chooseUserDataDir(input({ firstMate: "personal-2" }))).toMatchObject({
      kind: "home",
      flavor: "release",
      dir: `${appData}/infinitary-homes/personal-2`,
    });
  });

  it("keeps the folders already named first", () => {
    expect(
      chooseUserDataDir(
        input({ env: { INFINITARY_USER_DATA_DIR: "/tmp/e2e" }, firstMate: "work" }),
      ),
    ).toEqual({ kind: "isolated", dir: "/tmp/e2e" });
    expect(chooseUserDataDir(input({ hasUserDataDirSwitch: true, firstMate: "work" }))).toEqual({
      kind: "switch",
    });
  });

  it("takes only short lowercase names a folder, Keychain and Bonjour all keep", () => {
    for (const name of ["work", "a", "0", "personal-2", "a".repeat(32)])
      expect(isFirstMateName(name), name).toBe(true);
    for (const name of [
      "",
      "Work",
      "-work",
      "work-",
      "wo rk",
      "wo/rk",
      "..",
      "a".repeat(33),
      "wörk",
    ])
      expect(isFirstMateName(name), name).toBe(false);
  });
});

describe("the switches a start names a first mate with", () => {
  const exe = "/Applications/Infinitary.app/Contents/MacOS/Infinitary";

  it("reads Chromium's way of writing a switch, and stops at --", () => {
    expect(switchValues([exe, "--first-mate=work", "run"], "first-mate")).toEqual(["work"]);
    expect(switchValues([exe, "--first-mate", "run"], "first-mate")).toEqual([""]);
    expect(switchValues([exe, "--first-mates=work"], "first-mate")).toEqual([]);
    expect(switchValues([exe, "--", "--first-mate=work"], "first-mate")).toEqual([]);
  });

  it("reads the name and port from the switches in every build", () => {
    for (const packaged of [true, false])
      expect(
        readStartSwitches({
          argv: [exe, "--first-mate=work", "--connection-port=47700", "run"],
          env: {},
          packaged,
        }),
      ).toEqual({ ok: true, firstMate: "work", connectionPort: 47700 });
    expect(readStartSwitches({ argv: [exe], env: {}, packaged: true })).toEqual({ ok: true });
  });

  it("reads them from the environment only in a run from source, the switch winning", () => {
    const env = { INFINITARY_FIRST_MATE: "work", INFINITARY_CONNECTION_PORT: "47701" };
    expect(readStartSwitches({ argv: [exe], env, packaged: false })).toEqual({
      ok: true,
      firstMate: "work",
      connectionPort: 47701,
    });
    expect(readStartSwitches({ argv: [exe], env, packaged: true })).toEqual({ ok: true });
    expect(
      readStartSwitches({ argv: [exe, "--first-mate=home-2"], env, packaged: false }),
    ).toMatchObject({ ok: true, firstMate: "home-2" });
  });

  it("refuses a name or port that is not one, or a switch given twice", () => {
    for (const argv of [
      [exe, "--first-mate"],
      [exe, "--first-mate=Work"],
      [exe, "--first-mate=a/b"],
      [exe, "--connection-port=80"],
      [exe, "--connection-port=65536"],
      [exe, "--connection-port=47 624"],
      [exe, "--connection-port=4762x"],
      [exe, "--first-mate=a", "--first-mate=b"],
      [exe, "--connection-port=47624", "--connection-port=47625"],
    ])
      expect(readStartSwitches({ argv, env: {}, packaged: true }), argv.join(" ")).toMatchObject({
        ok: false,
      });
  });

  it("refuses a first mate beside a data folder already named, rather than ignoring either", () => {
    expect(
      readStartSwitches({
        argv: [exe, "--first-mate=work", "--user-data-dir=/tmp/x"],
        env: {},
        packaged: true,
      }),
    ).toMatchObject({ ok: false, reason: expect.stringContaining("--user-data-dir") });
    expect(
      readStartSwitches({
        argv: [exe, "--first-mate=work"],
        env: { INFINITARY_USER_DATA_DIR: "/tmp/e2e" },
        packaged: false,
      }),
    ).toMatchObject({ ok: false, reason: expect.stringContaining("INFINITARY_USER_DATA_DIR") });
    // A port alone beside a named folder is no clash: the folder keeps it.
    expect(
      readStartSwitches({
        argv: [exe, "--connection-port=47624", "--user-data-dir=/tmp/x"],
        env: {},
        packaged: true,
      }),
    ).toEqual({ ok: true, connectionPort: 47624 });
  });
});

describe("the commands a named first mate starts", () => {
  const exe = "/Applications/Infinitary.app/Contents/MacOS/Infinitary";
  const words = (...rest: string[]) => [exe, ...rest];

  it("starts the window, run, status, link and reset with a first mate and port", () => {
    expect(
      refusedStartSwitches({
        argv: words("--first-mate=work", "--connection-port=47624", "run"),
        env: {},
        packaged: true,
        command: null,
      }),
    ).toBeNull();
    // The words after the switches are read as before.
    expect(runCommand(words("--first-mate=work", "--connection-port=47624", "run"), false)).toEqual(
      [],
    );
    expect(statusCommand(words("--first-mate=work", "status", "--json"), false)).toEqual([
      "--json",
    ]);
    expect(linkCommand(words("--first-mate=work", "link", "--phone"), false)).toEqual(["--phone"]);
  });

  it("refuses them for the work mode and start at boot, which set things up outside its folder", () => {
    for (const command of ["work", "start-at-boot"] as const) {
      for (const argv of [
        words("--first-mate=work", command),
        words("--connection-port=47624", command),
      ]) {
        const refused = refusedStartSwitches({ argv, env: {}, packaged: true, command });
        expect(refused?.[0]).toContain(command);
        expect(refused).toEqual(expect.arrayContaining([...START_SWITCHES_USAGE]));
      }
      expect(refusedStartSwitches({ argv: words(command), env: {}, packaged: true, command })).toBe(
        null,
      );
    }
  });

  it("refuses a name it cannot use whatever the command, with the usage", () => {
    expect(
      refusedStartSwitches({
        argv: words("--first-mate=Work"),
        env: {},
        packaged: true,
        command: null,
      }),
    ).toEqual([expect.stringContaining('"Work"'), ...START_SWITCHES_USAGE]);
  });
});
