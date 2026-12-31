import * as api from "@/lib/api";
import { PUBLISHED_FILE_FORMATS } from "@/data/fileFormats";
import { ApiError } from "@/lib/apiErrors";
import { productChanges } from "@/lib/productChanges";
import { priceInputs, draftFrom, editForm, example, matchingExample, milli, starter, unfinishedWork, unsavedModes } from "@/lib/productForm";
import {
  categoryLabel,
  matchingProducts,
  pickerCategories,
  type Product,
  income,
  productChoices,
  productError,
  revisionTarget,
  type ProductDraft,
} from "@/lib/previewProducts";

const categoryCode = "marketing_collateral";
const type = {
  examples: ["Handouts"],
  imageUrl: null,
  usable: true,
  supplierServiceIds: ["line"],
  paperDestination: null,
  code: "flyers",
  categoryCode,
  name: "Flyers",
};
const choices = productChoices(
  {
    services: [
      { id: "line", categoryCode, dayMinutes: 480, state: "live", usable: true, expressAskPriceOnly: false },
      {
        id: "past",
        categoryCode,
        state: "withdrawn",
        usable: false,
        expressAskPriceOnly: false,
      },
      { id: "ask", categoryCode, state: "live", usable: false, expressAskPriceOnly: true },
    ],
    productTypes: [type, { ...type, categoryCode: "other", code: "outside" }],
    categories: [{ code: categoryCode, name: "Marketing", supplierServiceIds: ["line"] }],
  },
  [...PUBLISHED_FILE_FORMATS],
);
const draft: ProductDraft = {
  ...starter(null, choices.lines[0], "Key rings"),
  description: "Round",
  formatCodes: ["pdf"],
  photoFileIds: ["cover", "back"],
  productionTime: { mode: "days", minDays: 1, maxDays: 2 },
  groups: [
    {
      name: "Finish",
      kind: "spec",
      options: [
        { id: "gloss", name: "Gloss", extraMinor: 350, active: true },
        { id: "plain", name: "Plain", extraMinor: 50, active: true },
        { id: "off", name: "Other", extraMinor: 0, active: false },
      ],
    },
  ],
};
const modes: NonNullable<ProductDraft["pricing"]>[] = [
  {
    mode: "each",
    tiers: [
      { minQty: 10, priceMinor: 1234 },
      { minQty: 20, priceMinor: 999 },
    ],
  },
  { mode: "pack", priceMinor: 12345, packQty: 250 },
  { mode: "job", priceMinor: 99999999 },
  { mode: "unit", unit: "roll", priceMinor: 124 },
  { mode: "ask", printerMaxWidthFeet: 6 },
  { mode: "length", unit: "metre", minLengthMilli: 1125, priceMinor: 185 },
  { mode: "area", minWidthMilli: 2050, minHeightMilli: 1199, printerMaxWidthFeet: 4, priceMinor: 130 },
  {
    mode: "table",
    cells: [
      { id: "A", size: "Small", material: "Paper", priceMinor: 100 },
      { id: "B", size: "Large", material: "Card", priceMinor: 130 },
    ],
  },
];
it.each(modes)("preserves saved $mode rates, option IDs, measurements and files", (pricing) => {
  const original = { ...draft, pricing };
  const saved = draftFrom(editForm(original), choices);
  expect(saved).toEqual(original);
  const sample = example(saved);
  expect(sample.optionIds).toEqual(["plain"]);
  if (pricing.mode === "each") expect(sample.quantity).toBe(10);
  if (pricing.mode === "table") expect(sample.cellId).toBe("A");
  if (pricing.mode === "area") expect(sample.widthMilli).toBe(2050);
});
it.each(modes)("checks $mode draft rates against current examples without changing them", (pricing) => {
  const option = {
    ...type,
    starter: { ...draft, pricing, productionTime: draft.productionTime! },
  };
  const input = priceInputs(editForm({ ...draft, pricing })).draft;
  expect(matchingExample(input, [option])).toBe(pricing.mode === "ask" ? undefined : option);
  expect(input.pricing).toEqual(pricing);
  expect(matchingExample(input, [type])).toBeUndefined();
  if (pricing.mode === "ask") return;
  const changed =
    pricing.mode === "each"
      ? { ...pricing, tiers: pricing.tiers.map((t) => ({ ...t, minQty: t.minQty + 1 })) }
      : pricing.mode === "table"
        ? { ...pricing, cells: pricing.cells.map((c) => ({ ...c, size: "Other" })) }
        : pricing.mode === "pack"
          ? { ...pricing, packQty: 2 }
          : { ...pricing, priceMinor: 1 };
  expect(matchingExample({ ...input, pricing: changed }, [option])).toBeUndefined();
});
it("keeps only compatible services, with no fabricated photo or sale price", () => {
  expect(choices.lines.map((l) => l.id)).toEqual(["line"]);
  expect(choices.lines[0].dayMinutes).toBe(480);
  expect(choices.catalogue.map((t) => t.code)).toEqual(["flyers", "outside"]);
  expect(choices.types.map((t) => t.code)).toEqual(["flyers"]);
  const f = editForm(starter(choices.types[0], choices.lines[0]));
  expect(draftFrom(f, choices, "draft")).toMatchObject({
    pricing: { mode: "each", tiers: [] },
    photoFileIds: [],
  });
  f.description = "A4";
  f.tiers = [{ qty: "2", price: "2.50" }];
  expect(() => draftFrom(f, choices, "prices")).toThrow(/whole pesos/);
  f.tiers = [
    { qty: "4", price: "4" },
    { qty: "3", price: "3" },
  ];
  expect(() => draftFrom(f, choices, "prices")).toThrow(/increasing/);
  f.supplierServiceId = "past";
  expect(() => draftFrom(f, choices, "prices")).toThrow(/service/);
});
it("validates measurements, formats, rush and customer choices", () => {
  expect(milli("0.001")).toBe(1);
  expect(milli("1.0001")).toBe(0);
  const f = editForm({ ...draft, pricing: modes[6] });
  f.minW = "4.01";
  expect(() => draftFrom(f, choices)).toThrow(/dimensions/);
  f.minW = "1";
  f.formatCodes = ["stl"];
  expect(() => draftFrom(f, choices)).toThrow(/link/);
  f.formatCodes.push("other_link");
  f.rush = true;
  f.rushFee = "19.09";
  f.rushTime = f.time;
  expect(() => draftFrom(f, choices)).toThrow(/faster/);
  f.rushTime = { mode: "same_day", minutes: 30 };
  expect(draftFrom(f, choices).rush).toEqual({
    feeMinor: 1909,
    productionTime: { mode: "same_day", hours: 0.5 },
  });
  expect(income(draftFrom(f, choices))).toContain("₱1.80");
  f.groups[0].kind = "addon";
  expect(() => draftFrom(f, choices)).toThrow(/required/);
});
it("explains actual refusal fields and stale versions", () => {
  expect(productError(new ApiError(400, { error: "invalid_product", field: "supplierServiceId" }))).toContain(
    "eligible service",
  );
  expect(productError(new ApiError(409, { error: "product_stale" }))).toContain("Reopen");
});

