import * as api from "@/lib/api";
import {
  ADD_PRODUCTS_COPY,
  addProductsSwitchedOn,
  canTick,
  normalizeAddProducts,
  openCountLabel,
  selectedLine,
  selectedServicesFor,
  servicesIn,
} from "@/lib/addProducts";
import { loadAddProducts } from "@/lib/addProductsApi";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";

describe("addProductsSwitchedOn", () => {
  it("is true only when addProducts.enabled is strictly true", () => {
    expect(addProductsSwitchedOn({ addProducts: { enabled: true, autoApprove: false } })).toBe(true);
    expect(addProductsSwitchedOn({ addProducts: { enabled: false } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: { enabled: "true" } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: { enabled: 1 } })).toBe(false);
    expect(addProductsSwitchedOn({ addProducts: null })).toBe(false);
    expect(addProductsSwitchedOn({})).toBe(false);
    expect(addProductsSwitchedOn(null)).toBe(false);
    expect(addProductsSwitchedOn(undefined)).toBe(false);
  });
});

describe("normalizeAddProducts", () => {
  it("reads the PR 569 payload verbatim in server order and keeps A2 hand-off fields", () => {
    const catalogue = normalizeAddProducts(SAMPLE_ADD_PRODUCTS_PAYLOAD);

    expect(catalogue.categories.map((c) => [c.code, c.name, c.openCount, c.status])).toEqual([
      ["document_publication", "Documents & Publications", 2, "open"],
      ["marketing_collateral", "Marketing & Promotional", 4, "open"],
      ["specialized_prototyping", "Specialized & Prototyping", 1, "open"],
      ["corporate_event_merch", "Corporate & Event Merchandise", 1, "open"],
      ["recognition_awards_signage", "Recognition, Awards & Signage", 0, "soon"],
    ]);
    expect(catalogue.readyTimes).toHaveLength(4);

    const marketing = servicesIn(catalogue, "marketing_collateral");
    expect(marketing.map((s) => s.name)).toEqual([
      "Flyers",
      "Brochures",
      "Stickers & labels",
      "Business cards",
      "Posters & standees",
      "Tarpaulins & banners",
    ]);
    expect(marketing[0].subcategoryCode).toBe("flyers");
    expect(marketing[2].tabs).toEqual([{ key: "per_sheet", label: "Per sheet", status: "open" }]);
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
          templateId: "ap_x",
          categoryCode: "cat_a",
          name: "Service X",
          status: "open",
          addedItemIds: ["sci_1", "", 42],
        },
        { templateId: "ap_broken", categoryCode: "cat_a" },
      ],
    });

    expect(catalogue.categories).toEqual([
      { code: "cat_a", name: "Full Name", subtitle: null, symbol: null, status: "open", openCount: 2 },
      { code: "cat_empty", name: "Empty", subtitle: null, symbol: null, status: "soon", openCount: 0 },
    ]);
    expect(catalogue.services).toHaveLength(1);
    expect(catalogue.services[0].addedItemIds).toEqual(["sci_1"]);
  });
});

describe("selection helpers", () => {
  const catalogue = normalizeAddProducts({
    ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
    services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
      s.templateId === "ap_business_cards" ? { ...s, addedItemIds: ["sci_cards"] } : s,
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
    expect(picked.map((s) => s.templateId)).toEqual(["ap_flyers", "ap_brochures"]);
  });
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
