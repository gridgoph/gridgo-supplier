import { readTemplateFacts } from "@/lib/productTemplates";
import { Package, Shirt } from "lucide-react-native";

import { iconForSymbol } from "@/components/addProducts/AddProductsSymbol";
import * as api from "@/lib/api";
import {
  ADD_PRODUCTS_COPY,
  addProductsSwitchedOn,
  canTick,
  expressPairCompanion,
  expressPairLabel,
  normalizeAddProducts,
  openCountLabel,
  pricesParamsForSelection,
  resolvePriceSequence,
  selectedLine,
  selectedNamesLine,
  selectedServicesFor,
  servicesIn, savedAddProductsOnBoard } from "@/lib/addProducts";
import { loadAddProducts, loadExistingAddProductsTable } from "@/lib/addProductsApi";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";

describe("addProductsSwitchedOn", () => {
  it("is true only when addProducts.shopFlowEnabled is strictly true", () => {
    expect(addProductsSwitchedOn({ addProducts: { shopFlowEnabled: true, autoApprove: false } })).toBe(true);
    expect(addProductsSwitchedOn({ addProducts: { enabled: false, shopFlowEnabled: true } })).toBe(true);
    expect(addProductsSwitchedOn({ addProducts: { shopFlowEnabled: false } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: { shopFlowEnabled: "true" } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: { shopFlowEnabled: 1 } })).toBe(false);
  });

  it("ignores the older addProducts.enabled field, so a missing shopFlowEnabled is today's flow", () => {
    expect(addProductsSwitchedOn({ addProducts: { enabled: true, autoApprove: false } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: { enabled: true, shopFlowEnabled: false } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: null })).toBe(false);
    expect(addProductsSwitchedOn({})).toBe(false);
    expect(addProductsSwitchedOn(null)).toBe(false);
    expect(addProductsSwitchedOn(undefined)).toBe(false);
  });
});

describe("normalizeAddProducts (B1 server contract: id/version wire shape)", () => {
  it("reads the PR 569 projection verbatim (open, Express, SOON and already-added services)", () => {
    const payload = {
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_flyers" ? { ...s, addedItemIds: ["mine_flyers"] } : s,
      ),
    };
    const catalogue = normalizeAddProducts(payload);

    expect(catalogue.categories.map((c) => [c.code, c.name, c.openCount, c.status])).toEqual([
      ["document_publication", "Documents & Publications", 2, "open"],
      ["marketing_collateral", "Marketing & Promotional", 4, "open"],
      ["specialized_prototyping", "Specialized & Prototyping", 1, "open"],
      ["corporate_event_merch", "Corporate & Event Merchandise", 1, "open"],
      ["recognition_awards_signage", "Recognition, Awards & Signage", 0, "soon"],
    ]);
    expect(catalogue.services).toHaveLength(14);
    expect(catalogue.readyTimes).toHaveLength(4);

    const merch = servicesIn(catalogue, "corporate_event_merch");
    expect(merch.map((service) => [service.id, service.status])).toEqual([["ap_shirts", "open"], ["ap_jackets", "soon"]]);
    expect(iconForSymbol(merch[1].symbol)).toBe(Shirt);
    const marketing = servicesIn(catalogue, "marketing_collateral");
    expect(marketing.map((s) => [s.id, s.version, s.name, s.status])).toEqual([
      ["ap_flyers", 1, "Flyers", "open"],
      ["ap_brochures", 1, "Brochures", "open"],
      ["ap_stickers", 1, "Stickers & labels", "open"],
      ["ap_business_cards", 1, "Business cards", "open"],
      ["ap_posters_standees", 1, "Posters & standees", "soon"],
      ["ap_tarpaulins_banners", 1, "Tarpaulins & banners", "soon"],
    ]);
    expect(marketing[0].addedItemIds).toEqual(["mine_flyers"]);
    expect(marketing[0].subcategoryCode).toBe("flyers");
    expect(marketing[2].tabs).toEqual([
      { key: "per_sheet", label: "Per sheet", hint: "fixed price", status: "open" },
      { key: "per_logo", label: "Per logo", hint: "ask price", status: "soon" },
    ]);
    expect(servicesIn(catalogue, "document_publication")[0].express).toBe("documents");
  });

  it("falls back shortName to name, forces zero-open categories to soon, and drops broken rows", () => {
    const catalogue = normalizeAddProducts({
      categories: [
        { code: "cat_a", name: "Full Name", shortName: null, status: "open", openCount: 2 },
        { code: "cat_empty", name: "Empty", status: "open", openCount: 0 },
        { code: "", name: "Bad" },
        null,
      ],
      services: [
        {
          id: "ap_x",
          version: 2,
          categoryCode: "cat_a",
          name: "Service X",
          status: "open",
          addedItemIds: ["sci_1", "", 42],
        },
        // Legacy templateId-only row without `id` is not part of the wire contract and is dropped.
        { templateId: "ap_legacy_only", categoryCode: "cat_a", name: "Legacy", status: "open" },
        { id: "ap_broken", categoryCode: "cat_a" },
      ],
    });

    expect(catalogue.categories).toEqual([
      { code: "cat_a", name: "Full Name", subtitle: null, symbol: null, status: "open", openCount: 2 },
      { code: "cat_empty", name: "Empty", subtitle: null, symbol: null, status: "soon", openCount: 0 },
    ]);
    expect(catalogue.services).toHaveLength(1);
    expect(catalogue.services[0].id).toBe("ap_x");
    expect(catalogue.services[0].version).toBe(2);
    expect(catalogue.services[0].addedItemIds).toEqual(["sci_1"]);
  });
});

