import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { ADD_PRODUCTS_COPY, lineChoiceFor, normalizeAddProducts, type AddProductsCatalogue, type AddProductsService } from "@/lib/addProducts";
import { defaultServiceDraft, hydrateServiceDraft, type ServicePriceDraft } from "@/lib/addProductsPricing";
import { SERVER, clone } from "@/lib/__fixtures__/addProductsServerFixtures";
import {
  DEFAULT_FILES_CHOICE,
  buildSaveBody,
  currentFilesChoice,
  formatCodesForService,
  judgeAttempt,
  listingMatchesSent,
  resolveFilesChoice,
  reviewGoLiveLine,
  visitGoesLiveAtSave,
  type ServiceEvidence,
  chosenExpressReady,
  expressReadyChoices,
  expressReadyLabel,
  filesClientsSee,
  readSaveResult,
  refusalDismissCount,
  refusedOptionKey,
  summaryRow,
  toggleFormat,
  unshownPricesLine,
  type SaveBody,
} from "@/lib/addProductsSave";
import { ApiError, SERVICE_LINE_MISSING_MESSAGE, addProductsRefusal } from "@/lib/apiErrors";

const catalogue = normalizeAddProducts(SAMPLE_ADD_PRODUCTS_PAYLOAD);
const svc = (id: string): AddProductsService => catalogue.services.find((s) => s.id === id)!;
const LINES = [
  { id: "svc_document_publication", categoryCode: "document_publication", state: "live", version: 3, acceptedFormats: [] },
  { id: "svc_specialized_prototyping", categoryCode: "specialized_prototyping", state: "live", version: 1, acceptedFormats: [] },
  { id: "svc_marketing_collateral", categoryCode: "marketing_collateral", state: "live", version: 7, acceptedFormats: [] },
];

function draftWith(service: AddProductsService, cells: Record<string, string>, extra: Partial<ServicePriceDraft> = {}) {
  const base = defaultServiceDraft(service);
  const prices = Object.entries(cells).map(([optionKey, pesos]) => ({ optionKey, priceMinor: Number(pesos) * 100 }));
  return { ...base, cellInputs: cells, prices, ...extra };
}

describe("Files you accept", () => {
  it("starts with the reference's ticks and says them the way the reference does", () => {
    expect(DEFAULT_FILES_CHOICE).toEqual({
      mode: "same_for_all",
      formatCodes: ["pdf", "docx", "jpeg", "png", "canva_link", "google_drive"],
    });
    expect(filesClientsSee(DEFAULT_FILES_CHOICE.formatCodes)).toBe("PDF, Word, JPG, PNG · Canva, Drive");
  });

  it("keeps the drawn order whatever order chips are ticked in", () => {
    let codes = toggleFormat([], "we_transfer");
    codes = toggleFormat(codes, "psd");
    codes = toggleFormat(codes, "pdf");
    expect(codes).toEqual(["pdf", "psd", "we_transfer"]);
    expect(filesClientsSee(codes)).toBe("PDF, PSD · WeTransfer");
    expect(toggleFormat(codes, "psd")).toEqual(["pdf", "we_transfer"]);
    expect(filesClientsSee([])).toBe("None yet");
  });
});

describe("Review: Express ready times and the summary", () => {
  it("offers GRIDGO's minutes, and Same day only where GRIDGO offers it", () => {
    expect(expressReadyChoices(svc("ap_document_printing"))).toEqual([15, 30, 60, 120]);
    expect(expressReadyChoices(svc("ap_plans"))).toEqual([30, 60, 120, "same_day"]);
    expect(expressReadyChoices(svc("ap_flyers"))).toEqual([]);
    expect([15, 30, 60, 120, "same_day" as const].map(expressReadyLabel)).toEqual([
      "15 min",
      "30 min",
      "1 hour",
      "2 hours",
      "Same day",
    ]);
  });

  it("counts and prices from exactly the boxes that will be sent", () => {
    const docs = svc("ap_document_printing");
    const draft = draftWith(docs, { "bw.a4": "3", "bw.short": "4", "full.a4": "15" });
    expect(summaryRow(docs, draft, catalogue.readyTimes).details).toBe("3 prices · from ₱3 · 15 min");
    const plans = svc("ap_plans");
    const plansDraft = draftWith(plans, { "whiteprint_bw.a0": "20" }, { expressReadyTime: "same_day" });
    expect(summaryRow(plans, plansDraft, catalogue.readyTimes).details).toBe("1 price · from ₱20 · Same day");
    const flyers = svc("ap_flyers");
    expect(summaryRow(flyers, draftWith(flyers, { "a5.one_side": "450" }), catalogue.readyTimes).details).toBe(
      "1 price · from ₱450 · 2–3 days",
    );
    expect(summaryRow(flyers, defaultServiceDraft(flyers), catalogue.readyTimes).details).toBe("0 prices · 2–3 days");
  });

  it("falls back to GRIDGO's default when a chosen time is no longer offered", () => {
    const docs = svc("ap_document_printing");
    expect(chosenExpressReady(docs, draftWith(docs, {}, { expressReadyTime: "same_day" }))).toBe(15);
  });
});