it("keeps owner writes scoped and sends only the expected version and pause flag", async () => {
  const fetch = jest
    .spyOn(global, "fetch")
    .mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ item: {} }) } as Response);
  api.setTokenProvider(async () => "synthetic");
  const row = {
    submitAction: null,
    paperDestination: null,
    priceComparison: { approved: null, draft: null },
    id: "one/two",
    version: 7,
    draft,
    status: "approved" as const,
    approved: draft,
    approvedVersion: 1,
    reason: null,
    supplierId: "shop",
    paused: false,
    photos: [],
  };
  try {
    await api.previewProducts.visibility(row, true);
    await api.previewProducts.save(row, draft);
    await api.previewProducts.copy(row, "Key rings 2");
    await api.previewProducts.submit(row);
    expect(
      fetch.mock.calls.map(([url, init]) => [
        String(url).split("/me/")[1],
        init?.method,
        JSON.parse(String(init?.body)),
      ]),
    ).toEqual([
      ["preview-products/one%2Ftwo/visibility", "POST", { expectedVersion: 7, paused: true }],
      ["preview-products/one%2Ftwo", "PUT", { expectedVersion: 7, draft }],
      ["preview-products/one%2Ftwo/copy", "POST", { expectedVersion: 7, name: "Key rings 2" }],
      ["preview-products/one%2Ftwo/submit", "POST", { expectedVersion: 7 }],
    ]);
    await api.previewProducts.options();
    const step = priceInputs(editForm(draft)).draft;
    await api.previewProducts.pricePreview(step, example(step));
    expect(String(fetch.mock.calls[4][0])).toMatch(/preview-products\/options$/);
    expect(String(fetch.mock.calls[5][0])).toMatch(/preview-products\/price-preview$/);
    expect(fetch.mock.calls[5][1]?.method).toBe("POST");
    expect(JSON.parse(String(fetch.mock.calls[5][1]?.body))).toEqual({
      draft: step,
      selection: example(step),
    });
    expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ "X-GRIDGO-Role": "supplier" });
  } finally {
    api.setTokenProvider(null);
    fetch.mockRestore();
  }
});