describe("selection helpers", () => {
  const catalogue = normalizeAddProducts({
    ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
    services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
      s.id === "ap_business_cards" ? { ...s, addedItemIds: ["sci_cards"] } : s,
    ),
  });
  const marketing = servicesIn(catalogue, "marketing_collateral");

  it("allows ticking open unadded services only", () => {
    expect(canTick(marketing[0])).toBe(true); // Flyers
    expect(canTick(marketing[3])).toBe(false); // Business cards (added)
    expect(canTick(marketing[4])).toBe(false); // Posters & standees (soon)
  });

  it("formats Selected in server order and defaults to None yet", () => {
    expect(selectedLine(marketing, [])).toBe(ADD_PRODUCTS_COPY.services.none);
    expect(selectedLine(marketing, ["ap_brochures", "ap_flyers"])).toBe("Flyers, Brochures");
    expect(openCountLabel(4)).toBe("4 open");
  });

  it("returns ordered tickable AddProductsService records for the next step", () => {
    const picked = selectedServicesFor(catalogue, "marketing_collateral", [
      "ap_brochures",
      "ap_flyers",
      "ap_business_cards",
      "ap_posters_standees",
    ]);
    expect(picked.map((s) => s.id)).toEqual(["ap_flyers", "ap_brochures"]);
  });

  it("identifies the Express pair companion (Plans) for Document printing only, including an already-added Plans table", () => {
    const docs = servicesIn(catalogue, "document_publication").find((s) => s.id === "ap_document_printing")!;
    const idPhotos = servicesIn(catalogue, "document_publication").find((s) => s.id === "ap_id_photos")!;
    const plans = servicesIn(catalogue, "specialized_prototyping").find((s) => s.id === "ap_plans")!;

    expect(expressPairCompanion(catalogue, docs)?.id).toBe("ap_plans");
    expect(expressPairLabel(plans)).toBe("Also set Plans prices (Express)");
    expect(expressPairCompanion(catalogue, idPhotos)).toBeNull();
    expect(expressPairCompanion(catalogue, plans)).toBeNull();
    expect(expressPairCompanion(catalogue, marketing[0])).toBeNull();

    const withExistingPlans = normalizeAddProducts({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_plans" ? { ...s, addedItemIds: ["sci_plans_1"] } : s,
      ),
    });
    const docsExisting = servicesIn(withExistingPlans, "document_publication")[0];
    expect(expressPairCompanion(withExistingPlans, docsExisting)?.id).toBe("ap_plans");

    const withPlansSoon = normalizeAddProducts({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_plans" ? { ...s, status: "soon", table: null, units: null } : s,
      ),
    });
    expect(expressPairCompanion(withPlansSoon, servicesIn(withPlansSoon, "document_publication")[0])).toBeNull();
  });

  it("orders Express pair as Document printing -> Plans -> other Documents services, and uses services param only when crossing categories", () => {
    const docsAndPlans = selectedServicesFor(catalogue, "document_publication", ["ap_document_printing"], {
      pairWithPlans: true,
    });
    expect(docsAndPlans.map((s) => s.id)).toEqual(["ap_document_printing", "ap_plans"]);
    expect(selectedNamesLine(docsAndPlans)).toBe("Document printing, Plans");
    expect(pricesParamsForSelection("document_publication", docsAndPlans)).toEqual({
      services: "ap_document_printing,ap_plans",
    });

    const docsPlansAndId = selectedServicesFor(
      catalogue,
      "document_publication",
      ["ap_id_photos", "ap_document_printing"],
      { pairWithPlans: true },
    );
    expect(docsPlansAndId.map((s) => s.id)).toEqual(["ap_document_printing", "ap_plans", "ap_id_photos"]);
    expect(selectedNamesLine(docsPlansAndId)).toBe("Document printing, Plans, ID photos");
    expect(pricesParamsForSelection("document_publication", docsPlansAndId)).toEqual({
      services: "ap_document_printing,ap_plans,ap_id_photos",
    });

    const docsAlone = selectedServicesFor(catalogue, "document_publication", ["ap_document_printing"], {
      pairWithPlans: false,
    });
    expect(docsAlone.map((s) => s.id)).toEqual(["ap_document_printing"]);
    expect(pricesParamsForSelection("document_publication", docsAlone)).toEqual({
      category: "document_publication",
    });

    const idAlone = selectedServicesFor(catalogue, "document_publication", ["ap_id_photos"], {
      pairWithPlans: true,
    });
    expect(idAlone.map((s) => s.id)).toEqual(["ap_id_photos"]);
    expect(pricesParamsForSelection("document_publication", idAlone)).toEqual({
      category: "document_publication",
    });

    const plansAlone = selectedServicesFor(catalogue, "specialized_prototyping", ["ap_plans"], {
      pairWithPlans: true,
    });
    expect(plansAlone.map((s) => s.id)).toEqual(["ap_plans"]);
    expect(pricesParamsForSelection("specialized_prototyping", plansAlone)).toEqual({
      category: "specialized_prototyping",
    });
  });

  it("preserves explicit services order in resolvePriceSequence and allows an already-added Plans companion when paired with Documents", () => {
    const withExistingPlans = normalizeAddProducts({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) => {
        if (s.id === "ap_plans") return { ...s, addedItemIds: ["sci_plans_1"] };
        if (s.id === "ap_flyers") return { ...s, addedItemIds: ["sci_flyers_1"] };
        return s;
      }),
    });

    const seq = resolvePriceSequence(
      withExistingPlans,
      { services: "ap_document_printing,ap_plans,ap_id_photos,ap_booklets,ap_flyers,ap_plans" },
      {},
    );
    expect(seq.map((s) => s.id)).toEqual(["ap_document_printing", "ap_plans", "ap_id_photos"]);

    // An already-added Plans table also opens alone (from Specialized): it edits, never duplicates.
    const plansOnlyExisting = resolvePriceSequence(withExistingPlans, { services: "ap_plans" }, {});
    expect(plansOnlyExisting.map((s) => s.id)).toEqual(["ap_plans"]);
    // Any other added service stays closed here.
    expect(resolvePriceSequence(withExistingPlans, { services: "ap_flyers" }, {})).toEqual([]);
  });
});

