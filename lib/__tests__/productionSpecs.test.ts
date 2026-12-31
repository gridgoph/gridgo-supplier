import type { ProductionItem } from "@/lib/api";
import {
  hasProductSelection,
  itemOrderedQuantity,
  itemPhysicalUnits,
  orderCapacityUnits,
  orderFallbackQuantityLabel,
  orderProductionItems,
  orderSpecSummary,
  previewSelectionHighlights,
  productListingDescription,
  productionSpecRows,
  readAgreedTerms,
  readProductSelection,
} from "@/lib/productionSpecs";
const item: ProductionItem = { id: "line1", itemName: "Banner", quantity: 2, pricingUnit: "per_sqft", packageQty: null, measurement: { widthMilli: 2500, heightMilli: 4000, unit: "ft" }, structuredSpec: { material: "mesh_banner", finish: "hem_grommet", priceMinor: 20000 }, options: [{ groupName: "Print sides", label: "Both sides" }], artworkFileId: "file1", mockupFileId: null };
it("shows quantity, all measured dimensions, readable spec and selected options without money", () => {
  const rows = productionSpecRows(item);
  expect(rows).toEqual(expect.arrayContaining([{ label: "Width", value: "2.5 ft" }, { label: "Height", value: "4 ft" }, { label: "Material", value: "mesh banner" }, { label: "Print sides", value: "Both sides" }]));
  expect(JSON.stringify(rows)).not.toContain("20000");
});
it("does not infer millimetres from thousandths when old data has no unit", () => expect(productionSpecRows({ ...item, measurement: { widthMilli: 2500 } })).toContainEqual({ label: "Width", value: "2.5 (unit not recorded)" }));
it("preserves every item instead of flattening a multi-item job into its first line", () => {
  const order = { id: "order1", title: "Job", quantity: 3, size: "", material: "", productionItems: [item, { ...item, id: "line2" }] };
  expect(orderProductionItems(order).map((line) => line.id)).toEqual(["line1", "line2"]);
});
it("retains readable summary specs for legacy orders", () => {
  const items = orderProductionItems({ id: "old", title: "Legacy print", quantity: 5, size: "A4", material: "paper", finish: "matte" });
  expect(productionSpecRows(items[0])).toContainEqual({ label: "Size", value: "A4" });
});

it("shows which document pages to print and how many belong to each copy", () => {
  const rows = productionSpecRows({ ...item, pricingUnit: "per_page", quantity: 3,
    measurement: { pages: 5 }, documentPages: { total: 30, range: "1-4, 8", printed: 5 } });
  expect(rows).toEqual(expect.arrayContaining([
    { label: "Quantity", value: "3" }, { label: "File pages", value: "30" },
    { label: "Pages to print", value: "1-4, 8" }, { label: "Pages per copy", value: "5" },
  ]));
  expect(rows.some(row => row.label === "Pages")).toBe(false);
});
it("labels all-page selections and preserves older page-only orders", () => {
  expect(productionSpecRows({ ...item, documentPages: { total: 10, range: null, printed: 10 } }))
    .toContainEqual({ label: "Pages to print", value: "All pages" });
  expect(productionSpecRows({ ...item, measurement: { pages: 4 } })).toContainEqual({ label: "Pages", value: "4" });
});

it("writes the card spec once, not as a code and then a name (UX review S-05)", () => {
  const card: ProductionItem = {
    ...item, quantity: 1, pricingUnit: "per_pack", measurement: null,
    structuredSpec: { size: "standard", material: "matte_150gsm" },
    options: [{ groupName: "Size", label: "Standard" }],
  };
  expect(orderSpecSummary({ id: "o1", title: "Cards", quantity: 1, size: "", material: "", productionItems: [card] }))
    .toBe("1 × Standard · matte 150gsm");
});

it("shows a coded option as words and keeps the box when there is no option name", () => {
  const line = { ...item, structuredSpec: { box: "matte_150gsm" } };
  expect(productionSpecRows({ ...line, options: [{ groupName: "Paper", label: "matte_150gsm" }] }))
    .toContainEqual({ label: "Paper", value: "Matte 150gsm" });
  expect(productionSpecRows({ ...line, options: [] })).toContainEqual({ label: "Box", value: "matte 150gsm" });
});

