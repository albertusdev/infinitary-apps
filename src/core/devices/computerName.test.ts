import { describe, expect, it } from "vitest";
import { ownComputerName, withFirstMate } from "./computerName";

describe("this computer's own name", () => {
  it("takes a development run's stand-in under either of its names, Infinitary's first", async () => {
    expect(
      await ownComputerName({ packaged: false, env: { FM3000_DEVICE_NAME: "Older Mac" } }),
    ).toBe("Older Mac");
    expect(
      await ownComputerName({ packaged: false, env: { INFINITARY_DEVICE_NAME: "Newer Mac" } }),
    ).toBe("Newer Mac");
    expect(
      await ownComputerName({
        packaged: false,
        env: { FM3000_DEVICE_NAME: "Older Mac", INFINITARY_DEVICE_NAME: "Newer Mac" },
      }),
    ).toBe("Newer Mac");
  });
});

// Outside request #853: a computer that controls a personal and a work first mate on one Mac tells them apart.
describe("a named first mate's computer name", () => {
  it("adds the first mate's name after the computer's", async () => {
    expect(
      await ownComputerName({
        packaged: false,
        env: { INFINITARY_DEVICE_NAME: "Studio Mac" },
        firstMate: "work",
      }),
    ).toBe("Studio Mac (work)");
    expect(withFirstMate("Studio Mac", undefined)).toBe("Studio Mac");
  });

  it("cuts a long computer name so the first mate's name still fits whole", () => {
    const named = withFirstMate("M".repeat(64), "a".repeat(32));
    expect(named.length).toBeLessThanOrEqual(64);
    expect(named.endsWith(` (${"a".repeat(32)})`)).toBe(true);
  });
});