describe("iconForSymbol (B4: prototype keys and unknown symbols)", () => {
  it.each(["constructor", "toString", "__proto__", "valueOf", "hasOwnProperty", "unknown_future_symbol", "", null, undefined])(
    "maps %s safely to the neutral Package icon",
    (symbol) => {
      expect(iconForSymbol(symbol)).toBe(Package);
    },
  );
});

describe("loadAddProducts", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns ok on 200", async () => {
    jest.spyOn(api, "getAddProducts").mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
    const result = await loadAddProducts();
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.categories).toHaveLength(5);
      expect(result.value.services).toHaveLength(14);
    }
  });

  it.each([404, 405])("treats HTTP %i as not_open_yet", async (status) => {
    jest.spyOn(api, "getAddProducts").mockRejectedValue(new api.ApiError(status, { error: "not_found" }));
    expect(await loadAddProducts()).toEqual({ status: "not_open_yet" });
  });

  it("humanizes server and offline errors without leaking codes", async () => {
    jest.spyOn(api, "getAddProducts").mockRejectedValueOnce(new api.ApiError(500, { error: "internal_server_error" }));
    const serverFail = await loadAddProducts();
    expect(serverFail.status).toBe("failed");
    if (serverFail.status === "failed") {
      expect(serverFail.message).not.toContain("internal_server_error");
      expect(serverFail.message).toContain("try again");
    }

    jest.spyOn(api, "getAddProducts").mockRejectedValueOnce(new TypeError("Network request failed"));
    const offlineFail = await loadAddProducts();
    expect(offlineFail.status).toBe("failed");
    if (offlineFail.status === "failed") {
      expect(offlineFail.message).toContain("Cannot reach GRIDGO");
    }
  });
});