describe("the save body", () => {
  it("builds one body from the route only, never from every draft", () => {
    const docs = svc("ap_document_printing");
    const plans = svc("ap_plans");
    const drafts = {
      ap_document_printing: draftWith(docs, { "bw.a4": "3" }, { expressReadyTime: 30 }),
      // A Plans draft left behind after unticking the pair.
      ap_plans: draftWith(plans, { "whiteprint_bw.a0": "20" }),
    };
    const built = buildSaveBody({ sequence: [docs], drafts, files: DEFAULT_FILES_CHOICE, lines: LINES });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body.services.map((s) => s.addProductsServiceId)).toEqual(["ap_document_printing"]);
    expect(built.body.services[0]).toEqual({
      addProductsServiceId: "ap_document_printing",
      prices: [{ optionKey: "bw.a4", priceMinor: 300 }],
      unit: { code: "page" },
      readyTime: 30,
      files: { mode: "same_for_all" },
    });
  });

  it("sends Same for all my services through acceptedFormats with every line at its version", () => {
    const flyers = svc("ap_flyers");
    const built = buildSaveBody({
      sequence: [flyers],
      drafts: { ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }) },
      files: DEFAULT_FILES_CHOICE,
      lines: LINES,
    });
    if (!built.ok) throw new Error("refused");
    expect(built.body.acceptedFormats).toEqual({
      formatCodes: ["pdf", "docx", "jpeg", "png", "canva_link", "google_drive"],
      expectedVersions: { svc_document_publication: 3, svc_specialized_prototyping: 1, svc_marketing_collateral: 7 },
    });
    expect(built.body.services[0]).toEqual({
      addProductsServiceId: "ap_flyers",
      prices: [{ optionKey: "a5.two_sides", priceMinor: 65000 }],
      unit: { code: "pack", packQty: 100 },
      minimumOrder: { pieces: 100 },
      readyTime: "2_3_days",
      files: { mode: "same_for_all" },
    });
  });

  it("keeps Just this service on the listings it saves, with no shop-wide set", () => {
    const flyers = svc("ap_flyers");
    const built = buildSaveBody({
      sequence: [flyers],
      drafts: { ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }) },
      files: { mode: "just_this", formatCodes: ["pdf", "we_transfer"] },
      lines: LINES,
    });
    if (!built.ok) throw new Error("refused");
    expect(built.body.acceptedFormats).toBeUndefined();
    expect(built.body.services[0].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "we_transfer"] });
  });

  it("maps an Other unit to GRIDGO's other code and names every renamable row", () => {
    const flyers = svc("ap_flyers");
    const custom = draftWith(flyers, { "a4.one_side": "900" }, {
      unit: { code: "custom", customName: "Ream", packQty: 500 },
      minimumOrderPieces: 500,
    });
    const plans = svc("ap_plans");
    const named = draftWith(plans, { "blue_paper.a1_24x36": "60" }, { rowNames: { blue_paper: "Blueprint" } });
    const built = buildSaveBody({
      sequence: [flyers, plans],
      drafts: { ap_flyers: custom, ap_plans: named },
      files: DEFAULT_FILES_CHOICE,
      lines: LINES,
    });
    if (!built.ok) throw new Error("refused");
    expect(built.body.services[0].unit).toEqual({ code: "other", customName: "Ream", packQty: 500 });
    expect(built.body.services[0].minimumOrder).toEqual({ pieces: 500 });
    const rowNames = built.body.services[1].rowNames as Record<string, string | null>;
    expect(rowNames.blue_paper).toBe("Blueprint");
    expect(Object.values(rowNames).filter((v) => v === null).length).toBeGreaterThan(0);
    expect(built.body.services[1].minimumOrder).toBeUndefined();
    expect(built.body.services[1].readyTime).toBe(60);
  });

  it("updates an existing table with its version, never a second listing", () => {
    const plans = svc("ap_plans");
    const draft = draftWith(plans, { "whiteprint_bw.a0": "20" }, { existingItemId: "sci_plans_1", existingItemVersion: 4 });
    const built = buildSaveBody({ sequence: [plans], drafts: { ap_plans: draft }, files: DEFAULT_FILES_CHOICE, lines: LINES });
    if (!built.ok) throw new Error("refused");
    expect(built.body.services[0].expectedVersion).toBe(4);
  });

  it("refuses before sending a box that is not a whole-peso price, naming that box", () => {
    const docs = svc("ap_document_printing");
    const draft = draftWith(docs, { "bw.a4": "3" });
    draft.cellInputs = { ...draft.cellInputs, "full.a3": "12.50" };
    const built = buildSaveBody({ sequence: [docs], drafts: { ap_document_printing: draft }, files: DEFAULT_FILES_CHOICE, lines: LINES });
    expect(built).toEqual({
      ok: false,
      refusal: { serviceId: "ap_document_printing", step: "prices", optionKey: "full.a3", message: "Whole pesos only, no centavos" },
    });
  });

  it("saves under the live line of two (CEO Q4), and stops while not exactly one is live", () => {
    const flyers = {
      ...svc("ap_flyers"),
      serviceLine: { status: "choose" as const, supplierServiceIds: ["svc_a", "svc_b"] },
    };
    const lines = [
      { id: "svc_a", categoryCode: "marketing_collateral", state: "draft", version: 1, acceptedFormats: [] },
      { id: "svc_b", categoryCode: "marketing_collateral", state: "live", version: 2, acceptedFormats: [] },
    ];
    expect(lineChoiceFor(flyers, lines)).toEqual({ ok: true, supplierServiceId: "svc_b" });
    const drafts = { ap_flyers: draftWith(flyers, { "a5.one_side": "450" }) };
    const built = buildSaveBody({ sequence: [flyers], drafts, files: DEFAULT_FILES_CHOICE, lines });
    if (!built.ok) throw new Error("refused");
    expect(built.body.services[0].supplierServiceId).toBe("svc_b");

    const bothLive = lines.map((l) => ({ ...l, state: "live" }));
    const refused = buildSaveBody({ sequence: [flyers], drafts, files: DEFAULT_FILES_CHOICE, lines: bothLive });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.refusal.step).toBe("services");
    expect(refused.refusal.message).toMatch(/Contact GRIDGO support/);

    expect(refused.refusal.message).toBe(
      "You have more than one service line for this kind of work. Contact GRIDGO support to choose one.",
    );
    // None live: never saved without a line, nor on GRIDGO's default one (review C3); the lines can be read again.
    const noneLive = lines.map((l) => ({ ...l, state: "suspended" }));
    const held = buildSaveBody({ sequence: [flyers], drafts, files: DEFAULT_FILES_CHOICE, lines: noneLive });
    expect(held.ok).toBe(false);
    if (held.ok) return;
    expect(held.refusal).toMatchObject({
      step: "services",
      recheckLines: true,
      message: "You have more than one service line for this kind of work. Contact GRIDGO support to choose one.",
    });

    const missing = { ...flyers, serviceLine: { status: "missing" as const, supplierServiceIds: [] } };
    const none = buildSaveBody({ sequence: [missing], drafts, files: DEFAULT_FILES_CHOICE, lines });
    expect(none.ok ? null : none.refusal.message).toBe(SERVICE_LINE_MISSING_MESSAGE);
  });

  it("reads a refused box back from the body that was sent", () => {
    const body: SaveBody = {
      services: [
        { addProductsServiceId: "ap_document_printing", prices: [{ optionKey: "bw.a4", priceMinor: 300 }] },
        { addProductsServiceId: "ap_plans", prices: [{ optionKey: "a", priceMinor: 1 }, { optionKey: "blue_paper.a1_24x36", priceMinor: 6000 }] },
      ],
    };
    expect(refusedOptionKey(body, 1, "prices[1].priceMinor")).toBe("blue_paper.a1_24x36");
    expect(refusedOptionKey(body, 1, "readyTime")).toBeNull();
  });
});