it("matches actual names, examples and codes, and rejects paper starters", () => {
  const apparel = {
    ...type,
    name: "Custom apparel",
    code: "custom_apparel",
    examples: ["Shirts", "Uniforms"],
  };
  const mugs = { ...type, name: "Drinkware", code: "drinkware", examples: ["Mugs"] };
  for (const query of ["CustOm_apparel", "Shirts", "unif", "tshirt", "T-shirt"])
    expect(matchingProducts([apparel, mugs], query)).toEqual([apparel]);
  expect(matchingProducts([apparel, mugs], "mugs")).toEqual([mugs]);
  expect(matchingProducts([apparel, mugs], "cup")).toEqual([mugs]);
  expect(() => starter({ ...apparel, paperDestination: "plans", usable: false })).toThrow(/available/);
});

it.each(modes)("sends only the price step for $mode and preserves the sample inputs", (pricing) => {
  const noPhotos = editForm({
    ...draft,
    pricing,
    photoFileIds: [],
    formatCodes: [],
    productionTime: undefined,
    name: "",
    description: "",
  });
  const step = priceInputs(noPhotos);
  expect(step.complete).toBe(true);
  expect(step.draft).toEqual({ pricing, groups: draft.groups });
  expect(example(step.draft)).toEqual(example({ ...draft, pricing }));
});

it("omits unfinished rates but preserves real breaks, cells and stable IDs", () => {
  const tiers = editForm({ ...draft, pricing: modes[0] });
  tiers.tiers.push({ price: "", qty: "30" }, { price: "33", qty: "" });
  expect(priceInputs(tiers).draft.pricing).toEqual(modes[0]);
  const table = editForm({ ...draft, pricing: modes[7] });
  table.sizes.push("");
  table.matrix.push([
    { id: "x", price: "15" },
    { id: "y", price: "" },
  ]);
  expect(priceInputs(table).draft.pricing).toEqual(modes[7]);
  expect(() => draftFrom(table, choices, "prices")).toThrow(/material/);
  const pack = editForm({ ...draft, pricing: { mode: "pack", priceMinor: 800 } });
  expect(priceInputs(pack)).toMatchObject({
    draft: { pricing: { mode: "pack", priceMinor: 800 } },
    complete: false,
  });
});

it("compares against approved terms by threshold or cell ID, with each version's own label", () => {
  const current: Product = {
    id: "p",
    supplierId: "shop",
    draft,
    approved: draft,
    approvedVersion: 1,
    version: 2,
    status: "draft",
    paused: false,
    photos: [],
    reason: null,
    submitAction: "review",
    paperDestination: null,
    priceComparison: {
      approved: {
        mode: "each",
        rushFeeMinor: 400,
        rates: [
          { label: "3+ pieces", minQty: 3, priceMinor: 300 },
          { label: "5+ pieces", minQty: 5, priceMinor: 275 },
        ],
      },
      draft: {
        mode: "each",
        rushFeeMinor: 500,
        rates: [
          { label: "5+ pieces", minQty: 5, priceMinor: 275 },
          { label: "8+ pieces", minQty: 8, priceMinor: 200 },
        ],
      },
    },
  };
  expect(productChanges(current, choices)).toEqual([
    { label: "Rush price", old: "₱4", next: "₱5" },
    { label: "Your price", old: "3+ pieces · ₱3", next: "Off" },
    { label: "Your price", old: "Off", next: "8+ pieces · ₱2" },
  ]);
  current.priceComparison.draft = {
    mode: "pack",
    rates: [{ label: "25 per pack", priceMinor: 3500 }],
    rushFeeMinor: null,
  };
  expect(productChanges(current, choices)).toContainEqual({
    label: "Your price",
    old: "Off",
    next: "25 per pack · ₱35",
  });
  current.priceComparison = {
    approved: {
      mode: "table",
      rushFeeMinor: null,
      rates: [{ cellId: "abc", label: "A3 · Matte", priceMinor: 425 }],
    },
    draft: {
      mode: "table",
      rushFeeMinor: null,
      rates: [{ cellId: "abc", label: "A4 · Gloss", priceMinor: 500 }],
    },
  };
  expect(productChanges(current, choices)).toEqual([
    { label: "Your price", old: "A3 · Matte · ₱4.25", next: "A4 · Gloss · ₱5" },
  ]);
});

