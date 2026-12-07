import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { normalizeAddProducts } from "@/lib/addProducts";
import { derivePricedOptions, hydrateServiceDraft, type ServicePriceDraft } from "@/lib/addProductsPricing";
import { applyField, rebaseDraft } from "@/lib/addProductsStale";

const catalogue = normalizeAddProducts(SAMPLE_ADD_PRODUCTS_PAYLOAD);
const plans = catalogue.services.find((s) => s.id === "ap_plans")!;

function setCellOf(service: typeof plans, draft: ServicePriceDraft, key: string, value: string): ServicePriceDraft {
  const cellInputs = { ...draft.cellInputs };
  if (value) cellInputs[key] = value;
  else delete cellInputs[key];
  return { ...draft, cellInputs, prices: derivePricedOptions(service, cellInputs) };
}

/** GRIDGO's table for Plans as `GET /me/template-products/:id` sends it. */
function table(id: string, version: number, prices: Record<string, number>, readyTime: unknown = "same_day") {
  return hydrateServiceDraft(plans, {
    item: { id, version, template: { addProductsServiceId: "ap_plans", readyTime } },
    prices: Object.entries(prices).map(([optionKey, priceMinor]) => ({ optionKey, priceMinor })),
  })!;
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
  const read = (readyTime: unknown, productionTime: unknown) =>
    hydrateServiceDraft(plans, {
      item: { id: "sci_1", version: 2, template: { addProductsServiceId: "ap_plans", readyTime }, productionTime },
      prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2000 }],
    })!;

  it("reads a bulk edit from the production time, not the chip left behind", () => {
    expect(read("same_day", { mode: "same_day", hours: 1 })).toMatchObject({ expressReadyTime: 60, readyNeedsChoice: false });
    expect(read(120, { mode: "same_day", hours: 0.5 })).toMatchObject({ expressReadyTime: 30 });
  });

  it("keeps Same day only while the production time still proves it", () => {
    expect(read("same_day", { mode: "same_day", hours: 2 }).expressReadyTime).toBe("same_day");
  });

  it("chooses nothing for a time the chips cannot show, so GRIDGO's value is never sent over unseen", () => {
    expect(read("same_day", { mode: "same_day", hours: 1.5 })).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
    expect(read(60, { mode: "days", minDays: 1, maxDays: 1 })).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
  });

  it("asks the shop when GRIDGO's untouched time cannot be shown", () => {
    const opened = read(120, { mode: "same_day", hours: 2 });
    const latest = read(120, { mode: "same_day", hours: 1.5 });
    const rebase = rebaseDraft(plans, opened, latest, catalogue.readyTimes);
    expect(rebase.draft).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
    expect(rebase.taken).toEqual(["Ready in: 2 hours → another time"]);
  });
});