describe("a refused save", () => {
  it("names the service, step, field and GRIDGO's own reason", () => {
    const error = new ApiError(400, {
      error: "template_price_whole_pesos",
      message: "Use whole pesos.",
      field: "services[1].prices[0].priceMinor",
      serviceIndex: 1,
      addProductsServiceId: "ap_plans",
      step: "prices",
    });
    expect(addProductsRefusal(error)).toEqual({
      kind: "refused",
      serviceIndex: 1,
      step: "prices",
      field: "prices[0].priceMinor",
      optionKey: null,
      refreshLines: false,
      optionsChanged: false,
      message: "Use whole pesos.",
    });
  });

  it("shows GRIDGO's own reason for a line it refused, asks for the lines again, and never shows a code", () => {
    const missing = new ApiError(400, {
      error: "template_service_required",
      message: "Choose your service line for this category.",
      serviceIndex: 0,
      step: "services",
    });
    expect(addProductsRefusal(missing)?.message).toBe("Choose your service line for this category.");
    expect(addProductsRefusal(missing)?.refreshLines).toBe(true);
    const coded = new ApiError(400, { error: "expected_version_required", message: "Send expectedVersion so GRIDGO can reject a stale edit." });
    expect(addProductsRefusal(coded)?.kind).toBe("stale");
    expect(addProductsRefusal(coded)?.message).not.toMatch(/expectedVersion/);
    expect(addProductsRefusal(new ApiError(409, { error: "supplier_services_stale", message: "Your services changed.", step: "files" }))?.kind).toBe(
      "lines_stale",
    );
    expect(addProductsRefusal(new ApiError(503, {}))).toBeNull();
    expect(addProductsRefusal(new TypeError("Network request failed"))).toBeNull();
  });

  it("sends the shop back exactly as far as the step GRIDGO names", () => {
    const base = { routeLength: 2, express: false };
    expect(refusalDismissCount({ ...base, step: "files", serviceIndex: null })).toBe(1);
    expect(refusalDismissCount({ ...base, step: "prices", serviceIndex: 1 })).toBe(2);
    expect(refusalDismissCount({ ...base, step: "prices", serviceIndex: 0 })).toBe(3);
    expect(refusalDismissCount({ ...base, step: "services", serviceIndex: 0 })).toBe(4);
    expect(refusalDismissCount({ ...base, step: "ready_time", serviceIndex: 0, express: true })).toBe(0);
    expect(refusalDismissCount({ ...base, step: "ready_time", serviceIndex: 1 })).toBe(2);
  });
});