it("never strips ambiguous separators from base rates, steps, matrices, extras or rush", () => {
  for (const value of ["5,50", "1,000", "5 50", "5.50.0", "₱5,50", "-5", "5.555"]) {
    for (const index of [0, 1, 2, 7]) {
      const f = editForm({ ...draft, pricing: modes[index] });
      if (f.mode === "each") f.tiers[0].price = value;
      else if (f.mode === "table") f.matrix[0][0].price = value;
      else f.rates[f.mode] = value;
      expect(() => priceInputs(f)).toThrow(/decimal point/);
      expect(() => draftFrom(f, choices, "draft")).toThrow(/decimal point/);
    }
    const f = editForm({ ...draft, pricing: modes[2] });
    f.groups[0].options[0].extra = value;
    expect(() => priceInputs(f)).toThrow(/decimal point/);
    expect(() => draftFrom(f, choices)).toThrow(/decimal point/);
    f.groups[0].options[0].extra = "5.50";
    f.rush = true;
    f.rushTime = { mode: "same_day", minutes: 60 };
    f.rushFee = value;
    expect(() => priceInputs(f)).toThrow(/decimal point/);
    expect(() => draftFrom(f, choices, "draft")).toThrow(/decimal point/);
  }
});

it("saves exact private times without guessing the shop's working day or publishing", () => {
  const missing = { ...choices, lines: choices.lines.map((l) => ({ ...l, dayMinutes: undefined })) };
  const original: ProductDraft = {
    ...draft,
    pricing: modes[2],
    rush: { productionTime: { mode: "same_day", hours: 9 }, feeMinor: 550 },
  };
  const form = editForm(original);
  expect(draftFrom(form, missing, "draft")).toEqual(original);
  expect(() => draftFrom(form, missing)).toThrow(/Shop hours/);
  for (const code of ["production_day_length_unavailable", "invalid_schedule"])
    expect(productError(new ApiError(409, { error: code }))).toContain("Shop hours");
});

it("routes revision targets only from a structured server section, never prose", () => {
  expect(revisionTarget({ revisionSection: undefined })).toBeNull();
  expect(revisionTarget({ revisionSection: null })).toBeNull();
  expect(revisionTarget({ revisionSection: "photos" })).toBe("photos");
  expect(revisionTarget({ revisionSection: "prices" })).toBe("prices");
  expect(revisionTarget({ revisionSection: "time" })).toBe("time");
  expect(revisionTarget({ revisionSection: "files" })).toBe("files");
  expect(revisionTarget({ revisionSection: "unknown" as never })).toBeNull();
});

it.each(modes)("copies only editable starter fields into a new $mode draft", (pricing) => {
  const preset = {
    ...draft,
    name: "Sample",
    pricing,
    productionTime: draft.productionTime!,
    supplierServiceId: "other",
    categoryCode: "outside",
    subcategoryCode: "outside",
    photoFileIds: ["wrong"],
    prep: "Not a starter field",
  };
  const option = { ...type, code: "other_type", starter: preset };
  const first = starter(option, choices.lines[0]);
  expect(first).toEqual({
    name: "Sample",
    description: draft.description,
    prep: "",
    custom: false,
    pricing,
    groups: draft.groups,
    productionTime: draft.productionTime,
    formatCodes: ["pdf"],
    categoryCode,
    subcategoryCode: "other_type",
    supplierServiceId: "line",
    photoFileIds: [],
  });
  expect(first.pricing).not.toBe(pricing);
  first.groups[0].options[0].name = "Changed";
  first.formatCodes.push("png");
  const next = starter(option);
  expect(next.supplierServiceId).toBeUndefined();
  expect(next.groups[0].options[0].name).toBe("Gloss");
  expect(next.formatCodes).toEqual(["pdf"]);
  expect(() => starter({ ...option, usable: false })).toThrow(/available/);
});

