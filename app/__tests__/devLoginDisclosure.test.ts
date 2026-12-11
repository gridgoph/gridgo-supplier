import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");

/** Address from the retired sign-in prefill. */
const OFFICIAL_DEV_EMAIL = "markdavidprado@gmail.com";
/** Retired demo domains. No `g` flag: reused with `.test()`. */
const RETIRED_ACCOUNT_ADDRESS = /[A-Za-z0-9._%+-]+@gridgo\.(?:ph|local)\b/;
/** Password from the retired fixture. */
const DEMO_PASSWORD = "Ilovegridgo-0990";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    if (entry === "node_modules" || entry === "__tests__" || entry === "dist") return [];
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry) ? [full] : [];
  });
}

describe("dev login credential disclosure", () => {
  it("keeps demo addresses and the fixture password out of app source", () => {
    const offenders = sourceFiles(ROOT)
      .filter((file) => {
        // Scripts that *assert* absence must name the strings they hunt for.
        if (file.startsWith(join(ROOT, "scripts"))) return false;
        const source = readFileSync(file, "utf8");
        return (
          RETIRED_ACCOUNT_ADDRESS.test(source) ||
          source.includes(OFFICIAL_DEV_EMAIL) ||
          source.includes(DEMO_PASSWORD)
        );
      })
      .map((file) => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });

  it(
    "keeps demo credentials out of a production export",
    () => {
      const outDir = mkdtempSync(join(tmpdir(), "gridgo-supplier-prod-"));
      // Platform-agnostic JS bundle. Hermes bytecode would need disassembly;
      // the web export is readable text and still goes through Metro's __DEV__
      // substitution, which is the property under test.
      execFileSync(
        "npx",
        ["expo", "export", "--platform", "web", "--output-dir", outDir, "--clear"],
        {
          cwd: ROOT,
          env: {
            ...process.env,
            NODE_ENV: "production",
            CI: "1",
            EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:
              "pk_live_Z3JpZGdvLmV4YW1wbGUuY29tJA",
          },
          stdio: ["ignore", "pipe", "pipe"],
          // `--clear` forces a cold Metro rebuild. A measured web export on
          // this machine is ~199s, so 180s timed the spawn out after the
          // bundle had already done the work.
          timeout: 300_000,
        },
      );

      expect(existsSync(outDir)).toBe(true);

      // Run the same assertion the script uses, against this export.
      execFileSync("node", [join(ROOT, "scripts/assert-no-dev-credentials.mjs"), "--dir", outDir], {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"],
      });
    },
    360_000,
  );
});