describe("the result and a listing that moved on", () => {
  it("reports each listing exactly as GRIDGO did, with its reasons", () => {
    const items = readSaveResult(
      {
        items: [
          { addProductsServiceId: "ap_document_printing", status: "live", holds: [] },
          {
            addProductsServiceId: "ap_plans",
            status: "in_review",
            holds: [],
            review: { code: "price_check", message: "Your prices go live after GRIDGO's price check." },
          },
          {
            addProductsServiceId: "ap_flyers",
            status: "held",
            holds: [{ code: "payout_qr", message: "Add your payout QR. It goes on sale then." }],
          },
        ],
      },
      [svc("ap_document_printing"), svc("ap_plans"), svc("ap_flyers")],
    );
    expect(items).toEqual([
      { serviceId: "ap_document_printing", name: "Documents", status: "live", reasons: [] },
      { serviceId: "ap_plans", name: "Plans", status: "in_review", reasons: ["Your prices go live after GRIDGO's price check."] },
      { serviceId: "ap_flyers", name: "Flyers", status: "held", reasons: ["Add your payout QR. It goes on sale then."] },
    ]);
  });

  it("keeps a saved Plans ready time (minutes or Same day) and what was saved, from GRIDGO's own tables", () => {
    const plans = normalizeAddProducts(clone(SERVER.catalogue)).services.find((s) => s.id === "ap_plans")!;
    const read = (table: unknown) => hydrateServiceDraft(plans, clone(table))!;
    expect(read(SERVER.sameDay.table).expressReadyTime).toBe("same_day");
    expect(read(SERVER.justThisUpdate.before.table).expressReadyTime).toBe(60);
    // A time the chips cannot show is GRIDGO's newer value: no chip is chosen until the shop picks one (review C2).
    expect(read(SERVER.bulkNinetyMinutes.table)).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
    expect(read(SERVER.justThisUpdate.after.table).savedPrices).toEqual([{ optionKey: "whiteprint_bw.a0", priceMinor: 2200 }]);
    // No projection to read a ready time from: the stored chip alone is never taken (third confirmation).
    const unprojected = clone(SERVER.justThisUpdate.before.table!) as { item: Record<string, unknown> };
    delete unprojected.item.productionTime;
    expect(read(unprojected)).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
  });
});

describe("whether a lost save landed (review C1), from GRIDGO's own reads", () => {
  // GRIDGO's catalogue and tables (scripts/add-products-server-fixtures.mjs), never hand-written.
  const realPlans = normalizeAddProducts(clone(SERVER.catalogue)).services.find((s) => s.id === "ap_plans")!;
  const body = clone(SERVER.justThisUpdate.body) as unknown as SaveBody;
  const listing = (read: { table?: unknown }, catalogueVersion?: number | null): ServiceEvidence => {
    const current = hydrateServiceDraft(realPlans, clone(read.table))!;
    return { kind: "listing", current, catalogueVersion: catalogueVersion === undefined ? current.existingItemVersion : catalogueVersion };
  };
  const judge = (evidence: Record<string, ServiceEvidence>) => judgeAttempt({ body, sequence: [realPlans], evidence, lines: null });

  it("is landed for the real update: version moved, prices, files (as format records) and line as sent", () => {
    expect(judge({ ap_plans: listing(SERVER.justThisUpdate.after) })).toEqual({ kind: "landed" });
  });

  it("is not landed while the real listing still holds the version sent", () => {
    expect(judge({ ap_plans: listing(SERVER.justThisUpdate.before) })).toEqual({ kind: "not_landed" });
  });

  it("is moved when the version moved to something else (the real bulk edit)", () => {
    expect(judge({ ap_plans: listing(SERVER.bulkTwoHours) })).toEqual({ kind: "moved", serviceIds: ["ap_plans"], linesMoved: false });
  });

  it("is unknown when anything is missing, unread, versionless, or the reads disagree", () => {
    expect(judge({ ap_plans: { kind: "unreadable" } })).toEqual({ kind: "unknown" });
    expect(judge({})).toEqual({ kind: "unknown" });
    expect(judge({ ap_plans: listing(SERVER.justThisUpdate.after, null) })).toEqual({ kind: "unknown" });
    expect(judge({ ap_plans: listing(SERVER.justThisUpdate.after, 1) })).toEqual({ kind: "unknown" });
    const versionless = clone(SERVER.justThisUpdate.after.table!) as { item: Record<string, unknown> };
    delete versionless.item.version;
    const current = hydrateServiceDraft(realPlans, versionless)!;
    expect(judge({ ap_plans: { kind: "listing", current, catalogueVersion: 2 } })).toEqual({ kind: "unknown" });
  });
});

/* ------------------------------------------------------------------ */
/* CEO answers of 7 December 2026 (gridgo-supplier#347)                */
/* ------------------------------------------------------------------ */

const withFiles = (codes: Record<string, string[]>) => LINES.map((line) => ({ ...line, acceptedFormats: codes[line.id] ?? [] }));
const savedListing = (
  filesMode: "same_for_all" | "just_this",
  acceptedFormats: string[],
  supplierServiceId = "svc_marketing_collateral",
  activeFormats: string[] | null = acceptedFormats,
) => ({ version: 4, supplierServiceId, filesMode, acceptedFormats, activeFormats });