it("retains tariff limits for a banner starter and for its Ask alternative", () => {
  const option = {
    ...type,
    code: "tarpaulins_outdoor_banners",
    starter: {
      name: "Tarpaulins",
      description: "Vinyl",
      groups: draft.groups,
      formatCodes: ["pdf"],
      pricing: {
        mode: "area" as const,
        priceMinor: 1500,
        minWidthMilli: 2000,
        minHeightMilli: 4000,
        printerMaxWidthFeet: 6,
      },
      productionTime: draft.productionTime!,
    },
  };
  const form = editForm(starter(option, choices.lines[0]));
  const available = { ...choices, types: [option] };
  const banner = draftFrom(form, available, "prices");
  expect(example(banner, true)).toMatchObject({ widthMilli: 3000, heightMilli: 6000 });
  expect(example(banner)).toMatchObject({ widthMilli: 2000, heightMilli: 4000 });
  expect(banner.pricing).toEqual(option.starter.pricing);
  form.width = "2";
  expect(example(draftFrom(form, available, "prices"), true).widthMilli).toBe(2000);
  form.width = "21";
  expect(() => priceInputs(form)).toThrow(/1 to 20/);
  form.mode = "ask";
  form.width = "";
  expect(() => draftFrom(form, available, "prices")).toThrow(/1 to 20/);
  form.mode = "each";
  expect(() => draftFrom(form, available, "prices")).toThrow(/square foot/);
});

it("requires whole pesos for the types GRIDGO refuses decimals on, including a reopened rate", () => {
  const available = { ...choices, types: [{ ...type, code: "business_cards", name: "Business cards" }] };
  const form = editForm({
    ...draft,
    custom: false,
    subcategoryCode: "business_cards",
    pricing: { mode: "each", tiers: [{ minQty: 100, priceMinor: 725 }] },
  });
  // The stored amount stays readable. It is never rounded for the owner.
  expect(form.tiers[0].price).toBe("7.25");
  expect(() => draftFrom(form, available, "draft")).toThrow(/whole pesos/);
  expect(() => priceInputs(form)).toThrow(/whole pesos/);
  form.tiers[0].price = "7";
  expect(draftFrom(form, available, "prices").pricing).toEqual({ mode: "each", tiers: [{ minQty: 100, priceMinor: 700 }] });
});

