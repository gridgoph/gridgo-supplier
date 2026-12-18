import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

import { HANDOFF_SEQUENCE, PACKAGE_INVOICE_REMINDER, RIDER_PACKS_SEQUENCE } from "@/lib/handoff";
import { PICKUP_CHECKS } from "@/lib/pickupCheck";

/*
 * One rule in both apps (6 Dec "does paperwork go in the package?"): no shop
 * invoice or shop receipt ever goes in the parcel, and the shop keeps it for
 * GRIDGO. No GRIDGO app or dashboard prints a slip or label to travel with the
 * parcel, so nothing printed goes in.
 *
 * `title` and `rule` are pinned verbatim in gridgo-rider's
 * `__tests__/packagePaperParity.test.ts` against its `PACKAGE_PAPER_RULE`,
 * which is what the rider's step 3 says at the counter. `keep` is the same
 * instruction said to each reader: "Keep your invoice or receipt for GRIDGO"
 * here, "The shop keeps its invoice or receipt for GRIDGO" to the rider.
 * Change both repositories together.
 */
const SHARED = {
  title: "No invoice or receipt in the package",
  rule: "Nothing printed goes in the package.",
};

it("words the package rule exactly as the rider's pickup check does", () => {
  expect(PACKAGE_INVOICE_REMINDER.title).toBe(SHARED.title);
  expect(PACKAGE_INVOICE_REMINDER.rule).toBe(SHARED.rule);
  expect(PACKAGE_INVOICE_REMINDER.keep).toMatch(/^Keep your invoice or receipt for GRIDGO\./);
});

it("reads the rider's documentation check back as that rule", () => {
  const documentation = PICKUP_CHECKS.find((check) => check.code === "documentation");
  expect(documentation?.phrase).toBe("an invoice or receipt in the package");
  expect(`${documentation?.label} ${documentation?.phrase}`).not.toMatch(/paperwork/i);
});

/** Shop copy in source, tests aside. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "__tests__" || name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

it("never tells the shop the rider checks paperwork or an order slip", () => {
  const root = join(__dirname, "..");
  const offenders = ["app", "components", "lib", "data"]
    .flatMap((dir) => sources(join(root, dir)))
    .filter((path) => /the paperwork|order slip|slip or label/i.test(readFileSync(path, "utf8")));
  expect(offenders).toEqual([]);
  expect(JSON.stringify(HANDOFF_SEQUENCE)).toContain("no invoice or receipt in the package");
  expect(JSON.stringify(RIDER_PACKS_SEQUENCE)).toContain("no invoice or receipt goes in");
});
