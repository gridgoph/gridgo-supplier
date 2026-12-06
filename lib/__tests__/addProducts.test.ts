import { Package } from "lucide-react-native";

import { iconForSymbol } from "@/components/addProducts/AddProductsSymbol";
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
    expect(catalogue.services).toHaveLength(13);
    expect(catalogue.readyTimes).toHaveLength(4);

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
      expect(result.value.services).toHaveLength(13);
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