describe("preview productSelection and agreedTerms", () => {
  const previewBase: ProductionItem = {
    id: "oli_prev",
    itemName: "Shirts",
    quantity: 1,
    pricingUnit: "whole_job",
    packageQty: null,
    measurement: null,
    structuredSpec: {},
    options: [
      { groupName: "Size", label: "2XL" },
      { groupName: "Color", label: "White" },
      { groupName: "Finishing", label: "Back print" },
    ],
    artworkFileId: "file_art",
    mockupFileId: null,
  };

  it("renders confirmed each-mode selection without duplicating backward-compat options, whole_job or IDs", () => {
    const shirt: ProductionItem = {
      ...previewBase,
      productSelection: {
        productId: "prod_hidden",
        version: 2,
        name: "Shirts",
        description: "Cotton, front print",
        mode: "each",
        quantity: 25,
        choices: [
          { id: "size_2xl", group: "Size", name: "2XL" },
          { id: "color_white", group: "Color", name: "White" },
          { id: "print_back", group: "Finishing", name: "Back print" },
        ],
        rush: true,
      },
    };
    const rows = productionSpecRows(shirt);
    expect(rows).toEqual([
      { label: "Product", value: "Shirts" },
      { label: "Quantity", value: "25" },
      { label: "Unit", value: "Per piece" },
      { label: "Size", value: "2XL" },
      { label: "Color", value: "White" },
      { label: "Finishing", value: "Back print" },
      { label: "Rush", value: "Yes" },
    ]);
    // General listing description stays out of confirmed ordered spec rows.
    expect(productListingDescription(shirt)).toBe("Cotton, front print");
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain("Cotton, front print");
    expect(serialized).not.toContain("whole job");
    expect(serialized).not.toContain("prod_hidden");
    expect(serialized).not.toContain("size_2xl");
    expect(orderSpecSummary({ id: "o1", title: "Shirts", quantity: 1, size: "", material: "", productionItems: [shirt] }))
      .toBe("25 × 2XL · White · Back print · Rush");
  });

  it("renders pack, area, length, table, unit and job modes with real API units (foot/metre)", () => {
    const packRows = productionSpecRows({
      ...previewBase,
      itemName: "Stickers",
      productSelection: { name: "Stickers", mode: "pack", quantity: 3, packQty: 50 },
    });
    expect(packRows).toEqual(expect.arrayContaining([
      { label: "Quantity", value: "3" },
      { label: "Unit", value: "Per pack" },
      { label: "Pack size", value: "50 per pack" },
    ]));

    const areaRows = productionSpecRows({
      ...previewBase,
      itemName: "Tarpaulins",
      productSelection: { name: "Tarpaulins", mode: "area", quantity: 2, widthMilli: 2500, heightMilli: 4000, unit: "foot" },
    });
    expect(areaRows).toEqual(expect.arrayContaining([
      { label: "Quantity", value: "2" },
      { label: "Unit", value: "Per sq ft" },
      { label: "Width", value: "2.5 ft" },
      { label: "Height", value: "4 ft" },
    ]));
    expect(previewSelectionHighlights({
      productSelection: { name: "Tarpaulins", mode: "area", quantity: 2, widthMilli: 2500, heightMilli: 4000, unit: "foot" },
    })).toEqual(["2.5 × 4 ft"]);

    const lengthMetreRows = productionSpecRows({
      ...previewBase,
      itemName: "Ribbon",
      productSelection: { name: "Ribbon", mode: "length", quantity: 1, lengthMilli: 1500, unit: "metre" },
    });
    expect(lengthMetreRows).toEqual(expect.arrayContaining([
      { label: "Unit", value: "Per metre" },
      { label: "Length", value: "1.5 m" },
    ]));

    const lengthFootRows = productionSpecRows({
      ...previewBase,
      itemName: "Banner roll",
      productSelection: { name: "Banner roll", mode: "length", quantity: 1, lengthMilli: 3000, unit: "foot" },
    });
    expect(lengthFootRows).toEqual(expect.arrayContaining([
      { label: "Unit", value: "Per foot" },
      { label: "Length", value: "3 ft" },
    ]));

    const tableRows = productionSpecRows({
      ...previewBase,
      itemName: "Posters",
      productSelection: {
        name: "Posters",
        mode: "table",
        quantity: 10,
        cellId: "cell_secret",
        size: "A3",
        material: "matte_200gsm",
        choices: [{ id: "dup", group: "Size", name: "a3" }],
      },
    });
    expect(tableRows.filter((row) => row.label === "Size")).toEqual([{ label: "Size", value: "A3" }]);
    expect(tableRows).toContainEqual({ label: "Material", value: "Matte 200gsm" });
    expect(JSON.stringify(tableRows)).not.toContain("cell_secret");

    const unitRows = productionSpecRows({
      ...previewBase,
      productSelection: { name: "Kit", mode: "unit", quantity: 4, unit: "set" },
    });
    expect(unitRows).toContainEqual({ label: "Unit", value: "Per set" });

    const jobRows = productionSpecRows({
      ...previewBase,
      productSelection: { name: "Booth", mode: "job", quantity: 1 },
    });
    expect(jobRows).toContainEqual({ label: "Unit", value: "Whole job" });
  });

  it("adds the total pieces to a pack line only when the pack count is known", () => {
    const rows = (productSelection: ProductionItem["productSelection"]) => productionSpecRows({ ...previewBase, productSelection });
    expect(rows({ name: "Stickers", mode: "pack", quantity: 30, packQty: 50 })).toEqual([
      { label: "Product", value: "Stickers" },
      { label: "Quantity", value: "30" },
      { label: "Unit", value: "Per pack" },
      { label: "Pack size", value: "50 per pack" },
      { label: "Total pieces", value: "1,500" },
    ]);
    for (const selection of [
      { name: "Stickers", mode: "pack", quantity: 3 },
      { name: "Stickers", mode: "pack", packQty: 50 },
      { name: "Stickers", mode: "pack", quantity: Number.MAX_SAFE_INTEGER, packQty: 50 },
      { name: "Stickers", mode: "each", quantity: 3 },
    ]) expect(rows(selection).some((row) => row.label === "Total pieces")).toBe(false);
    expect(productionSpecRows({ ...item, pricingUnit: "per_pack", packageQty: 50 }).some((row) => row.label === "Total pieces")).toBe(false);
  });

  it.each([
    ["set", "Per set", "1 set", "8 sets"],
    ["sets", "Per set", "1 set", "8 sets"],
    ["Gift boxes", "Per Gift box", "1 Gift box", "8 Gift boxes"],
    ["COPIES", "Per COPY", "1 COPY", "8 COPIES"],
    ["glass", "Per glass", "1 glass", "8 glass"],
    ["lanyards", "lanyards", "1 lanyards", "8 lanyards"],
    ["set of 3 cards", "Per set of 3 cards", "1 set of 3 cards", "8 set of 3 cards"],
    ["box of cards", "Per box of cards", "1 box of cards", "8 box of cards"],
    ["Bundle OF assorted lanyards", "Per Bundle OF assorted lanyards", "1 Bundle OF assorted lanyards", "8 Bundle OF assorted lanyards"],
    ["A4 sheets", "Per A4 sheets", "1 A4 sheets", "8 A4 sheets"],
    ["constructor", "Per constructor", "1 constructor", "8 constructor"],
  ])("words the custom unit %s", (unit, per, one, many) => {
    const line = (quantity: number): ProductionItem => ({ ...previewBase, productSelection: { name: "Kit", mode: "unit", quantity, unit } });
    expect(productionSpecRows(line(8))).toContainEqual({ label: "Unit", value: per });
    expect(orderFallbackQuantityLabel({ quantity: 1, productionItems: [line(1)] })).toBe(one);
    expect(orderFallbackQuantityLabel({ quantity: 1, productionItems: [line(8)] })).toBe(many);
  });

  it("adds up several handoff lines only when every line counts pieces", () => {
    const line = (productSelection?: ProductionItem["productSelection"]): ProductionItem => ({ ...previewBase, productSelection });
    const packs = line({ name: "Stickers", mode: "pack", quantity: 3, packQty: 50 });
    const shirts = line({ name: "Shirts", mode: "each", quantity: 12 });
    const label = (...productionItems: ProductionItem[]) => orderFallbackQuantityLabel({ quantity: 1, productionItems });
    expect(label(packs, shirts)).toBe("162 pieces");
    expect(label(shirts, shirts)).toBe("24 pieces");
    expect(label(line({ name: "Kits", mode: "unit", unit: "sets", quantity: 8 }), shirts)).toBeNull();
    expect(label(line({ name: "Stickers", mode: "pack", quantity: 3 }), shirts)).toBeNull();
    expect(label(line({ name: "Shirts", mode: "each" }), shirts)).toBeNull();
    expect(label(line(), shirts)).toBeNull();
    expect(label(line({}))).toBeNull();
    // No selection: several ordinary lines keep the order's own quantity.
    expect(orderFallbackQuantityLabel({ quantity: 520, productionItems: [item, item] })).toBe("520");
  });

  it("renders Ask written structuredSpec.size alongside a different Size choice, distinguishes colliding Placement/Use groups, and omits Unit", () => {
    const askDiff: ProductionItem = {
      ...previewBase,
      itemName: "Custom banner",
      structuredSpec: { size: "24x36 in" },
      productSelection: {
        name: "Custom banner",
        mode: "ask",
        quantity: 2,
        choices: [
          { id: "size_2xl", group: "Size", name: "2XL" },
          { id: "place_back", group: "Placement", name: "Back print" },
          { id: "use_indoor", group: "Use", name: "Indoor" },
          { id: "prod_tag", group: "Product", name: "Custom banner" },
        ],
      },
      agreedTerms: {
        use: "Team event",
        placement: "outdoor",
        recommendedOptions: "Use tarpaulin with grommets",
        ...({ quoteRequestId: "qr_hidden", quoteOption: "opt_hidden" } as Record<string, unknown>),
      },
    };
    const diffRows = productionSpecRows(askDiff);
    expect(diffRows).toEqual([
      { label: "Product", value: "Custom banner" },
      { label: "Quantity", value: "2" },
      { label: "Size", value: "2XL" },
      { label: "Placement", value: "Back print" },
      { label: "Use", value: "Indoor" },
      { label: "Product", value: "Custom banner" },
      { label: "Requested size", value: "24x36 in" },
      { label: "Agreed use", value: "Team event" },
      { label: "Agreed placement", value: "Outdoor" },
      { label: "Recommended options", value: "Use tarpaulin with grommets" },
    ]);
    expect(diffRows.some((row) => row.label === "Unit")).toBe(false);
    expect(JSON.stringify(diffRows)).not.toContain("qr_hidden");
    expect(JSON.stringify(diffRows)).not.toContain("opt_hidden");
    expect(orderSpecSummary({ id: "o_ask", title: "Custom banner", quantity: 1, size: "24x36 in", material: "", productionItems: [askDiff] }))
      .toBe("2 × 2XL · Back print · Indoor · Custom banner · 24x36 in · Team event · Outdoor");

    // Matching size is not shown twice.
    const askMatch: ProductionItem = {
      ...askDiff,
      structuredSpec: { size: "2xl" },
    };
    const matchRows = productionSpecRows(askMatch);
    expect(matchRows.filter((row) => /size/i.test(row.label))).toEqual([{ label: "Size", value: "2XL" }]);

    // Ask with written size and no Size choice still shows Requested size.
    const askOnlyWritten: ProductionItem = {
      ...askDiff,
      productSelection: { name: "Custom banner", mode: "ask", quantity: 2, choices: [] },
    };
    expect(productionSpecRows(askOnlyWritten)).toContainEqual({ label: "Requested size", value: "24x36 in" });

    // Ask with missing written size omits Requested size.
    const askNoSize: ProductionItem = {
      ...askDiff,
      structuredSpec: {},
    };
    expect(productionSpecRows(askNoSize).some((row) => row.label === "Requested size")).toBe(false);
  });

  it("handles omitted and malformed productSelection/agreedTerms safely without assuming dummy order.quantity", () => {
    for (const bad of [null, undefined, {}, [], "bad", 42]) {
      expect(readProductSelection({ productSelection: bad as ProductionItem["productSelection"] })).toBeNull();
      expect(readAgreedTerms({ agreedTerms: bad as ProductionItem["agreedTerms"] })).toBeNull();
    }
    // Malformed selection falls back to legacy productionSpecRows.
    expect(productionSpecRows({ ...item, productSelection: {} })).toEqual(productionSpecRows(item));

    const messyItem: ProductionItem = {
      ...previewBase,
      quantity: 1,
      productSelection: {
        name: "  Shirts  ",
        mode: "each",
        quantity: -1,
        packQty: 0,
        widthMilli: 2500,
        heightMilli: Number.NaN,
        lengthMilli: -10,
        unit: "  ",
        rush: "true" as unknown as boolean,
        choices: [
          null as unknown as { name: string },
          { group: "Size", name: "  " },
          { group: "Size", name: "2XL" },
          { group: "size", name: "2xl" },
          { group: " ", name: "White" },
        ],
      },
      agreedTerms: { use: "   ", placement: 123 as unknown as string, recommendedOptions: "" },
    };
    expect(productionSpecRows(messyItem)).toEqual([
      { label: "Product", value: "Shirts" },
      { label: "Unit", value: "Per piece" },
      { label: "Width", value: "2.5 (unit not recorded)" },
      { label: "Size", value: "2XL" },
      { label: "Option", value: "White" },
    ]);
    expect(itemOrderedQuantity(messyItem)).toBeNull();
    expect(orderSpecSummary({ id: "o_messy", title: "Shirts", quantity: 1, size: "", material: "", productionItems: [messyItem] }))
      .toBe("2.5 (unit not recorded) · 2XL · White");
    expect(orderFallbackQuantityLabel({ quantity: 1, productionItems: [messyItem] })).toBeNull();
  });

  it("derives handoff/schedule fallback quantities from stored selection, never dummy order.quantity", () => {
    const shirts: ProductionItem = {
      ...previewBase,
      quantity: 1,
      productSelection: { name: "Shirts", mode: "each", quantity: 12, choices: [{ group: "Size", name: "2XL" }] },
    };
    const packs: ProductionItem = {
      ...previewBase,
      quantity: 1,
      productSelection: { name: "Stickers", mode: "pack", quantity: 3, packQty: 50 },
    };
    const area: ProductionItem = {
      ...previewBase,
      quantity: 1,
      productSelection: { name: "Tarpaulins", mode: "area", quantity: 2, widthMilli: 2500, heightMilli: 4000, unit: "foot" },
    };
    expect(hasProductSelection({ productionItems: [shirts] })).toBe(true);
    expect(hasProductSelection({ productionItems: [item] })).toBe(false);
    expect(itemOrderedQuantity(shirts)).toBe(12);
    expect(itemOrderedQuantity(item)).toBe(2);
    expect(itemPhysicalUnits(shirts)).toBe(12);
    expect(itemPhysicalUnits(packs)).toBe(150);
    expect(itemPhysicalUnits(area)).toBe(2);
    expect(orderCapacityUnits({ quantity: 1, productionItems: [shirts, packs] })).toBe(162);
    expect(orderCapacityUnits({ quantity: 1, productionItems: [shirts, item] })).toBe(14);
    expect(orderCapacityUnits({ quantity: 500, productionItems: [item] })).toBe(500);
    expect(orderFallbackQuantityLabel({ quantity: 1, productionItems: [shirts] })).toBe("12");
    expect(orderFallbackQuantityLabel({ quantity: 1, productionItems: [packs] })).toBe("3 packs (50 per pack)");
    expect(orderFallbackQuantityLabel({ quantity: 500, productionItems: [item] })).toBe("500");
  });
});