describe("work a draft cannot hold", () => {
  const each = editForm({ ...draft, pricing: { mode: "each", tiers: [{ minQty: 1, priceMinor: 500 }] } });
  const table = editForm({
    ...draft,
    pricing: { mode: "table", cells: [{ id: "a", size: "A4", material: "Matte", priceMinor: 3500 }] },
  });

  it("names a step without a price or a quantity, saves the rest and stops Next", () => {
    const f = { ...each, tiers: [...each.tiers, { qty: "100", price: "" }, { qty: "", price: "4" }, { qty: "", price: "" }] };
    const { gaps, rest } = unfinishedWork(f);
    expect(gaps).toEqual(["Step 2 (from 100) has no price.", "Step 3 (₱4) has no quantity."]);
    expect(draftFrom(rest, choices, "draft").pricing).toEqual({ mode: "each", tiers: [{ minQty: 1, priceMinor: 500 }] });
    expect(() => draftFrom({ ...f, tiers: f.tiers.slice(0, 2) }, choices, "prices")).toThrow(/Step 2 \(from 100\) has no price/);
    // A half step does not hide the sample total for the finished ones.
    expect(priceInputs(f).complete).toBe(true);
  });

  it("names sizes, materials and prices that have no partner", () => {
    const f = {
      ...table,
      sizes: ["A4", "A3", ""],
      materials: ["Matte", "Gloss"],
      matrix: [
        [{ id: "a", price: "35" }, { id: "b", price: "" }],
        [{ id: "c", price: "" }, { id: "d", price: "" }],
        [{ id: "e", price: "70" }, { id: "f", price: "" }],
      ],
    };
    const { gaps, rest } = unfinishedWork(f);
    expect(gaps).toEqual(["Size A3 has no price.", "Size 3 has no name (₱70).", "Material Gloss has no price."]);
    expect(draftFrom(rest, choices, "draft").pricing).toEqual({
      mode: "table",
      cells: [{ id: "a", size: "A4", material: "Matte", priceMinor: 3500 }],
    });
    expect(() => draftFrom({ ...f, sizes: ["A4", "A3", "A2"] }, choices, "prices")).toThrow(/Size A3 has no price/);
  });

  it("allows an unavailable cell and an untouched new form without a warning", () => {
    const f = { ...table, sizes: ["A4", "A3"], materials: ["Matte", "Gloss"], matrix: [
      [{ id: "a", price: "35" }, { id: "b", price: "40" }],
      [{ id: "c", price: "70" }, { id: "d", price: "" }],
    ] };
    expect(unfinishedWork(f).gaps).toEqual([]);
    expect(draftFrom(f, choices, "prices").pricing).toMatchObject({ cells: [{ id: "a" }, { id: "b" }, { id: "c" }] });
    expect(unfinishedWork(editForm(starter({ ...type, code: "drinkware" }, choices.lines[0]))).gaps).toEqual([]);
    expect(unfinishedWork(editForm(starter({ ...type, code: "posters_standees" }, choices.lines[0]))).gaps).toEqual([]);
  });

  it("lists what rush still needs and never keeps half of it", () => {
    const day = { mode: "same_day" as const, minutes: 120 };
    expect(unfinishedWork({ ...each, rush: true }).gaps).toEqual(["Rush needs a rush time and a fee."]);
    expect(unfinishedWork({ ...each, time: null, rush: true, rushTime: day, rushFee: "50" }).gaps).toEqual([
      "Rush needs a usual ready time.",
    ]);
    const ask = unfinishedWork({ ...each, mode: "ask", rush: true, rushTime: day, rushFee: "50" });
    expect(ask.gaps).toEqual([expect.stringMatching(/Rush times and fees are not kept/)]);
    expect(draftFrom(unfinishedWork({ ...each, rush: true }).rest, choices, "draft").rush).toBeUndefined();
    const whole = unfinishedWork({ ...each, rush: true, rushTime: day, rushFee: "50" });
    expect(whole.gaps).toEqual([]);
    expect(draftFrom(whole.rest, choices, "draft").rush?.feeMinor).toBe(5000);
  });

  it("keeps refusing a wrong amount instead of offering to drop it", () => {
    const { gaps, rest } = unfinishedWork({ ...each, tiers: [{ qty: "1", price: "5,50" }] });
    expect(gaps).toEqual([]);
    expect(() => draftFrom(rest, choices, "draft")).toThrow(/decimal point/);
  });
});

describe("the plan's picker order and labels", () => {
  const taxonomy = [
    ["marketing_collateral", "Marketing & Promotional Collateral"],
    ["corporate_event_merch", "Corporate & Event Merchandise"],
    ["new_category", "Eco prints"],
    ["recognition_awards_signage", "Recognition, Awards & Signage"],
    ["specialized_prototyping", "Specialized & Prototyping Services"],
    ["document_publication", "Documents & Publications"],
  ].map(([code, name]) => ({ code, name, supplierServiceIds: [] }));

  it("shortens and orders the known categories and keeps any other one", () => {
    expect(pickerCategories(taxonomy).map((c) => c.label)).toEqual([
      "Paper",
      "Marketing",
      "Merchandise",
      "Awards",
      "Specialty",
      "Eco prints",
    ]);
    expect(pickerCategories([]).map((c) => c.label)).toEqual(["Paper"]);
    expect(categoryLabel("recognition_awards_signage", "Long", true)).toBe("Awards and signs");
    expect(categoryLabel("new_category", "Eco prints", true)).toBe("Eco prints");
  });

  it("lists the plan's products first, keeps every other type and the same order in search", () => {
    const codes = ["posters_standees", "flyers", "risograph", "business_cards", "tarpaulins_outdoor_banners", "custom_apparel", "drinkware"];
    const productTypes = codes.map((code) => ({ ...type, code, name: code.replace(/_/g, " ") }));
    const { catalogue } = productChoices({ services: [], categories: taxonomy, productTypes }, []);
    const order = ["custom_apparel", "tarpaulins_outdoor_banners", "business_cards", "flyers", "drinkware", "posters_standees", "risograph"];
    expect(catalogue.map((t) => t.code)).toEqual(order);
    expect(productTypes.map((t) => t.code)).toEqual(codes);
    expect(matchingProducts(catalogue, "s").map((t) => t.code)).toEqual(
      order.filter((code) => matchingProducts(catalogue, "s").some((t) => t.code === code)),
    );
  });
});

