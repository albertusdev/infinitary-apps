import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { CONNECTION_PORT } from "@shared/connection";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import {
  CONNECTION_PORT_FILE,
  canListenOn,
  chooseConnectionPort,
  FIRST_NAMED_PORT,
  portChangedWords,
  saveConnectionPort,
  savedConnectionPort,
} from "./connectionPort";

/** Outside request #853: each first mate on one computer listens on a port of its own. */

const always = async () => true;

function homes(): { parent: string; dir: (name: string) => string } {
  const parent = join(scratchDir("infinitary-homes-"), "infinitary-homes");
  return {
    parent,
    dir: (name) => {
      const at = join(parent, name);
      mkdirSync(at, { recursive: true });
      return at;
    },
  };
}

describe("a first mate's connection port", () => {
  it("keeps the unnamed first mate at the usual port, and writes nothing to its folder", async () => {
    const dataDir = scratchDir("infinitary-unnamed-");
    expect(await chooseConnectionPort({ dataDir })).toEqual({ port: CONNECTION_PORT });
    expect(savedConnectionPort(dataDir)).toBeUndefined();
  });

  it("gives a named first mate the lowest port no sibling saved, and saves it at once", async () => {
    const { parent, dir } = homes();
    saveConnectionPort(dir("personal"), FIRST_NAMED_PORT);
    const work = dir("work");
    const taken = new Set([FIRST_NAMED_PORT + 1]);
    const choice = await chooseConnectionPort({
      dataDir: work,
      siblingsDir: parent,
      canListen: async (port) => !taken.has(port),
    });
    expect(choice).toEqual({ port: FIRST_NAMED_PORT + 2 });
    expect(JSON.parse(readFileSync(join(work, CONNECTION_PORT_FILE), "utf8"))).toEqual({
      port: FIRST_NAMED_PORT + 2,
    });
    // Saved once: a later start keeps it, whatever is free then.
    expect(
      await chooseConnectionPort({
        dataDir: work,
        siblingsDir: parent,
        canListen: async () => false,
      }),
    ).toEqual({ port: FIRST_NAMED_PORT + 2 });
  });

  it("takes the port asked for over the saved one, saves it, and says what changed", async () => {
    const { parent, dir } = homes();
    const work = dir("work");
    saveConnectionPort(work, 47_700);
    const same = await chooseConnectionPort({ dataDir: work, siblingsDir: parent, asked: 47_700 });
    expect(same).toEqual({ port: 47_700 });
    expect(portChangedWords(same)).toBeNull();
    const moved = await chooseConnectionPort({ dataDir: work, siblingsDir: parent, asked: 47_701 });
    expect(moved).toEqual({ port: 47_701, changedFrom: 47_700 });
    expect(savedConnectionPort(work)).toBe(47_701);
    expect(portChangedWords(moved)).toContain("47701");
    // The unnamed first mate saves a port only when it is asked for one.
    const unnamed = scratchDir("infinitary-unnamed-");
    expect(await chooseConnectionPort({ dataDir: unnamed, asked: 47_702 })).toEqual({
      port: 47_702,
    });
    expect(savedConnectionPort(unnamed)).toBe(47_702);
  });

  it("reads a file that is not a port as none", async () => {
    const dataDir = scratchDir("infinitary-unnamed-");
    for (const text of ["not json", '{"port":"47624"}', '{"port":80}', '{"port":70000}']) {
      writeFileSync(join(dataDir, CONNECTION_PORT_FILE), text);
      expect(savedConnectionPort(dataDir), text).toBeUndefined();
    }
    expect(
      await chooseConnectionPort({ dataDir, siblingsDir: dataDir, canListen: always }),
    ).toEqual({ port: FIRST_NAMED_PORT });
  });

  describe("whether a port is free", () => {
    let held: Server | undefined;
    afterEach(() => new Promise<void>((done) => (held ? held.close(() => done()) : done())));

    it("answers false for a port another program holds", async () => {
      held = createServer();
      const port = await new Promise<number>((resolve) =>
        held?.listen({ port: 0, host: "0.0.0.0" }, () => {
          const at = held?.address();
          resolve(at && typeof at === "object" ? at.port : 0);
        }),
      );
      expect(await canListenOn(port)).toBe(false);
    });
  });
});