describe("Q1: Files you accept starts from the shop's current files", () => {
  it("starts a shop with no files anywhere from the drawn ticks, sent as before", () => {
    const flyers = svc("ap_flyers");
    expect(currentFilesChoice({ sequence: [flyers], drafts: {}, lines: LINES })).toEqual(DEFAULT_FILES_CHOICE);
  });

  it("starts from the files the shop already takes for this kind of work, in the drawn order", () => {
    const flyers = svc("ap_flyers");
    const lines = withFiles({ svc_marketing_collateral: ["we_transfer", "pdf", "psd"], svc_document_publication: ["pdf"] });
    expect(currentFilesChoice({ sequence: [flyers], drafts: {}, lines })).toEqual({
      mode: "same_for_all",
      formatCodes: ["pdf", "psd", "we_transfer"],
      kept: true,
    });
  });

  it("uses another line's files for a kind of work that has none, and an existing listing's own files", () => {
    const flyers = svc("ap_flyers");
    const lines = withFiles({ svc_document_publication: ["pdf", "canva_link"] });
    expect(currentFilesChoice({ sequence: [flyers], drafts: {}, lines })?.formatCodes).toEqual(["pdf", "canva_link"]);
    const drafts = { ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }, { existingItemId: "itm_1", existingItemVersion: 4, savedListing: savedListing("just_this", ["png"]) }) };
    expect(currentFilesChoice({ sequence: [flyers], drafts, lines })).toEqual({ mode: "just_this", formatCodes: ["png"], kept: true });
  });

  it("sends nothing about files when the shop never touched the screen, so nothing it takes changes", () => {
    const flyers = svc("ap_flyers");
    const docs = svc("ap_document_printing");
    const lines = withFiles({ svc_marketing_collateral: ["pdf", "png"], svc_document_publication: ["pdf"], svc_specialized_prototyping: ["psd"] });
    const drafts = {
      ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }),
      ap_document_printing: draftWith(docs, { "bw.a4": "3" }, { existingItemId: "itm_doc", existingItemVersion: 2, savedListing: savedListing("same_for_all", ["pdf"], "svc_document_publication") }),
    };
    const files = currentFilesChoice({ sequence: [flyers, docs], drafts, lines });
    const built = buildSaveBody({ sequence: [flyers, docs], drafts, files, lines });
    if (!built.ok) throw new Error("refused");
    // No shop-wide set: the Plans line (outside this visit) and every other line keep theirs.
    expect(built.body.acceptedFormats).toBeUndefined();
    expect(built.body.services.map((s) => s.files)).toEqual([undefined, undefined]);
  });

  it("gives a new listing on a line with no files the files the shop was shown, and nothing else", () => {
    const flyers = svc("ap_flyers");
    const lines = withFiles({ svc_document_publication: ["pdf", "canva_link"] });
    const drafts = { ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }) };
    const files = currentFilesChoice({ sequence: [flyers], drafts, lines });
    const built = buildSaveBody({ sequence: [flyers], drafts, files, lines });
    if (!built.ok) throw new Error("refused");
    expect(built.body.acceptedFormats).toBeUndefined();
    expect(built.body.services[0].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "canva_link"] });
  });

  it("sends the shop's own choice once it changes anything, as before", () => {
    const flyers = svc("ap_flyers");
    const lines = withFiles({ svc_marketing_collateral: ["pdf"] });
    const built = buildSaveBody({
      sequence: [flyers],
      drafts: { ap_flyers: draftWith(flyers, { "a5.two_sides": "650" }) },
      files: { mode: "same_for_all", formatCodes: ["pdf", "png"] },
      lines,
    });
    if (!built.ok) throw new Error("refused");
    expect(built.body.acceptedFormats?.formatCodes).toEqual(["pdf", "png"]);
  });
});

