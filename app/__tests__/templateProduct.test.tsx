import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

// Focus runs once when the screen opens; `refocus()` simulates coming back to it.
const mockFocusCallbacks = new Set<() => void>();

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: "sci_1" }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(() => {
      callback();
      mockFocusCallbacks.add(callback);
      return () => {
        mockFocusCallbacks.delete(callback);
      };
    }, [callback]);
  },
}));

async function refocus() {
  await act(async () => {
    mockFocusCallbacks.forEach((callback) => callback());
  });
}

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
  };
});

jest.mock("@/lib/productTemplatesApi", () => ({
  loadTemplateCatalogue: jest.fn(),
  loadTemplateProduct: jest.fn(),
  loadReadyPreview: jest.fn(async () => ({ status: "ok", value: null })),
  saveTemplateProduct: jest.fn(),
  confirmTemplatePrices: jest.fn(),
  setLive: jest.fn(),
}));

import { router } from "expo-router";
import TemplateProductScreen from "@/app/shop/product/[id]";
import { normalizeListing } from "@/lib/listings";
import { normalizeCatalogue } from "@/lib/productTemplates";
import {
  confirmTemplatePrices,
  loadTemplateCatalogue,
  loadTemplateProduct,
  saveTemplateProduct,
  setLive,
} from "@/lib/productTemplatesApi";

const catalogue = normalizeCatalogue({
  templates: [
    {
      id: "tpl_flyers",
      name: "Flyers",
      description: "Flyers.",
      categoryCode: "marketing_print",
      subcategoryCode: "flyers",
      group: "marketing",
      unit: "piece",
      options: [
        { key: "standard", label: "A5 / Glossy" },
        { key: "variant_1", label: "A4 / Glossy" },
      ],
      stockPhotos: [{ url: "/product-template-photos/lst_flyers.jpg" }],
      clientTips: ["Send a clear, print-ready file."],
      machinesNeeded: [],
      addedItemIds: ["sci_1"],
    },
    {
      id: "tpl_business_cards",
      name: "Business cards",
      description: "Business cards.",
      categoryCode: "marketing_print",
      subcategoryCode: "business_cards",
      group: "marketing",
      unit: "piece",
      options: [
        { key: "matte_single", label: "Standard / Matte / Single-sided" },
        { key: "gloss_double", label: "Standard / Gloss cardstock / Double-sided" },
      ],
      stockPhotos: [{ url: "/product-template-photos/lst_cards.jpg" }],
      clientTips: ["Send a clear, print-ready PDF."],
      machinesNeeded: [],
      addedItemIds: [],
    },
  ],
  readyTimes: [
    { code: "same_day", label: "Same day" },
    { code: "next_day", label: "Next working day" },
    { code: "2_3_days", label: "2–3 working days" },
  ],
});

function product(template: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return normalizeListing({
    id: "sci_1",
    name: "Flyers",
    active: false,
    version: 3,
    reviewStatus: "pending",
    hasApprovedVersion: false,
    template: { templateId: "tpl_flyers", managed: true, readyTime: "next_day", ...template },
    ...extra,
  })!;
}

function answer(listing: ReturnType<typeof product>) {
  return { status: "ok", value: { listing, prices: [{ optionKey: "standard", priceMinor: 1500 }] } };
}

beforeEach(() => {
  jest.clearAllMocks();
  (loadTemplateCatalogue as jest.Mock).mockResolvedValue({ status: "ok", value: catalogue });
});

describe("a GRIDGO template product", () => {
  it("confirms prices the GRIDGO team prepared — nothing is live before that", async () => {
    const prepared = product({ shopConfirmed: false });
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(prepared));
    (confirmTemplatePrices as jest.Mock).mockResolvedValue({ status: "ok", value: product({ shopConfirmed: true }, { active: true }) });

    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText("Prices to confirm")).toBeTruthy();
    // No Live switch until the shop confirms.
    expect(screen.queryByLabelText("Show to clients")).toBeNull();
    expect(screen.getByDisplayValue("15")).toBeTruthy();

    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(product({ shopConfirmed: true }, { active: true })));
    await fireEvent.press(screen.getByLabelText("Confirm prices"));
    await waitFor(() => expect(confirmTemplatePrices).toHaveBeenCalledWith(prepared));
    expect(await screen.findByText(/Confirmed. The GRIDGO team checks the prices today/)).toBeTruthy();
    await view.unmount();
  });

  it("saves a corrected table as the confirmation, at full prices", async () => {
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(product({ shopConfirmed: false })));
    (saveTemplateProduct as jest.Mock).mockResolvedValue({ status: "ok", value: product({ shopConfirmed: true }) });

    const view = await render(<TemplateProductScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Full price for A5 / Glossy, per piece"), "16");
    await fireEvent.press(screen.getByLabelText("Save and confirm"));
    await waitFor(() =>
      expect(saveTemplateProduct).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        expect.objectContaining({ templateId: "tpl_flyers", readyTime: "next_day", prices: [{ optionKey: "standard", priceMinor: 1600 }] }),
      ),
    );
    await view.unmount();
  });

  it("will not save a ₱0 price", async () => {
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(product({ shopConfirmed: true })));
    const view = await render(<TemplateProductScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Full price for A5 / Glossy, per piece"), "0");
    await fireEvent.press(screen.getByLabelText("Save changes"));
    expect(screen.getByText("Enter a price above ₱0, or untick it.")).toBeTruthy();
    expect(saveTemplateProduct).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("draws no save action until something changed, and says a new price is for new orders only", async () => {
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(product({ shopConfirmed: true })));
    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText(/A new price is for new orders only/)).toBeTruthy();
    expect(screen.queryByLabelText("Save changes")).toBeNull();
    await view.unmount();
  });

  it("hides and shows instantly, even while the price check is pending", async () => {
    const hidden = product({ shopConfirmed: true });
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(hidden));
    (setLive as jest.Mock).mockResolvedValue({ status: "ok", value: product({ shopConfirmed: true }, { active: true }) });

    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText("Hidden. Clients cannot see it.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Show to clients"));
    await waitFor(() => expect(setLive).toHaveBeenCalledWith(hidden, true));
    expect(await screen.findByText("Live. Clients can order it.")).toBeTruthy();
    await view.unmount();
  });

  it("keeps unsaved price edits after visiting another page and coming back", async () => {
    (loadTemplateProduct as jest.Mock).mockResolvedValue(answer(product({ shopConfirmed: true })));
    const view = await render(<TemplateProductScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Full price for A5 / Glossy, per piece"), "18");
    expect(screen.getByLabelText("Save changes")).toBeTruthy();
    const loads = (loadTemplateProduct as jest.Mock).mock.calls.length;

    await refocus();

    expect((loadTemplateProduct as jest.Mock).mock.calls.length).toBe(loads);
    expect(screen.getByDisplayValue("18")).toBeTruthy();
    expect(screen.getByLabelText("Save changes")).toBeTruthy();
    await view.unmount();
  });
});

