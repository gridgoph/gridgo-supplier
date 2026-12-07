import { SERVER, clone } from "@/lib/__fixtures__/addProductsServerFixtures";
import { normalizeAddProducts } from "@/lib/addProducts";
import { derivePricedOptions, hydrateServiceDraft, type ServicePriceDraft } from "@/lib/addProductsPricing";
import { applyField, rebaseDraft } from "@/lib/addProductsStale";

// GRIDGO's own catalogue and tables (scripts/add-products-server-fixtures.mjs), never hand-written.
const catalogue = normalizeAddProducts(clone(SERVER.catalogue));
const plans = catalogue.services.find((s) => s.id === "ap_plans")!;

function setCellOf(service: typeof plans, draft: ServicePriceDraft, key: string, value: string): ServicePriceDraft {
  const cellInputs = { ...draft.cellInputs };
  if (value) cellInputs[key] = value;
  else delete cellInputs[key];
  return { ...draft, cellInputs, prices: derivePricedOptions(service, cellInputs) };
}

/**
 * A real Plans table from GRIDGO: its Same day listing, or its one-hour one
 * (`ready` 60), at another id, version and set of prices.
 */
function table(id: string, version: number, prices: Record<string, number>, ready: "same_day" | 60 = "same_day") {
  const read = clone(ready === "same_day" ? SERVER.sameDay.table! : SERVER.justThisUpdate.before.table!);
  read.item.id = id;
  read.item.version = version;
  read.prices = Object.entries(prices).map(([optionKey, priceMinor]) => ({ optionKey, priceMinor }));
  return hydrateServiceDraft(plans, read)!;
}

describe("rebasing a listing that moved on (review B2)", () => {
  const opened = table("sci_1", 3, { "whiteprint_bw.a0": 2000, "blue_paper.a0": 3000, "blue_ink.a0": 4000 });

  it("keeps the shop's own entries, a cleared box included, and takes GRIDGO's for everything it left alone", () => {
    let mine = setCellOf(plans, opened, "whiteprint_bw.a0", "22");
    mine = setCellOf(plans, mine, "blue_ink.a0", "");
    const latest = table("sci_1", 4, { "whiteprint_bw.a0": 2000, "blue_paper.a0": 3500, "blue_ink.a0": 4000 }, 60);

    const rebase = rebaseDraft(plans, mine, latest, catalogue.readyTimes);
    expect(rebase.conflicts).toEqual([]);
    expect(rebase.listing).toBeNull();
    expect(rebase.draft.cellInputs["whiteprint_bw.a0"]).toBe("22");
    expect(rebase.draft.cellInputs["blue_paper.a0"]).toBe("35");
    expect(rebase.draft.cellInputs["blue_ink.a0"]).toBeUndefined();
    expect(rebase.draft.expressReadyTime).toBe(60);
    expect(rebase.draft.existingItemVersion).toBe(4);
    expect(rebase.taken).toEqual(["Blue paper / A0: ₱30 → ₱35", "Ready in: Same day → 1 hour"]);
  });

  it("names each box both sides changed, and a choice settles it", () => {
    const mine = setCellOf(plans, opened, "blue_paper.a0", "32");
    const latest = table("sci_1", 4, { "whiteprint_bw.a0": 2000, "blue_paper.a0": 3500, "blue_ink.a0": 4000 });
    const rebase = rebaseDraft(plans, mine, latest, catalogue.readyTimes);
    expect(rebase.conflicts).toEqual([{ id: "cell:blue_paper.a0", label: "Blue paper / A0", mine: "₱32", theirs: "₱35" }]);
    expect(rebase.draft.cellInputs["blue_paper.a0"]).toBe("32");
    expect(applyField(plans, rebase.draft, "cell:blue_paper.a0", rebase.latest).cellInputs["blue_paper.a0"]).toBe("35");
  });

  it("says a listing GRIDGO no longer has, and saves it as new", () => {
    const rebase = rebaseDraft(plans, setCellOf(plans, opened, "whiteprint_bw.a0", "22"), null, catalogue.readyTimes);
    expect(rebase.listing).toBe("gone");
    expect(rebase.draft.existingItemId).toBeNull();
    expect(rebase.draft.existingItemVersion).toBeNull();
    expect(rebase.draft.cellInputs["whiteprint_bw.a0"]).toBe("22");
  });

  it("says a listing GRIDGO replaced, and saves onto the new one", () => {
    const latest = table("sci_2", 1, { "whiteprint_bw.a0": 2000, "blue_paper.a0": 3000, "blue_ink.a0": 4000 });
    const rebase = rebaseDraft(plans, opened, latest, catalogue.readyTimes);
    expect(rebase.listing).toBe("replaced");
    expect(rebase.draft.existingItemId).toBe("sci_2");
    expect(rebase.draft.existingItemVersion).toBe(1);
  });
});

describe("the ready time GRIDGO projects (review C2)", () => {
  const read = (scenario: { table?: unknown }) => hydrateServiceDraft(plans, clone(scenario.table))!;

  it("reads a real Same day listing as Same day", () => {
    expect(read(SERVER.sameDay)).toMatchObject({ expressReadyTime: "same_day", readyNeedsChoice: false });
  });

  it("reads the bulk route's two hours as 2 hours: the stored same_day outlived Express", () => {
    expect(read(SERVER.bulkTwoHours)).toMatchObject({ expressReadyTime: 120, readyNeedsChoice: false });
  });

  it("chooses nothing for the bulk route's 90 minutes, which the chips cannot show", () => {
    expect(read(SERVER.bulkNinetyMinutes)).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
  });

  it("takes the bulk two hours over Same day, and says so", () => {
    const rebase = rebaseDraft(plans, read(SERVER.sameDay), read(SERVER.bulkTwoHours), catalogue.readyTimes);
    expect(rebase.draft).toMatchObject({ expressReadyTime: 120, existingItemVersion: 2 });
    expect(rebase.taken).toEqual(["Ready in: Same day → 2 hours"]);
  });

  it("asks the shop when GRIDGO's untouched time cannot be shown", () => {
    const opened = table(String(clone(SERVER.bulkNinetyMinutes.table!).item.id), 1, { "whiteprint_bw.a0": 2000 }, 60);
    const rebase = rebaseDraft(plans, opened, read(SERVER.bulkNinetyMinutes), catalogue.readyTimes);
    expect(rebase.draft).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
    expect(rebase.taken).toEqual(["Ready in: 1 hour → another time"]);
  });
});