it("counts the prices each other way to charge would lose", () => {
  const f = editForm({
    ...draft,
    pricing: {
      mode: "table",
      cells: [
        { id: "a", size: "A4", material: "Matte", priceMinor: 500 },
        { id: "b", size: "A3", material: "Matte", priceMinor: 900 },
      ],
    },
  });
  expect(unsavedModes(f)).toEqual([]);
  const other = { ...f, mode: "ask" as const, rates: { pack: "85" } };
  expect(unsavedModes(other)).toEqual([
    "Size and material: 2 prices will be removed.",
    "Per pack: 1 price will be removed.",
  ]);
  // Unpriced starting rows of an unused way to charge are not work.
  expect(unsavedModes({ ...editForm({ ...draft, pricing: { mode: "ask" } }), mode: "job" })).toEqual([]);
});

it("uses the picker's short names in What changed", () => {
  const named = {
    ...choices,
    catalogue: [
      ...choices.catalogue,
      { ...type, code: "custom_apparel", name: "Custom Apparel", starter: { name: "Shirts" } as never },
    ],
  };
  const changes = productChanges(
    {
      approved: { ...draft, custom: false, subcategoryCode: "flyers", categoryCode },
      draft: { ...draft, custom: false, subcategoryCode: "custom_apparel", categoryCode: "awards" },
      priceComparison: { approved: null, draft: null },
    } as Product,
    named,
  );
  expect(changes).toContainEqual({ label: "Product type", old: "Flyers", next: "Shirts" });
  expect(changes).toContainEqual({
    label: "Category",
    old: categoryLabel(categoryCode, "x"),
    next: categoryLabel("awards", "awards"),
  });
  expect(categoryLabel(categoryCode, "x")).toBe("Marketing");
});

it("names setup entered without a price, and only what the save would lose", () => {
  const base = editForm({ ...draft, pricing: { mode: "job", priceMinor: 500 } });
  expect(unsavedModes(base)).toEqual([]);
  expect(
    unsavedModes({
      ...base,
      tiers: [{ qty: "1", price: "" }, { qty: "100", price: "" }],
      sizes: ["A4", "A3", ""],
      materials: ["Matte"],
      matrix: [[{ id: "a", price: "35" }], [{ id: "b", price: "" }], [{ id: "c", price: "" }]],
      minW: "2",
      pack: "50",
      unit: "Ream",
      lengthUnit: "foot",
      minLength: "1",
      width: "4",
    }),
  ).toEqual([
    "Per piece: quantity 100 will be removed.",
    "Per square foot: smallest size will be removed.",
    "Size and material: 1 price; size A3 will be removed.",
    "Per pack: pieces in each pack will be removed.",
    "Per metre or foot: shortest length; feet as the unit will be removed.",
    "My own unit: unit name will be removed.",
    "Printer width will be removed.",
  ]);
  // A quote-only product keeps the printer width it shares with square feet.
  expect(unsavedModes({ ...base, mode: "ask", rates: {}, width: "4" })).toEqual([]);
});

it.each([
  { mode: "each", tiers: [] },
  { mode: "table", cells: [] },
  { mode: "area", printerMaxWidthFeet: 4, minWidthMilli: 2000 },
  { mode: "length", unit: "foot", minLengthMilli: 1000 },
  { mode: "pack", packQty: 50 },
  { mode: "unit", unit: "Ream" },
  { mode: "ask", printerMaxWidthFeet: 6 },
] as const)("keeps an unpriced $mode draft from the dashboard as it was saved", (saved) => {
  const pricing = structuredClone(saved) as unknown as NonNullable<ProductDraft["pricing"]>;
  const f = editForm({ ...draft, pricing });
  expect(unsavedModes(f)).toEqual([]);
  expect(draftFrom(f, choices, "draft").pricing).toEqual(pricing);
  // Only entered setup is listed once another way to charge is chosen.
  const empty = saved.mode === "each" || saved.mode === "table";
  expect(unsavedModes({ ...f, mode: "job" })).toHaveLength(empty ? 0 : saved.mode === "area" ? 2 : 1);
});
