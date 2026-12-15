/**
 * Fixture matching the `GET /me/add-products` projection in gridgo-api
 * (`origin/dev` PR #569 + catalogue revision 2 PR #574,
 * `docs/PRODUCT_TEMPLATES_API.md` → "Add products catalogue",
 * `src/add-products.js` `addProductsCatalogue`).
 *
 * Services come from `add_products_services` and expose `id`, `version` and
 * `goLive` (never `templateId` / `templateVersion` or `active`).
 */

type FixtureRow = {
  key: string;
  label: string;
  hint: string | null;
  renamable?: boolean;
  express?: Record<string, unknown>;
};

type FixtureCol = {
  key: string;
  label: string;
  hint: string | null;
  express?: Record<string, unknown>;
};

type FixtureExtra = {
  key: string;
  label: string;
  values: { key: string; label: string; hint: string | null }[];
};

type FixtureTable = {
  title: string;
  subtitle: string;
  rowHeader: string;
  rows: FixtureRow[];
  columns: FixtureCol[];
  extraAxis: FixtureExtra | null;
  notes: string[];
  priceNote: { title: string | null; body: string } | null;
};

const PRICE_NOTE = {
  title: "These are base prices",
  body: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
};

// Documents and Plans are fixed-price Express (CEO Q4, wording verbatim from server).
const FIXED_PRICE_NOTE = {
  title: null,
  body: "Clients pay these prices. You can lower a price in chat anytime. Big jobs above the limit can be talked over in chat.",
};

const row = (key: string, label: string, hint: string | null = null, extra: Partial<FixtureRow> = {}): FixtureRow => ({
  key,
  label,
  hint,
  ...extra,
});

const col = (key: string, label: string, hint: string | null = null, extra: Partial<FixtureCol> = {}): FixtureCol => ({
  key,
  label,
  hint,
  ...extra,
});

/** Mirrors `derivedOptions` in gridgo-api `src/add-products.js`. */
function deriveFixtureOptions(table: FixtureTable) {
  const extras = table.extraAxis?.values ?? [null];
  const repeated = new Set(
    table.rows
      .filter((r, i) => table.rows.findIndex((o) => o.label === r.label) !== i)
      .map((r) => r.label),
  );
  const rowLabel = (r: FixtureRow) => (repeated.has(r.label) && r.hint ? `${r.label} (${r.hint})` : r.label);
  const options: { key: string; label: string; axes: { row: string; column: string; extra?: string } }[] = [];
  for (const extra of extras) {
    for (const r of table.rows) {
      for (const c of table.columns) {
        options.push({
          key: [r.key, c.key, ...(extra ? [extra.key] : [])].join("."),
          label: [extra?.label, rowLabel(r), c.label].filter(Boolean).join(" / "),
          axes: { row: r.key, column: c.key, ...(extra ? { extra: extra.key } : {}) },
        });
      }
    }
  }
  return options;
}

function openService<T extends { table: FixtureTable }>(
  fields: T & {
    id: string;
    subcategoryCode: string;
    categoryCode: string;
    name: string;
    subtitle: string;
    symbol: string;
    sortOrder: number;
    express?: "documents" | "plans" | null;
    tabs?: unknown[] | null;
    units: Record<string, unknown>;
    minimumOrder?: { default: number; word: string; hint: string | null } | null;
    readyChips?: { choices: string[]; default: string } | null;
    expressReadyMinutes?: { choices: number[]; sameDay: boolean; default: number | "same_day" } | null;
    goLive?: "auto" | "review";
  },
) {
  return {
    version: 1,
    status: "open" as const,
    express: null,
    tabs: null,
    bigOrderLimit: null,
    minimumOrder: null,
    readyChips: null,
    expressReadyMinutes: null,
    goLive: "review" as const,
    addedItemIds: [] as string[],
    // GRIDGO always sends both lists (an absent one proves nothing, review C1).
    added: [] as { id: string; version: number; status: string; holds: unknown[] }[],
    // GRIDGO's service-line answer (server part 4): one line in the category.
    serviceLine: { status: "ready" as "ready" | "choose" | "missing", supplierServiceIds: [`svc_${fields.categoryCode}`] },
    ...fields,
    options: deriveFixtureOptions(fields.table),
  };
}