describe("Q4: Review says the drawn promise only when every listing will go live", () => {
  const live = { id: "itm_live", version: 1, status: "live" as const, reasons: [] };
  const catalogueWith = (patch: (services: AddProductsService[]) => void) => {
    const copy = normalizeAddProducts(SAMPLE_ADD_PRODUCTS_PAYLOAD);
    // Another of the shop's listings is live: no shop-wide hold is waiting.
    copy.services.find((s) => s.id === "ap_id_photos")!.added = [live];
    patch(copy.services);
    return copy;
  };
  const LINE_OF: Record<string, string> = {
    ap_document_printing: "svc_document_publication",
    ap_flyers: "svc_marketing_collateral",
  };
  /**
   * Each service a saved, live listing whose files stay as they are, and GRIDGO's own records
   * say they are active (`active`, the only proof taken: review of #364, 4).
   */
  const input = (catalogue: AddProductsCatalogue, ids: string[], active: string[] | null = ["pdf", "canva_link"]) => {
    const sequence = ids.map((id) => catalogue.services.find((s) => s.id === id)!);
    for (const s of sequence) if (!s.added.length) s.added = [{ id: `itm_${s.id}`, version: 4, status: "live", reasons: [] }];
    const drafts = Object.fromEntries(
      sequence.map((s) => [
        s.id,
        draftWith(
          s,
          { [`${s.table!.rows[0].key}.${s.table!.columns[0].key}`]: "5" },
          {
            existingItemId: `itm_${s.id}`,
            existingItemVersion: 4,
            savedListing: savedListing("same_for_all", ["canva_link", "pdf"], LINE_OF[s.id], active),
          },
        ),
      ]),
    );
    const files = currentFilesChoice({ sequence, drafts, lines: LINES });
    return { sequence, catalogue, lines: LINES, autoApprove: true, drafts, homePrinter: false, files };
  };

  it("is true for Document printing alone when GRIDGO's state proves it", () => {
    expect(visitGoesLiveAtSave(input(catalogueWith(() => undefined), ["ap_document_printing"]))).toBe(true);
  });

  it("is false as soon as the visit holds a service GRIDGO checks first", () => {
    expect(visitGoesLiveAtSave(input(catalogueWith(() => undefined), ["ap_document_printing", "ap_flyers"]))).toBe(false);
    expect(visitGoesLiveAtSave(input(catalogueWith(() => undefined), ["ap_flyers"]))).toBe(false);
  });

  it("is true for a regular service only where GRIDGO itself says it goes live at save", () => {
    const catalogue = catalogueWith((services) => {
      services.find((s) => s.id === "ap_flyers")!.goLive = "auto";
    });
    expect(visitGoesLiveAtSave(input(catalogue, ["ap_document_printing", "ap_flyers"]))).toBe(true);
  });

  it("is false with auto-approve off, a suspended line, or a listing waiting on a price check", () => {
    const base = input(catalogueWith(() => undefined), ["ap_document_printing"]);
    expect(visitGoesLiveAtSave({ ...base, autoApprove: false })).toBe(false);
    expect(visitGoesLiveAtSave({ ...base, lines: LINES.map((l) => ({ ...l, state: "suspended" })) })).toBe(false);
    const pending = catalogueWith((services) => {
      const docs = services.find((s) => s.id === "ap_document_printing")!;
      docs.addedItemIds = ["itm_doc"];
      docs.added = [{ id: "itm_doc", version: 2, status: "in_review", reasons: [] }];
    });
    expect(visitGoesLiveAtSave(input(pending, ["ap_document_printing"]))).toBe(false);
  });

  it("is false where GRIDGO does not say each file is active, or the shop changes the files (review of #364, 4)", () => {
    const docs = ["ap_document_printing"];
    expect(visitGoesLiveAtSave(input(catalogueWith(() => undefined), docs, ["canva_link"]))).toBe(false);
    expect(visitGoesLiveAtSave(input(catalogueWith(() => undefined), docs, null))).toBe(false);
    const changed = input(catalogueWith(() => undefined), docs);
    expect(visitGoesLiveAtSave({ ...changed, files: { mode: "same_for_all", formatCodes: ["pdf", "png"] } })).toBe(false);
  });

  it("is false when the standing is for another version than the table read, or no version (review of #364, 4)", () => {
    const moved = input(catalogueWith(() => undefined), ["ap_document_printing"]);
    moved.catalogue.services.find((s) => s.id === "ap_document_printing")!.added = [
      { id: "itm_ap_document_printing", version: 5, status: "live", reasons: [] },
    ];
    expect(visitGoesLiveAtSave(moved)).toBe(false);
    const unversioned = input(catalogueWith(() => undefined), ["ap_document_printing"]);
    unversioned.catalogue.services.find((s) => s.id === "ap_document_printing")!.added = [
      { id: "itm_ap_document_printing", version: null, status: "live", reasons: [] },
    ];
    expect(visitGoesLiveAtSave(unversioned)).toBe(false);
  });

  it("is false for a new listing: nothing of GRIDGO's says what it will take", () => {
    const fresh = input(catalogueWith(() => undefined), ["ap_document_printing"]);
    const docs = fresh.drafts.ap_document_printing;
    const drafts = { ap_document_printing: { ...docs, existingItemId: null, existingItemVersion: null, savedListing: null } };
    expect(visitGoesLiveAtSave({ ...fresh, drafts, files: DEFAULT_FILES_CHOICE })).toBe(false);
  });

  it("names the line Review shows either way", () => {
    expect(reviewGoLiveLine(true)).toBe("Students can order as soon as you save.");
    expect(reviewGoLiveLine(false)).toBe("GRIDGO checks this before clients can order.");
  });
});

describe("Q7: the two-line sentence names GRIDGO support, not Operations", () => {
  it("is the CEO's wording", () => {
    expect(ADD_PRODUCTS_COPY.services.lineChooseHint).toBe(
      "You have more than one service line for this kind of work. Contact GRIDGO support to choose one.",
    );
  });
});

/* ------------------------------------------------------------------ */
/* CEO answers of 8 December 2026 (gridgo-supplier#347, 1A / 2A / 3A)  */
/* ------------------------------------------------------------------ */

describe("1A: Home entry label", () => {
  it("keeps the confirmed label Change prices or times", () => {
    expect(ADD_PRODUCTS_COPY.home.entry).toBe("Change prices or times");
  });
});

describe("2A: saved prices the table can no longer show", () => {
  it("uses the exact support wording for single and multiple orphaned prices, and returns null when none", () => {
    const flyers = svc("ap_flyers");
    const docs = svc("ap_document_printing");
    expect(unshownPricesLine(flyers, defaultServiceDraft(flyers))).toBeNull();
    expect(
      unshownPricesLine(flyers, draftWith(flyers, {}, { unshownPrices: ["A5 / Per piece (₱400)"] })),
    ).toBe("No longer on the table: Flyers / A5 / Per piece (₱400). Contact GRIDGO support to change these prices.");
    expect(
      unshownPricesLine(
        docs,
        draftWith(docs, {}, { unshownPrices: ["B&W / A4 (₱3)", "Full colour / A4 (₱15)"] }),
      ),
    ).toBe(
      "No longer on the table: Documents / B&W / A4 (₱3), Documents / Full colour / A4 (₱15). Contact GRIDGO support to change these prices.",
    );
  });
});