describe("an Add products product page", () => {
  function addProductsListing(extra: Record<string, unknown> = {}) {
    return normalizeListing({
      id: "sci_1",
      name: "Business cards",
      subcategoryCode: "business_cards",
      basePriceMinor: 30000,
      pricingUnit: "per_package",
      packageQty: 100,
      unitName: "box",
      minimumOrderQuantity: 1,
      minimumOrderPieces: 100,
      active: true,
      version: 1,
      reviewStatus: "pending",
      hasApprovedVersion: false,
      turnaroundMode: "override",
      turnaroundDays: 3,
      minimumTurnaroundDays: 2,
      optionGroups: [
        {
          id: "sci_1_template_variants",
          name: "Option",
          kind: "spec",
          required: true,
          sortOrder: 0,
          options: [
            { id: "sco_1", label: "Standard / One side", priceModifierMinor: 0, active: true, sortOrder: 0 },
          ],
        },
      ],
      template: {
        addProductsServiceId: "ap_business_cards",
        managed: true,
        shopConfirmed: true,
        readyTime: "2_3_days",
        unit: "piece",
        addProductsUnit: { code: "box", packQty: 100 },
        groupId: "sci_1_template_variants",
        optionKeys: { sco_1: "standard.one_side" },
      },
      ...extra,
    })!;
  }

  it("shows the saved price table, unit and minimum order with unit, and never shows unrelated v1 template options", async () => {
    const listing = addProductsListing();
    (loadTemplateProduct as jest.Mock).mockResolvedValue({
      status: "ok",
      value: { listing, prices: [{ optionKey: "standard.one_side", priceMinor: 30000 }] },
    });

    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText("Standard / One side")).toBeTruthy();
    expect(screen.getByText("₱300.00")).toBeTruthy();
    expect(screen.getAllByText(/per box of 100/).length).toBeGreaterThan(0);
    expect(screen.getByText("1 box of 100 (100 pieces)")).toBeTruthy();
    expect(screen.getByText("Price check today")).toBeTruthy();
    expect(screen.getByText("2–3 working days")).toBeTruthy();

    // Unrelated v1 template options must never appear or overwrite the saved table.
    expect(screen.queryByText("Standard / Matte / Single-sided")).toBeNull();
    expect(screen.queryByText("Standard / Gloss cardstock / Double-sided")).toBeNull();
    expect(screen.queryByText("Price shows here")).toBeNull();
    expect(screen.queryByText("GRIDGO photo")).toBeNull();

    // Editing hands off to today's Add products save path, never the v1 template save.
    await fireEvent.press(screen.getByLabelText("Edit prices and ready time"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products",
      params: { from: "product", service: "ap_business_cards" },
    });
    expect(saveTemplateProduct).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("still opens and shows the saved table when the v1 template catalogue has no match or is unavailable", async () => {
    const listing = addProductsListing({
      subcategoryCode: "custom_merch",
      unitName: undefined,
      minimumOrderPieces: undefined,
      minimumOrderQuantity: 1,
    });
    (loadTemplateCatalogue as jest.Mock).mockResolvedValueOnce({ status: "not_open_yet" });
    (loadTemplateProduct as jest.Mock).mockResolvedValue({
      status: "ok",
      value: { listing, prices: [{ optionKey: "standard.one_side", priceMinor: 30000 }] },
    });

    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText("Standard / One side")).toBeTruthy();
    // Older server without unitName / minimumOrderPieces falls back to "pack of 100 (100 pieces)".
    expect(screen.getByText("1 pack of 100 (100 pieces)")).toBeTruthy();
    await view.unmount();
  });

  it("reads the saved table again when the shop comes back from editing it", async () => {
    (loadTemplateProduct as jest.Mock).mockResolvedValue({
      status: "ok",
      value: { listing: addProductsListing(), prices: [{ optionKey: "standard.one_side", priceMinor: 30000 }] },
    });
    const view = await render(<TemplateProductScreen />);
    expect(await screen.findByText("₱300.00")).toBeTruthy();

    (loadTemplateProduct as jest.Mock).mockResolvedValue({
      status: "ok",
      value: {
        listing: addProductsListing({ basePriceMinor: 35000 }),
        prices: [{ optionKey: "standard.one_side", priceMinor: 35000 }],
      },
    });
    await refocus();
    expect(await screen.findByText("₱350.00")).toBeTruthy();
    await view.unmount();
  });
});