function soonService(
  id: string,
  subcategoryCode: string,
  categoryCode: string,
  sortOrder: number,
  name: string,
  subtitle: string,
  symbol: string,
) {
  return {
    id,
    version: 1,
    subcategoryCode,
    categoryCode,
    status: "soon" as const,
    name,
    subtitle,
    symbol,
    sortOrder,
    express: null,
    tabs: null,
    bigOrderLimit: null,
    table: null,
    units: null,
    minimumOrder: null,
    readyChips: null,
    expressReadyMinutes: null,
    goLive: "review" as const,
    options: [],
    addedItemIds: [] as string[],
    // GRIDGO always sends both lists (an absent one proves nothing, review C1).
    added: [] as { id: string; version: number; status: string; holds: unknown[] }[],
    serviceLine: { status: "ready" as "ready" | "choose" | "missing", supplierServiceIds: [`svc_${categoryCode}`] },
  };
}

export const SAMPLE_ADD_PRODUCTS_PAYLOAD = {
  categories: [
    {
      code: "document_publication",
      name: "Documents & Publications",
      shortName: "Documents & Publications",
      subtitle: "Document printing, ID photos",
      symbol: "document",
      sortOrder: 10,
      status: "open",
      openCount: 2,
      soonCount: 3,
    },
    {
      code: "marketing_collateral",
      name: "Marketing & Promotional Collateral",
      shortName: "Marketing & Promotional",
      subtitle: "Flyers, Brochures, Stickers, Business cards",
      symbol: "megaphone",
      sortOrder: 20,
      status: "open",
      openCount: 4,
      soonCount: 2,
    },
    {
      code: "specialized_prototyping",
      name: "Specialized & Prototyping Services",
      shortName: "Specialized & Prototyping",
      subtitle: "Plans (Whiteprint, Blueprint)",
      symbol: "plans",
      sortOrder: 30,
      status: "open",
      openCount: 1,
      soonCount: 0,
    },
    {
      code: "corporate_event_merch",
      name: "Corporate & Event Merchandise",
      shortName: "Corporate & Event Merchandise",
      subtitle: "Shirts",
      symbol: "shirt",
      sortOrder: 40,
      status: "open",
      openCount: 1,
      soonCount: 1,
    },
    {
      code: "recognition_awards_signage",
      name: "Recognition, Awards & Signage",
      shortName: "Recognition, Awards & Signage",
      subtitle: "Certificates, trophies, signage",
      symbol: "trophy",
      sortOrder: 50,
      status: "soon",
      openCount: 0,
      soonCount: 0,
    },
  ],
  services: [
    openService({
      id: "ap_document_printing",
      subcategoryCode: "document_printing",
      categoryCode: "document_publication",
      name: "Document printing",
      subtitle: "A4, Short, Long, A3 · B&W or colour",
      symbol: "document",
      sortOrder: 10,
      express: "documents",
      goLive: "auto",
      table: {
        title: "Your base prices",
        subtitle: "Price per page, whole pesos. Leave a box empty if you don't print it.",
        rowHeader: "Per page",
        rows: [
          row("bw", "B&W", "black text", { express: { tiers: ["bw"] } }),
          row("light", "Light colour", null, { express: { tiers: ["light"] } }),
          row("full", "Full colour", null, { express: { tiers: ["full"] } }),
        ],
        columns: [
          col("a4", "A4", null, { express: { papers: ["a4"] } }),
          col("short", "Short", null, { express: { papers: ["short"] } }),
          col("long", "Long", null, { express: { papers: ["long"] } }),
          col("a3", "A3", null, { express: { papers: ["a3"] } }),
        ],
        extraAxis: null,
        notes: [
          "Two-sided prints cost two pages.",
          "GRIDGO checks each page's colour, so students pay B&W for pages without colour.",
          "Every filled box takes Express orders. You can change prices anytime from Home.",
        ],
        priceNote: FIXED_PRICE_NOTE,
      },
      units: { fixed: "page", choices: [], default: "page", allowOther: false },
      expressReadyMinutes: { choices: [15, 30, 60, 120], sameDay: false, default: 15 },
    }),
    openService({
      id: "ap_id_photos",
      subcategoryCode: "id_photos",
      categoryCode: "document_publication",
      name: "ID photos",
      subtitle: "1×1, 2×2, passport",
      symbol: "id_photo",
      sortOrder: 20,
      table: {
        title: "Your base prices",
        subtitle: "Whole pesos. Leave a box empty if you don't offer it.",
        rowHeader: "Size",
        rows: [
          row("1x1", "1×1", "set of 8"),
          row("2x2", "2×2", "set of 4"),
          row("passport", "Passport", "35×45 mm, set of 4"),
          row("mixed_set", "Mixed set", "4 pcs 1×1 + 2 pcs 2×2"),
        ],
        columns: [col("print_my_photo", "Print my photo"), col("shoot_in_shop", "Shoot in shop")],
        extraAxis: null,
        notes: ['"Print my photo" = student uploads a photo. "Shoot in shop" = student comes in for the photo.'],
        priceNote: PRICE_NOTE,
      },
      units: { fixed: null, choices: [{ code: "set" }, { code: "pc" }], default: "set", allowOther: true },
      readyChips: { choices: ["same_day", "next_day"], default: "same_day" },
    }),
    soonService("ap_booklets", "booklets", "document_publication", 30, "Booklets", "Saddle, ring, soft bound", "booklet"),
    soonService("ap_risograph", "risograph", "document_publication", 40, "Risograph printing", "Bulk copies", "printer"),
    soonService("ap_binding_hardbound", "binding_hardbound", "document_publication", 50, "Binding & hardbound", "Thesis, hardbound", "binding"),
    openService({
      id: "ap_flyers",
      subcategoryCode: "flyers",
      categoryCode: "marketing_collateral",
      name: "Flyers",
      subtitle: "A6 to A4, one or two sides",
      symbol: "flyer",
      sortOrder: 110,
      table: {
        title: "Your base prices",
        subtitle: "Full colour, whole pesos. Leave a box empty if you don't make it.",
        rowHeader: "Size",
        rows: [
          row("a6", "A6", "postcard size"),
          row("a5", "A5", "half of A4"),
          row("a4", "A4", "whole sheet"),
          row("short", "Short", "8.5 × 11 in"),
        ],
        columns: [col("one_side", "One side"), col("two_sides", "Two sides")],
        extraAxis: null,
        notes: [],
        priceNote: PRICE_NOTE,
      },
      units: {
        fixed: null,
        choices: [{ code: "pc" }, { code: "pack", packQty: 100, editable: true }],
        default: "pack",
        allowOther: true,
      },
      minimumOrder: { default: 100, word: "pcs", hint: "Smallest order you take" },
      readyChips: { choices: ["next_day", "2_3_days", "4_7_days"], default: "2_3_days" },
    }),
    openService({
      id: "ap_brochures",
      subcategoryCode: "brochures",
      categoryCode: "marketing_collateral",
      name: "Brochures",
      subtitle: "Bi-fold, tri-fold, company profile",
      symbol: "brochure",
      sortOrder: 120,
      table: {
        title: "Your base prices",
        subtitle: "A4, full colour both sides. Folding included. Leave a box empty if you don't make it.",
        rowHeader: "Size",
        rows: [
          row("bi_fold", "Bi-fold", "folded in 2"),
          row("tri_fold", "Tri-fold", "folded in 3"),
          row("z_fold", "Z-fold", "folded like a Z"),
          row("company_profile", "Company profile", "stapled, up to 8 pages"),
        ],
        columns: [col("matte_150gsm", "Matte 150gsm"), col("glossy", "Glossy")],
        extraAxis: null,
        notes: [],
        priceNote: PRICE_NOTE,
      },
      units: {
        fixed: null,
        choices: [{ code: "pc" }, { code: "pack", packQty: 100, editable: true }],
        default: "pack",
        allowOther: true,
      },
      minimumOrder: { default: 100, word: "pcs", hint: "Smallest order you take" },
      readyChips: { choices: ["next_day", "2_3_days", "4_7_days"], default: "2_3_days" },
    }),
    openService({
      id: "ap_stickers",
      subcategoryCode: "stickers_packaging_labels",
      categoryCode: "marketing_collateral",
      name: "Stickers & labels",
      subtitle: "Sheets, vinyl, die-cut",
      symbol: "sticker",
      sortOrder: 130,
      tabs: [
        { key: "per_sheet", label: "Per sheet", hint: "fixed price", status: "open" },
        {
          key: "per_logo",
          label: "Per logo",
          hint: "ask price",
          status: "soon",
          minimumOrder: { default: 100, word: "logos", hint: "You can change this any time" },
        },
      ],
      table: {
        title: "Stickers",
        subtitle: "Set one or both ways to sell.",
        rowHeader: "Sticker",
        rows: [
          row("matte_paper", "Matte paper", "sticker paper"),
          row("glossy_paper", "Glossy paper", "sticker paper"),
          row("vinyl", "Vinyl", "waterproof"),
          row("clear", "Clear", "see-through"),
        ],
        columns: [col("print_only", "Print only"), col("kiss_cut", "Kiss cut"), col("die_cut", "Die cut")],
        extraAxis: {
          key: "sheet_size",
          label: "Sheet size",
          values: [row("a4", "A4"), row("a3", "A3")],
        },
        notes: ["Kiss cut stays on the sheet, peel off. Die cut is cut out one by one."],
        priceNote: PRICE_NOTE,
      },
      units: { fixed: "sheet", choices: [], default: "sheet", allowOther: false },
      minimumOrder: { default: 1, word: "sheets", hint: "Per order" },
      readyChips: { choices: ["next_day"], default: "next_day" },
    }),
    openService({
      id: "ap_business_cards",
      subcategoryCode: "business_cards",
      categoryCode: "marketing_collateral",
      name: "Business cards",
      subtitle: "Standard, matte, glossy, textured",
      symbol: "business_card",
      sortOrder: 140,
      table: {
        title: "Your base prices",
        subtitle: "Whole pesos. Leave a box empty if you don't make it.",
        rowHeader: "Size",
        rows: [
          row("standard", "Standard"),
          row("matte", "Matte"),
          row("glossy", "Glossy"),
          row("textured", "Textured"),
        ],
        columns: [col("one_side", "One side"), col("two_sides", "Two sides")],
        extraAxis: null,
        notes: [],
        priceNote: PRICE_NOTE,
      },
      units: {
        fixed: null,
        choices: [{ code: "pc" }, { code: "box", packQty: 100, editable: true }],
        default: "box",
        allowOther: true,
      },
      minimumOrder: { default: 100, word: "pcs", hint: "Smallest order you take" },
      readyChips: { choices: ["same_day", "next_day", "2_3_days"], default: "2_3_days" },
    }),
    soonService("ap_posters_standees", "posters_standees", "marketing_collateral", 150, "Posters & standees", "Large prints, roll-up stands", "standee"),
    soonService("ap_tarpaulins_banners", "tarpaulins_outdoor_banners", "marketing_collateral", 160, "Tarpaulins & banners", "Eco-solvent, UV", "banner"),
    openService({
      id: "ap_plans",
      subcategoryCode: "blueprint_cad_plotting",
      categoryCode: "specialized_prototyping",
      name: "Plans",
      subtitle: "Whiteprint, Blueprint",
      symbol: "plans",
      sortOrder: 210,
      express: "plans",
      goLive: "auto",
      table: {
        title: "Your base prices",
        subtitle: "Price per sheet, whole pesos. Leave a box empty if you don't make it.",
        rowHeader: "Per sheet",
        rows: [
          row("whiteprint_bw", "Whiteprint", "B&W lines", { renamable: true, express: { planType: "whiteprint", tiers: ["bw"] } }),
          row("whiteprint_colour", "Whiteprint", "colour lines", { renamable: true, express: { planType: "whiteprint", tiers: ["colour"] } }),
          row("blue_ink", "Blue ink", "on white paper", { renamable: true, express: { planType: "blue_ink", tiers: ["blue"] } }),
          row("blue_paper", "Blue paper", null, { renamable: true, express: { planType: "blue_paper", tiers: ["blue"] } }),
        ],
        columns: [
          col("a2_20x30", "A2", "20×30", { express: { sizes: ["a2", "20x30"] } }),
          col("a1_24x36", "A1", "24×36", { express: { sizes: ["a1", "24x36"] } }),
          col("30x40", "30×40", "in", { express: { sizes: ["30x40"] } }),
          col("a0", "A0", "36×42", { express: { sizes: ["a0", "36x42"] } }),
        ],
        extraAxis: null,
        notes: [
          "Tap a name to add what you call it. Students see your name and the type.",
          "A2 and 20×30 share one price, same for A1 and 24×36.",
          "Plans print on one side. Every filled box takes Express orders.",
        ],
        priceNote: FIXED_PRICE_NOTE,
      },
      units: { fixed: "sheet", choices: [], default: "sheet", allowOther: false },
      expressReadyMinutes: { choices: [30, 60, 120], sameDay: true, default: 60 },
    }),
    openService({
      id: "ap_shirts",
      subcategoryCode: "custom_apparel",
      categoryCode: "corporate_event_merch",
      name: "Shirts",
      subtitle: "Plain, sport, office",
      symbol: "shirt",
      sortOrder: 310,
      table: {
        title: "Your base prices",
        subtitle: "Price per shirt, shirt and full colour print included. Leave a box empty if you don't make it.",
        rowHeader: "Shirt",
        rows: [
          row("plain_shirt", "Plain shirt", "T-shirt, 220 GSM"),
          row("sport_shirt", "Sport shirt", "dri-fit, sublimation"),
          row("office_shirt", "Office shirt", "polo or uniform"),
        ],
        columns: [col("front_only", "Front only"), col("front_back", "Front + back")],
        extraAxis: null,
        notes: ["Sizes S to XL. 2XL and up, or the client's own shirt: talk in chat."],
        priceNote: PRICE_NOTE,
      },
      units: {
        fixed: null,
        choices: [{ code: "shirt" }, { code: "dozen", packQty: 12, editable: false }],
        default: "shirt",
        allowOther: true,
      },
      minimumOrder: { default: 1, word: "shirts", hint: "Smallest order you take" },
      readyChips: { choices: ["next_day", "2_3_days", "4_7_days"], default: "4_7_days" },
    }),
    soonService("ap_jackets", "custom_apparel", "corporate_event_merch", 320, "Jackets", "Hoodies, windbreakers, varsity", "jacket"),
  ],
  readyTimes: [
    { code: "same_day", label: "Same day", productionTime: { mode: "same_day", hours: 2 } },
    { code: "next_day", label: "Next working day", productionTime: { mode: "days", minDays: 1, maxDays: 1 } },
    { code: "2_3_days", label: "2–3 working days", productionTime: { mode: "days", minDays: 2, maxDays: 3 } },
    { code: "4_7_days", label: "4–7 working days", productionTime: { mode: "days", minDays: 4, maxDays: 7 } },
  ],
};