describe("3A: Files starting choice follows identical-file-types rule", () => {
  it("opens on Same for all when every selected service accepts identical file types (any wire order or duplicates)", () => {
    const docs = svc("ap_document_printing");
    const plans = svc("ap_plans");
    const flyers = svc("ap_flyers");
    const lines = withFiles({
      svc_document_publication: ["png", "pdf", "canva_link"],
      svc_specialized_prototyping: ["canva_link", "pdf", "png", "pdf"],
      svc_marketing_collateral: ["psd"],
    });
    expect(currentFilesChoice({ sequence: [docs, plans], drafts: {}, lines })).toEqual({
      mode: "same_for_all",
      formatCodes: ["pdf", "png", "canva_link"],
      kept: true,
    });
    // Saved listing matching another selected service's line also counts as identical.
    const drafts = {
      ap_document_printing: draftWith(
        docs,
        { "bw.a4": "3" },
        {
          existingItemId: "itm_doc",
          existingItemVersion: 2,
          savedListing: savedListing("same_for_all", ["canva_link", "pdf", "png"], "svc_document_publication"),
        },
      ),
    };
    expect(currentFilesChoice({ sequence: [docs, plans], drafts, lines })).toEqual({
      mode: "same_for_all",
      formatCodes: ["pdf", "png", "canva_link"],
      kept: true,
    });
    // Unselected services with different formats do not prevent Same for all for the selected ones,
    // while adding that differing service to the selection switches the starting choice to Just this service.
    expect(currentFilesChoice({ sequence: [docs, plans, flyers], drafts, lines })).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png", "canva_link"],
      perService: {
        ap_document_printing: ["pdf", "png", "canva_link"],
        ap_plans: ["pdf", "png", "canva_link"],
        ap_flyers: ["psd"],
      },
      kept: true,
    });
  });

  it("opens on Just this service with each service's own ticks when selected services differ", () => {
    const docs = svc("ap_document_printing");
    const plans = svc("ap_plans");

    // Completely different sets: each service carries its own ticks.
    const disjoint = withFiles({
      svc_document_publication: ["pdf", "png"],
      svc_specialized_prototyping: ["psd", "google_drive"],
    });
    expect(currentFilesChoice({ sequence: [docs, plans], drafts: {}, lines: disjoint })).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_document_printing: ["pdf", "png"],
        ap_plans: ["psd", "google_drive"],
      },
      kept: true,
    });

    // Differ by a single format (subset vs superset).
    const subset = withFiles({
      svc_document_publication: ["pdf", "png"],
      svc_specialized_prototyping: ["pdf", "png", "webp"],
    });
    expect(currentFilesChoice({ sequence: [docs, plans], drafts: {}, lines: subset })).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_document_printing: ["pdf", "png"],
        ap_plans: ["pdf", "png", "webp"],
      },
      kept: true,
    });

    // One selected service has formats while another selected service's line has none (in either order).
    const oneEmpty = withFiles({ svc_document_publication: ["pdf", "png"] });
    expect(currentFilesChoice({ sequence: [docs, plans], drafts: {}, lines: oneEmpty })).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_document_printing: ["pdf", "png"],
        ap_plans: ["pdf", "png"],
      },
      kept: true,
    });
    expect(currentFilesChoice({ sequence: [plans, docs], drafts: {}, lines: oneEmpty })).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_plans: ["pdf", "png"],
        ap_document_printing: ["pdf", "png"],
      },
      kept: true,
    });

    // Saved listing override differing from another selected service.
    const sameLines = withFiles({
      svc_document_publication: ["pdf", "png"],
      svc_specialized_prototyping: ["pdf", "png"],
    });
    const drafts = {
      ap_document_printing: draftWith(
        docs,
        { "bw.a4": "3" },
        {
          existingItemId: "itm_doc",
          existingItemVersion: 2,
          savedListing: savedListing("just_this", ["png"], "svc_document_publication"),
        },
      ),
    };
    expect(currentFilesChoice({ sequence: [docs, plans], drafts, lines: sameLines })).toEqual({
      mode: "just_this",
      formatCodes: ["png"],
      perService: {
        ap_document_printing: ["png"],
        ap_plans: ["pdf", "png"],
      },
      kept: true,
    });
  });

  it("changes no service's files when a mixed-files visit is saved untouched", () => {
    const docs = svc("ap_document_printing");
    const plans = svc("ap_plans");
    const lines = withFiles({
      svc_document_publication: ["pdf", "png"],
      svc_specialized_prototyping: ["psd", "google_drive"],
      svc_marketing_collateral: ["pdf"],
    });
    const drafts = {
      ap_document_printing: draftWith(docs, { "bw.a4": "3" }),
      ap_plans: draftWith(plans, { "whiteprint_bw.a0": "20" }),
    };
    const files = currentFilesChoice({ sequence: [docs, plans], drafts, lines });
    expect(files).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_document_printing: ["pdf", "png"],
        ap_plans: ["psd", "google_drive"],
      },
      kept: true,
    });
    const built = buildSaveBody({ sequence: [docs, plans], drafts, files, lines });
    if (!built.ok) throw new Error("refused");
    expect(built.body.acceptedFormats).toBeUndefined();
    expect(built.body.services.map((s) => s.files)).toEqual([undefined, undefined]);
  });

  it("toggling one chip on one service in a mixed visit keeps the other service's set (F1)", () => {
    const docs = svc("ap_document_printing");
    const plans = svc("ap_plans");
    const lines = withFiles({
      svc_document_publication: ["pdf", "png"],
      svc_specialized_prototyping: ["psd", "google_drive"],
    });
    const drafts = {
      ap_document_printing: draftWith(docs, { "bw.a4": "3" }),
      ap_plans: draftWith(plans, { "whiteprint_bw.a0": "20" }),
    };
    const initial = currentFilesChoice({ sequence: [docs, plans], drafts, lines });
    expect(formatCodesForService(initial, docs.id)).toEqual(["pdf", "png"]);
    expect(formatCodesForService(initial, plans.id)).toEqual(["psd", "google_drive"]);

    // Toggle JPG on Documents only: Documents sends its updated set, Plans stays untouched (keeping PSD + Drive).
    const editedDocs = resolveFilesChoice(
      {
        mode: "just_this",
        formatCodes: ["pdf", "jpeg", "png"],
        perService: { ap_document_printing: ["pdf", "jpeg", "png"], ap_plans: ["psd", "google_drive"] },
      },
      initial,
    );
    expect(editedDocs.keptServices).toEqual(["ap_plans"]);
    const builtOne = buildSaveBody({ sequence: [docs, plans], drafts, files: editedDocs, lines });
    if (!builtOne.ok) throw new Error("refused");
    expect(builtOne.body.acceptedFormats).toBeUndefined();
    expect(builtOne.body.services[0].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "jpeg", "png"] });
    expect(builtOne.body.services[1].files).toBeUndefined();

    // Editing both sends each service's own set without crossing them.
    const editedBoth = resolveFilesChoice(
      {
        mode: "just_this",
        formatCodes: ["pdf", "jpeg", "png"],
        perService: { ap_document_printing: ["pdf", "jpeg", "png"], ap_plans: ["pdf", "psd", "google_drive"] },
      },
      initial,
    );
    const builtBoth = buildSaveBody({ sequence: [docs, plans], drafts, files: editedBoth, lines });
    if (!builtBoth.ok) throw new Error("refused");
    expect(builtBoth.body.acceptedFormats).toBeUndefined();
    expect(builtBoth.body.services[0].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "jpeg", "png"] });
    expect(builtBoth.body.services[1].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "psd", "google_drive"] });

    // Reverting Documents back to its baseline resolves to kept again (nothing sent).
    const reverted = resolveFilesChoice(
      {
        mode: "just_this",
        formatCodes: ["pdf", "png"],
        perService: { ap_document_printing: ["pdf", "png"], ap_plans: ["psd", "google_drive"] },
      },
      initial,
    );
    expect(reverted.kept).toBe(true);
  });
});

