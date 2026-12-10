import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { CONNECTION_PORT } from "@shared/connection";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, listening } from "../../tests/helpers/bootedCore";
import { claimedPort } from "../../tests/helpers/claimedPort";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { startConnection } from "../core/connection/connection";
import { type Core, startCore } from "../core/index";
import { catalogRefreshesSettled } from "../core/pi/modelRuntime";
import { chooseConnectionPort, savedConnectionPort, siblingsDirOf } from "./connectionPort";
import { chooseUserDataDir, type UserDataChoice } from "./userDataDir";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../core/utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

/**
 * Outside request #853: a personal and a work first mate on one computer, run
 * side by side (docs/first-mates-on-one-computer.md). Both are chosen as a
 * packaged build chooses them, under one scratch application-data folder,
 * each with a port of its own; both cores boot at once, both listen at once,
 * and nothing one keeps - its record, standing directions, projects,
 * accounts, settings, device key - reaches the other.
 */

type FirstMate = {
  label: string;
  choice: Extract<UserDataChoice, { kind: "flavor" | "home" }>;
  port: number;
  core: Core;
  connection: ReturnType<typeof startConnection>;
  /** Words this first mate wrote, which the other's folder must never hold. */
  marks: string[];
};

const releasePackageJson = () => JSON.stringify({ name: "infinitary", version: "9.9.9" });