describe("loadExistingAddProductsTable", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns ok with the template product response on 200", async () => {
    const payload = { item: { id: "sci_plans_1", version: 2 }, prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 7500 }] };
    jest.spyOn(api, "getTemplateProduct").mockResolvedValue(payload);
    expect(await loadExistingAddProductsTable("sci_plans_1")).toEqual({ status: "ok", value: payload });
  });

  it("says a missing table is gone (no retry) and an offline read failed (retry)", async () => {
    jest.spyOn(api, "getTemplateProduct").mockRejectedValueOnce(new api.ApiError(404, { error: "catalog_item_not_found" }));
    const missing = await loadExistingAddProductsTable("sci_plans_1");
    expect(missing.status).toBe("not_open_yet");

    jest.spyOn(api, "getTemplateProduct").mockRejectedValueOnce(new TypeError("Network request failed"));
    const offline = await loadExistingAddProductsTable("sci_plans_1");
    expect(offline.status).toBe("failed");
    if (offline.status === "failed") {
      expect(offline.message).toContain("Cannot reach GRIDGO");
    }
  });
});

describe("Home's Change prices or times (CEO answer of 7 December 2026, Q5)", () => {
  const ap = { template: { addProductsServiceId: "ap_flyers" } };
  const plain = { template: null };

  it("reads a saved service off the board page Home already holds", () => {
    expect(savedAddProductsOnBoard([plain, ap], 2)).toBe(true);
    expect(savedAddProductsOnBoard([plain, ap], 40)).toBe(true);
    expect(savedAddProductsOnBoard([plain], 1)).toBe(false);
    expect(savedAddProductsOnBoard([], 0)).toBe(false);
    // The page is not the whole board: it cannot say.
    expect(savedAddProductsOnBoard([plain], 40)).toBeNull();
    expect(savedAddProductsOnBoard([plain], undefined)).toBeNull();
  });

  it("keeps a listing's Add products service from GRIDGO's template facts", () => {
    expect(readTemplateFacts({ addProductsServiceId: "ap_flyers" })?.addProductsServiceId).toBe("ap_flyers");
    expect(readTemplateFacts({ templateId: "tpl_1" })?.addProductsServiceId).toBeUndefined();
  });
});