describe("F4: set-based format comparison handles duplicate codes across callers", () => {
  it("treats duplicate format codes as the same set in listingMatchesSent, judgeAttempt, and resolveFilesChoice", () => {
    const realPlans = normalizeAddProducts(clone(SERVER.catalogue)).services.find((s) => s.id === "ap_plans")!;
    const body = clone(SERVER.justThisUpdate.body) as unknown as SaveBody;
    const afterTable = clone(SERVER.justThisUpdate.after.table!) as { item: { acceptedFormats: unknown[] } };
    // Duplicate one format record in GRIDGO's listing echo.
    afterTable.item.acceptedFormats.push(clone(afterTable.item.acceptedFormats[0]));
    const currentWithDup = hydrateServiceDraft(realPlans, afterTable)!;
    expect(listingMatchesSent(realPlans, body.services[0], body, currentWithDup)).toBe(true);

    // A genuinely different format set still fails listingMatchesSent.
    const mismatchTable = clone(SERVER.justThisUpdate.after.table!) as unknown as { item: { acceptedFormats: { code: string }[] } };
    mismatchTable.item.acceptedFormats = mismatchTable.item.acceptedFormats.filter((f) => f.code !== "webp");
    const currentMissing = hydrateServiceDraft(realPlans, mismatchTable)!;
    expect(listingMatchesSent(realPlans, body.services[0], body, currentMissing)).toBe(false);

    // judgeAttempt treats duplicate codes on a shop line read as landed against acceptedFormats.
    const realDocs = normalizeAddProducts(clone(SERVER.catalogue)).services.find((s) => s.id === "ap_document_printing")!;
    const newBody = clone(SERVER.newListing.body) as unknown as SaveBody;
    const afterDocs = hydrateServiceDraft(realDocs, clone(SERVER.newListing.after.table))!;
    const afterLines = clone(SERVER.newListing.after.lines!.services).map((line: Record<string, unknown>) => ({
      id: String(line.id),
      categoryCode: String(line.categoryCode),
      state: String(line.state),
      version: Number(line.version),
      acceptedFormats: [...(line.acceptedFormats as string[]), "pdf"],
    }));
    expect(
      judgeAttempt({
        body: newBody,
        sequence: [realDocs],
        evidence: { ap_document_printing: { kind: "listing", current: afterDocs, catalogueVersion: afterDocs.existingItemVersion } },
        lines: afterLines,
      }),
    ).toEqual({ kind: "landed" });

    // A line with a genuinely different format set still reports moved.
    const movedLines = afterLines.map((line, i) => (i === 0 ? { ...line, acceptedFormats: ["pdf"] } : line));
    expect(
      judgeAttempt({
        body: newBody,
        sequence: [realDocs],
        evidence: { ap_document_printing: { kind: "listing", current: afterDocs, catalogueVersion: afterDocs.existingItemVersion } },
        lines: movedLines,
      }),
    ).toMatchObject({ kind: "moved", linesMoved: true });

    // resolveFilesChoice treats duplicates matching the baseline set as kept.
    const baseline = { mode: "same_for_all" as const, formatCodes: ["pdf", "png"], kept: true as const };
    expect(resolveFilesChoice({ mode: "same_for_all", formatCodes: ["png", "pdf", "pdf"] }, baseline)).toBe(baseline);
  });
});
