import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * Jest cannot change the device zone inside a running test, so the Manila
 * checks in `lib/zoneChecks/shopTimes.zonecheck.ts` run in their own Jest
 * process under each zone a shop's phone might be set to.
 */
const root = path.resolve(__dirname, "../..");
const jest = require.resolve("jest/bin/jest");

describe.each(["UTC", "America/Los_Angeles"])("shop times on a phone set to %s", (zone) => {
  it("reads every due time in Manila", () => {
    let failure = "";
    try {
      execFileSync(
        process.execPath,
        [jest, "--no-watchman", "--runInBand", "--ci", "--testMatch", "**/zoneChecks/*.zonecheck.ts?(x)"],
        { cwd: root, env: { ...process.env, TZ: zone }, stdio: "pipe", encoding: "utf8" },
      );
    } catch (e) {
      failure = String((e as { stderr?: string }).stderr ?? e);
    }
    expect(failure).toBe("");
  }, 120_000);
});