describe("two first mates on one computer", () => {
  let appData: string;
  let disposed = false;
  const mates: FirstMate[] = [];
  const repos: string[] = [];

  const choose = (firstMate?: string) => {
    const choice = chooseUserDataDir({
      packaged: true,
      env: {},
      hasUserDataDirSwitch: false,
      appData,
      readAppPackageJson: releasePackageJson,
      ...(firstMate ? { firstMate } : {}),
    });
    if (choice.kind !== "flavor" && choice.kind !== "home") throw new Error(choice.kind);
    return choice;
  };

  const boot = async (label: string, choice: FirstMate["choice"]): Promise<FirstMate> => {
    // A port this test claimed, asked for as `--connection-port` asks: the
    // real default would be a port another program here may hold.
    const asked = await claimedPort();
    const { port } = await chooseConnectionPort({
      dataDir: choice.dir,
      asked,
      ...(choice.kind === "home" ? { siblingsDir: siblingsDirOf(choice.dir) } : {}),
    });
    const shell = fakeHost(choice.dir);
    const core = await startCore({
      ...shell.host,
      app: {
        ...shell.host.app,
        connectionPort: port,
        ...(choice.kind === "home" ? { firstMateName: choice.name } : {}),
      },
    });
    const connection = startConnection({
      dispatch: core.dispatch,
      events: core.events,
      devices: core.services.devices,
      port: core.services.devices.port,
    });
    return { label, choice, port, core, connection, marks: [] };
  };

  beforeAll(async () => {
    appData = scratchDir("infinitary-homes-app-data-");
    process.env.PI_OFFLINE = "1";
    const [personal, work] = await Promise.all([
      boot("personal", choose()),
      boot("work", choose("work")),
    ]);
    if (!personal || !work) throw new Error("a first mate did not boot");
    mates.push(personal, work);
  }, 120_000);

  afterAll(async () => {
    for (const mate of mates) {
      await mate.connection.close();
      if (!disposed) await mate.core.dispose();
      await mate.core.services.workspace.poolSettled();
      await mate.core.services.workspace.deletionsSettled();
    }
    await catalogRefreshesSettled();
    rmSync(appData, { recursive: true, force: true });
    for (const repo of repos) rmSync(repo, { recursive: true, force: true });
  });

  const pair = (): [FirstMate, FirstMate] => {
    const [personal, work] = mates;
    if (!personal || !work) throw new Error("both first mates boot first");
    return [personal, work];
  };

  it("keeps each in a folder of its own, the person's own where it always was", () => {
    const [personal, work] = pair();
    expect(personal.choice).toEqual({
      kind: "flavor",
      flavor: "release",
      dir: join(appData, "infinitary"),
    });
    expect(work.choice).toEqual({
      kind: "home",
      name: "work",
      flavor: "release",
      dir: join(appData, "infinitary-homes", "work"),
    });
    for (const [one, other] of [
      [personal, work],
      [work, personal],
    ] as const)
      expect(relative(one.choice.dir, other.choice.dir).startsWith("..")).toBe(true);
    expect(savedConnectionPort(work.choice.dir)).toBe(work.port);
  });

  it("listens at once, each at its own port, with a device key of its own", async () => {
    const [personal, work] = pair();
    expect(personal.port).not.toBe(work.port);
    for (const mate of [personal, work]) {
      expect(mate.core.services.devices.port).toBe(mate.port);
      expect(mate.port).not.toBe(CONNECTION_PORT);
      const { link } = await mate.core.dispatch("inf:devices:invite", [
        { kind: "mac", at: `127.0.0.1:${mate.port}` },
      ]);
      expect(link).toContain(encodeURIComponent(`127.0.0.1:${mate.port}`));
    }
    await Promise.all([personal.connection.settled(), work.connection.settled()]);
    expect(personal.connection.listening()).toEqual([`127.0.0.1:${personal.port}`]);
    expect(work.connection.listening()).toEqual([`127.0.0.1:${work.port}`]);
    expect(await listening(personal.port)).toBe(true);
    expect(await listening(work.port)).toBe(true);
    expect(personal.core.services.devices.identity().pin).not.toBe(
      work.core.services.devices.identity().pin,
    );
  });

  it("keeps standing directions, projects, accounts and settings apart, both ways", async () => {
    const [personal, work] = pair();
    const written = new Map<FirstMate, { direction: string; repo: string; account: string }>();
    for (const mate of [personal, work]) {
      const direction = `Keep the ${mate.label} invoices in euros, marked ${mate.label}-direction.`;
      const set = await mate.core.dispatch("inf:knowledge:direction:set", [
        { op: "add", text: direction, scope: "captain", reason: "test" },
      ]);
      const folder = scratchDir(`infinitary-homes-${mate.label}-repo-`);
      repos.push(folder);
      execFileSync("git", ["init", "--quiet", folder]);
      writeFileSync(join(folder, "README.md"), `${mate.label}\n`);
      const { repo } = await mate.core.dispatch("inf:repos:setup", [
        { kind: "adopt", path: folder },
      ]);
      const account = await mate.core.services.vault.add("xai", "api_key", {
        prompt: async () => `disposable-${mate.label}-key`,
        notify: () => {},
        openExternal: async () => {},
      });
      written.set(mate, { direction: set.direction.id, repo: repo.id, account: account.id });
      mate.marks.push(`${mate.label}-direction`, folder);
    }
    await work.core.dispatch("inf:settings:summary-point:set", [200_000]);

    for (const [one, other] of [
      [personal, work],
      [work, personal],
    ] as const) {
      const own = written.get(one);
      const theirs = written.get(other);
      if (!own || !theirs) throw new Error("both first mates wrote");
      const directions = await one.core.dispatch("inf:knowledge:directions", []);
      const texts = JSON.stringify(directions);
      expect(texts).toContain(`${one.label}-direction`);
      expect(texts).not.toContain(`${other.label}-direction`);
      const repoIds = (await one.core.dispatch("inf:repos:list", [])).map((entry) => entry.id);
      expect(repoIds).toContain(own.repo);
      expect(repoIds).not.toContain(theirs.repo);
      const accountIds = one.core.services.vault.list().map((account) => account.id);
      expect(accountIds).toContain(own.account);
      expect(accountIds).not.toContain(theirs.account);
    }
    expect((await work.core.dispatch("inf:settings:summary-point:get", [])).point).toBe(200_000);
    expect((await personal.core.dispatch("inf:settings:summary-point:get", [])).point).toBe(
      "automatic",
    );
  });

  it("leaves nothing one wrote in the other's folder", async () => {
    const [personal, work] = pair();
    // What each wrote has landed on disk, record included.
    await Promise.all([personal.core.dispose(), work.core.dispose()]);
    disposed = true;
    for (const [one, other] of [
      [personal, work],
      [work, personal],
    ] as const) {
      const files = filesUnder(other.choice.dir);
      expect(files.length).toBeGreaterThan(0);
      for (const mark of one.marks)
        for (const file of files)
          expect(readFileSync(file).includes(mark), `${mark} in ${file}`).toBe(false);
    }
  });
});

/**
 * Every file under `dir`, following no link, but key material: a device's
 * key and certificate hold no words a first mate wrote, and are never read.
 */
function filesUnder(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(path));
    else if (entry.isFile() && !KEY_MATERIAL.test(entry.name)) found.push(path);
  }
  return found;
}

const KEY_MATERIAL = /\.(pem|key)$/;
