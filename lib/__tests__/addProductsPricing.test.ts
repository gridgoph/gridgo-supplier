import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { normalizeAddProducts } from "@/lib/addProducts";
import {
  STICKERS_PER_SHEET_ONLY_SUBTITLE,
  WHOLE_PESO_ERROR,
  alignMinimumToStep,
  boxUnitNoun,
  cellPriceError,
  clientsSeeParts,
  defaultServiceDraft,
  derivePricedOptions,
  hydrateServiceDraft,
  isPerLogoTabHidden,
  normalizeCellInput,
  optionKeyFor,
  packStepForUnit,
  priceNextButtonLabel,
  priceTableSubtitle,
  readyChipLabel,
  stepMinimum,
  unitChangedMessage,
  unitChipLabel,
  validateCustomUnit,
  validatePackQty,
  validateRowName,
  wholePesoToMinor,
} from "@/lib/addProductsPricing";

describe("Add products pricing domain rules", () => {
  const catalogue = normalizeAddProducts(SAMPLE_ADD_PRODUCTS_PAYLOAD);
  const byId = (id: string) => {
    const found = catalogue.services.find((s) => s.id === id);
    if (!found) throw new Error(`Missing fixture service ${id}`);
    return found;
  };

  it("keeps raw box text, flags centavos/decimals/commas/zero/invalid inputs, and only converts positive whole pesos (Q5, F1)", () => {
    expect(normalizeCellInput("450")).toBe("450");
    expect(normalizeCellInput("12.50")).toBe("12.50");
    expect(normalizeCellInput("12,50")).toBe("12,50");
    expect(normalizeCellInput("   ")).toBe("");

    expect(cellPriceError("")).toBeNull();
    expect(cellPriceError("450")).toBeNull();
    expect(cellPriceError("12")).toBeNull();
    expect(cellPriceError("12.")).toBe(WHOLE_PESO_ERROR);
    expect(cellPriceError("12.50")).toBe(WHOLE_PESO_ERROR);
    expect(cellPriceError("12,50")).toBe(WHOLE_PESO_ERROR);
    expect(cellPriceError("-50")).toBe(WHOLE_PESO_ERROR);
    expect(cellPriceError("abc")).toBe(WHOLE_PESO_ERROR);
    expect(cellPriceError("0")).toMatch(/above ₱0/i);
    expect(cellPriceError("000")).toMatch(/above ₱0/i);

    expect(wholePesoToMinor("450")).toBe(45000);
    expect(wholePesoToMinor("12")).toBe(1200);
    expect(wholePesoToMinor("0")).toBeNull();
    expect(wholePesoToMinor("")).toBeNull();
    expect(wholePesoToMinor("12.")).toBeNull();
    expect(wholePesoToMinor("12.50")).toBeNull();
    expect(wholePesoToMinor("12,50")).toBeNull();
    expect(wholePesoToMinor("-5")).toBeNull();
  });

  it("includes minimum-order movement in unit-change notice when shown minimum changes (F2)", () => {
    const noticeBoth = unitChangedMessage(
      { code: "pack", packQty: 30, customName: null },
      { hasPrices: true, minimumMovedTo: { pieces: 120, word: "pcs" } },
    );
    expect(noticeBoth).toContain("per pack of 30");
    expect(noticeBoth).toContain("Minimum order moved to 120 pcs");

    const noticeMinOnly = unitChangedMessage(
      { code: "dozen", packQty: 12, customName: null },
      { hasPrices: false, minimumMovedTo: { pieces: 12, word: "shirts" } },
    );
    expect(noticeMinOnly).toContain("per dozen");
    expect(noticeMinOnly).toContain("Minimum order moved to 12 shirts");
  });

  it("derives priced options strictly without empty or invalid boxes", () => {
    const flyers = byId("ap_flyers");
    expect(
      derivePricedOptions(flyers, {
        "a6.one_side": "450",
        "a6.two_sides": "",
        "a5.one_side": "0",
        "a4.two_sides": "1200",
      }),
    ).toEqual([
      { optionKey: "a6.one_side", priceMinor: 45000 },
      { optionKey: "a4.two_sides", priceMinor: 120000 },
    ]);

    const stickers = byId("ap_stickers");
    expect(optionKeyFor("matte_paper", "kiss_cut", "a4")).toBe("matte_paper.kiss_cut.a4");
    expect(
      derivePricedOptions(stickers, {
        "matte_paper.kiss_cut.a4": "80",
        "vinyl.die_cut.a3": "180",
      }),
    ).toEqual([
      { optionKey: "matte_paper.kiss_cut.a4", priceMinor: 8000 },
      { optionKey: "vinyl.die_cut.a3", priceMinor: 18000 },
    ]);
  });

  it("formats unit box nouns and chip labels across standard and custom units", () => {
    expect(boxUnitNoun({ code: "page", packQty: null, customName: null })).toBe("page");
    expect(boxUnitNoun({ code: "sheet", packQty: null, customName: null })).toBe("sheet");
    expect(boxUnitNoun({ code: "pc", packQty: null, customName: null })).toBe("pc");
    expect(boxUnitNoun({ code: "pack", packQty: 100, customName: null })).toBe("pack");
    expect(boxUnitNoun({ code: "box", packQty: 100, customName: null })).toBe("box");
    expect(boxUnitNoun({ code: "set", packQty: null, customName: null })).toBe("set");
    expect(boxUnitNoun({ code: "shirt", packQty: null, customName: null })).toBe("shirt");
    expect(boxUnitNoun({ code: "dozen", packQty: 12, customName: null })).toBe("dozen");
    expect(boxUnitNoun({ code: "custom", packQty: 500, customName: "Ream" })).toBe("ream");
    expect(boxUnitNoun({ code: "custom", packQty: null, customName: "Roll" })).toBe("roll");

    expect(unitChipLabel({ code: "pc", packQty: null, editable: false }, {})).toBe("Piece");
    expect(unitChipLabel({ code: "pack", packQty: 100, editable: true }, {})).toBe("Pack of 100");
    expect(unitChipLabel({ code: "pack", packQty: 100, editable: true }, { pack: 50 })).toBe("Pack of 50");
    expect(unitChipLabel({ code: "box", packQty: 100, editable: true }, {})).toBe("Box of 100");
    expect(unitChipLabel({ code: "dozen", packQty: 12, editable: false }, {})).toBe("Dozen");
  });

  it("enforces pack-size bounds (2..10,000), custom-unit bounds, and row-rename bounds", () => {
    expect(validatePackQty("1")).toEqual({ ok: false, error: expect.stringMatching(/2.*10,000/) });
    expect(validatePackQty("0")).toEqual({ ok: false, error: expect.stringMatching(/2.*10,000/) });
    expect(validatePackQty("10001")).toEqual({ ok: false, error: expect.stringMatching(/2.*10,000/) });
    expect(validatePackQty("12.5")).toEqual({ ok: false, error: expect.stringMatching(/2.*10,000/) });
    expect(validatePackQty("2")).toEqual({ ok: true, value: 2 });
    expect(validatePackQty("50")).toEqual({ ok: true, value: 50 });
    expect(validatePackQty("10000")).toEqual({ ok: true, value: 10000 });

    expect(validateCustomUnit("", "")).toEqual({ ok: false, field: "name", error: expect.any(String) });
    expect(validateCustomUnit("a".repeat(21), "")).toEqual({ ok: false, field: "name", error: expect.stringMatching(/20/) });
    expect(validateCustomUnit("Ream", "1")).toEqual({ ok: false, field: "packQty", error: expect.stringMatching(/2.*10,000/) });
    expect(validateCustomUnit("Ream", "10001")).toEqual({ ok: false, field: "packQty", error: expect.stringMatching(/2.*10,000/) });
    expect(validateCustomUnit("Ream", "500")).toEqual({ ok: true, name: "Ream", packQty: 500 });
    expect(validateCustomUnit("Roll", "")).toEqual({ ok: true, name: "Roll", packQty: null });

    expect(validateRowName("  Blueprint  ")).toEqual({ ok: true, value: "Blueprint" });
    expect(validateRowName("   ")).toEqual({ ok: true, value: null });
    expect(validateRowName("x".repeat(31))).toEqual({ ok: false, error: expect.stringMatching(/30/) });
  });

  it("steps minimum order in pieces by pack size and aligns on unit/pack changes", () => {
    expect(packStepForUnit({ code: "pack", packQty: 100, customName: null })).toBe(100);
    expect(packStepForUnit({ code: "pack", packQty: 50, customName: null })).toBe(50);
    expect(packStepForUnit({ code: "dozen", packQty: 12, customName: null })).toBe(12);
    expect(packStepForUnit({ code: "pc", packQty: null, customName: null })).toBe(1);

    expect(stepMinimum(100, 1, 100)).toBe(200);
    expect(stepMinimum(200, -1, 100)).toBe(100);
    expect(stepMinimum(100, -1, 100)).toBe(100); // floor is 1 pack
    expect(stepMinimum(100, -1, 50)).toBe(50);
    expect(stepMinimum(1, 1, 1)).toBe(2);

    expect(alignMinimumToStep(1, 12)).toBe(12);
    expect(alignMinimumToStep(100, 250)).toBe(250);
    expect(alignMinimumToStep(100, 50)).toBe(100);
  });

  it("builds defaults, Clients see summaries, ready labels, and Next button labels from server data", () => {
    const docs = byId("ap_document_printing");
    const plans = byId("ap_plans");
    const flyers = byId("ap_flyers");
    const shirts = byId("ap_shirts");
    const cards = byId("ap_business_cards");
    const stickers = byId("ap_stickers");
    const idPhotos = byId("ap_id_photos");

    expect(defaultServiceDraft(flyers)).toMatchObject({
      serviceId: "ap_flyers",
      prices: [],
      unit: { code: "pack", packQty: 100, customName: null },
      minimumOrderPieces: 100,
      readyTime: "2_3_days",
    });
    expect(defaultServiceDraft(shirts).minimumOrderPieces).toBe(1);
    expect(defaultServiceDraft(idPhotos).minimumOrderPieces).toBeNull();
    expect(defaultServiceDraft(docs).minimumOrderPieces).toBeNull();
    expect(defaultServiceDraft(plans).minimumOrderPieces).toBeNull();

    expect(clientsSeeParts(docs, defaultServiceDraft(docs), catalogue.readyTimes)).toEqual({
      serviceName: "Documents",
      details: "per page",
    });
    expect(clientsSeeParts(plans, defaultServiceDraft(plans), catalogue.readyTimes)).toEqual({
      serviceName: "Plans",
      details: "per sheet",
    });
    expect(clientsSeeParts(shirts, defaultServiceDraft(shirts), catalogue.readyTimes)).toEqual({
      serviceName: "Shirts",
      details: "per shirt · 4–7 days",
    });
    expect(clientsSeeParts(stickers, defaultServiceDraft(stickers), catalogue.readyTimes)).toEqual({
      serviceName: "Stickers",
      details: "per sheet · next day",
    });
    expect(clientsSeeParts(flyers, defaultServiceDraft(flyers), catalogue.readyTimes)).toEqual({
      serviceName: "Flyers",
      details: "per 100 · min 100 · 2–3 days",
    });

    expect(readyChipLabel("2_3_days", catalogue.readyTimes)).toBe("2–3 days");
    expect(readyChipLabel("4_7_days", catalogue.readyTimes)).toBe("4–7 days");
    expect(readyChipLabel("next_day", catalogue.readyTimes)).toBe("Next working day");
    expect(readyChipLabel("same_day", catalogue.readyTimes)).toBe("Same day");

    expect(priceNextButtonLabel(docs, plans)).toBe("Next: Plans prices");
    expect(priceNextButtonLabel(plans, null)).toBe("Next: ready time");
    expect(priceNextButtonLabel(cards, null)).toBe("Next");
    expect(priceNextButtonLabel(flyers, null)).toBe("Next");
  });

  it("switches Stickers subtitle to 'Set your price per sheet.' while Per logo is hidden and returns the server line when Per logo opens (Q6)", () => {
    const stickersHidden = byId("ap_stickers");
    expect(isPerLogoTabHidden(stickersHidden)).toBe(true);
    expect(priceTableSubtitle(stickersHidden)).toBe(STICKERS_PER_SHEET_ONLY_SUBTITLE);
    expect(priceTableSubtitle(stickersHidden)).toBe("Set your price per sheet.");

    const stickersOpen = {
      ...stickersHidden,
      tabs: stickersHidden.tabs!.map((t) => (t.key === "per_logo" ? { ...t, status: "open" as const } : t)),
    };
    expect(isPerLogoTabHidden(stickersOpen)).toBe(false);
    expect(priceTableSubtitle(stickersOpen)).toBe("Set one or both ways to sell.");

    const flyers = byId("ap_flyers");
    expect(isPerLogoTabHidden(flyers)).toBe(false);
    expect(priceTableSubtitle(flyers)).toBe(flyers.table!.subtitle);
  });

  it("hydrates an existing Plans table from GET /me/template-products/:id without duplicating or losing row names (Q5)", () => {
    const plans = byId("ap_plans");
    const hydrated = hydrateServiceDraft(plans, {
      item: {
        id: "sci_plans_1",
        version: 4,
        unitName: "sheet",
        minimumOrderPieces: null,
        template: {
          addProductsServiceId: "ap_plans",
          addProductsServiceVersion: 1,
          addProductsUnit: { code: "sheet", packQty: null, customName: null },
          readyTime: 60,
          rowNames: { blue_paper: "Blueprint", unknown_row: "Ignored" },
        },
      },
      prices: [
        { optionKey: "whiteprint_bw.a2_20x30", priceMinor: 2500 },
        { optionKey: "blue_paper.a0", priceMinor: 12000 },
        { optionKey: "removed_row.a0", priceMinor: 5000 },
      ],
    });

    expect(hydrated).not.toBeNull();
    expect(hydrated!.existingItemId).toBe("sci_plans_1");
    expect(hydrated!.existingItemVersion).toBe(4);
    expect(hydrated!.cellInputs).toEqual({
      "whiteprint_bw.a2_20x30": "25",
      "blue_paper.a0": "120",
    });
    expect(hydrated!.prices).toEqual([
      { optionKey: "whiteprint_bw.a2_20x30", priceMinor: 2500 },
      { optionKey: "blue_paper.a0", priceMinor: 12000 },
    ]);
    expect(hydrated!.rowNames).toEqual({ blue_paper: "Blueprint" });

    // Rejects a mismatched service payload rather than prefilling wrong data.
    expect(
      hydrateServiceDraft(plans, {
        item: { id: "sci_docs_1", version: 1, template: { addProductsServiceId: "ap_document_printing" } },
        prices: [],
      }),
    ).toBeNull();
  });
});
