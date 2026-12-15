import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsPricesScreen from "@/app/shop/add-products/prices";
import AddProductsFilesPlaceholder from "@/app/shop/add-products/files";
import AddProductsReviewScreen from "@/app/shop/add-products/review";
import AddProductsPackSizeSheet from "@/app/shop/add-products/pack-size";
import AddProductsCustomUnitSheet from "@/app/shop/add-products/custom-unit";
import AddProductsRenameRowSheet from "@/app/shop/add-products/rename-row";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import * as api from "@/lib/api";
import { liveGeneration, setLiveOwner } from "@/lib/live";
import { useAddProducts } from "@/store/addProducts";

const mockPreventRemove: { prevent: boolean; callback: ((options: { data: { action: unknown } }) => void) | null }[] = [];
jest.mock("expo-router/react-navigation", () => ({
  usePreventRemove: (prevent: boolean, callback: (options: { data: { action: unknown } }) => void) => {
    mockPreventRemove.push({ prevent, callback });
  },
}));

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    back: jest.fn(),
    dismiss: jest.fn(),
    dismissTo: jest.fn(),
  },
  useNavigation: jest.fn(() => ({ addListener: jest.fn(() => () => undefined), dispatch: jest.fn() })),
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(),
  getAddProducts: jest.fn(),
  getTemplateProduct: jest.fn(),
}));

async function openVisitWith(categoryCode: string, serviceIds: string[]) {
  useAddProducts.getState().enterFlow();
  await useAddProducts.getState().loadForVisit(liveGeneration());
  for (const id of serviceIds) {
    useAddProducts.getState().toggle(categoryCode, id);
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  setLiveOwner("shop_1|open|||");
  useAddProducts.getState().reset();
  useAddProducts.setState({ activeScreens: 0 });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: false } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
});

describe("Add products A2: generic price grid across all 8 open services", () => {
  it.each([
    {
      serviceId: "ap_document_printing",
      category: "document_publication",
      overline: "Step 3 of 3 · Price · Documents",
      title: "Your base prices",
      expectedRows: ["B&W", "Light colour", "Full colour"],
      expectedCols: ["A4", "Short", "Long", "A3"],
      expectedUnit: "/page",
      hasUnitBar: false,
      hasMinimum: false,
      hasReady: false,
      noteBody: "Clients pay these prices. You can lower a price in chat anytime. Big jobs above the limit can be talked over in chat.",
      noteTitle: null,
    },
    {
      serviceId: "ap_plans",
      category: "specialized_prototyping",
      overline: "Step 3 of 3 · Price · Plans",
      title: "Your base prices",
      expectedRows: ["Whiteprint", "Blue ink", "Blue paper"],
      expectedCols: ["A2", "20×30", "A1", "24×36", "30×40", "A0", "36×42"],
      expectedUnit: "/sheet",
      hasUnitBar: false,
      hasMinimum: false,
      hasReady: false,
      noteBody: "Clients pay these prices. You can lower a price in chat anytime. Big jobs above the limit can be talked over in chat.",
      noteTitle: null,
    },
    {
      serviceId: "ap_id_photos",
      category: "document_publication",
      overline: "Step 3 of 3 · Price · ID photos",
      title: "Your base prices",
      expectedRows: ["1×1", "2×2", "Passport", "Mixed set"],
      expectedCols: ["Print my photo", "Shoot in shop"],
      expectedUnit: "/set",
      hasUnitBar: true,
      hasMinimum: false,
      hasReady: true,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
    {
      serviceId: "ap_flyers",
      category: "marketing_collateral",
      overline: "Step 3 of 3 · Price · Flyers",
      title: "Your base prices",
      expectedRows: ["A6", "A5", "A4", "Short"],
      expectedCols: ["One side", "Two sides"],
      expectedUnit: "/pack",
      hasUnitBar: true,
      hasMinimum: true,
      hasReady: true,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
    {
      serviceId: "ap_brochures",
      category: "marketing_collateral",
      overline: "Step 3 of 3 · Price · Brochures",
      title: "Your base prices",
      expectedRows: ["Bi-fold", "Tri-fold", "Z-fold", "Company profile"],
      expectedCols: ["Matte 150gsm", "Glossy"],
      expectedUnit: "/pack",
      hasUnitBar: true,
      hasMinimum: true,
      hasReady: true,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
    {
      serviceId: "ap_business_cards",
      category: "marketing_collateral",
      overline: "Step 3 of 3 · Price · Business cards",
      title: "Your base prices",
      expectedRows: ["Standard", "Matte", "Glossy", "Textured"],
      expectedCols: ["One side", "Two sides"],
      expectedUnit: "/box",
      hasUnitBar: true,
      hasMinimum: true,
      hasReady: true,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
    {
      serviceId: "ap_stickers",
      category: "marketing_collateral",
      overline: "Step 3 of 3 · Price · Stickers",
      title: "Stickers",
      expectedRows: ["Matte paper", "Glossy paper", "Vinyl", "Clear"],
      expectedCols: ["Print only", "Kiss cut", "Die cut"],
      expectedUnit: "/sheet",
      hasUnitBar: false,
      hasMinimum: true,
      hasReady: false,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
    {
      serviceId: "ap_shirts",
      category: "corporate_event_merch",
      overline: "Step 3 of 3 · Price · Shirts",
      title: "Your base prices",
      expectedRows: ["Plain shirt", "Sport shirt", "Office shirt"],
      expectedCols: ["Front only", "Front + back"],
      expectedUnit: "/shirt",
      hasUnitBar: true,
      hasMinimum: true,
      hasReady: true,
      noteBody: "Clients see them as starting prices. You can still talk and change the price for each job in chat.",
      noteTitle: "These are base prices",
    },
  ])(
    "renders $serviceId from the real server fixture with exact rows, columns, unit, controls and note",
    async (spec) => {
      await openVisitWith(spec.category, [spec.serviceId]);
      (useLocalSearchParams as jest.Mock).mockReturnValue({ category: spec.category });

      const view = await render(<AddProductsPricesScreen />);

      expect(screen.getByText(spec.overline)).toBeTruthy();
      expect(screen.getAllByText(spec.title).length).toBeGreaterThanOrEqual(1);
      for (const rowLabel of spec.expectedRows) {
        expect(screen.getAllByText(rowLabel).length).toBeGreaterThanOrEqual(1);
      }
      for (const colLabel of spec.expectedCols) {
        expect(screen.getAllByText(colLabel).length).toBeGreaterThanOrEqual(1);
      }
      expect(screen.getAllByText(spec.expectedUnit).length).toBeGreaterThanOrEqual(1);
      expect(Boolean(screen.queryByTestId("price-unit-bar"))).toBe(spec.hasUnitBar);
      expect(Boolean(screen.queryByTestId("minimum-order-card"))).toBe(spec.hasMinimum);
      expect(Boolean(screen.queryByTestId("ready-in-chips"))).toBe(spec.hasReady);
      expect(screen.getByText(spec.noteBody)).toBeTruthy();
      if (spec.noteTitle) {
        expect(screen.getByText(spec.noteTitle)).toBeTruthy();
      } else {
        expect(screen.queryByText("These are base prices")).toBeNull();
      }
      // Stickers per logo tab is out of scope in A2 (Q11).
      expect(screen.queryByText("Per logo")).toBeNull();

      await view.unmount();
    },
  );
});

describe("Add products A2: whole pesos, empty boxes, units, pack sheet, custom unit, minimum", () => {
  it("keeps raw text with an inline whole-peso error when typing 12.50 or 12,50 key by key or pasting, never storing 125000, and drops empty boxes (Q5, F1)", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesScreen />);

    const a6One = screen.getByTestId("price-box-a6.one_side");
    const a6Two = screen.getByTestId("price-box-a6.two_sides");

    // Type "12.50" one key at a time: raw text stays in the box, error appears,
    // draft never holds priceMinor 125000, and Clients see never reflects it.
    let typed = "";
    for (const ch of "12.50") {
      typed += ch;
      await fireEvent.changeText(a6One, typed);
      expect(
        useAddProducts.getState().drafts.ap_flyers?.prices.some((p) => p.priceMinor === 125000),
      ).toBe(false);
    }
    expect(a6One.props.value).toBe("12.50");
    expect(screen.getByText("Whole pesos only, no centavos")).toBeTruthy();
    expect(useAddProducts.getState().drafts.ap_flyers?.prices).toEqual([]);
    expect(screen.getByTestId("add-products-clients-see").props.children).not.toContain("1250");

    // Correcting the text to "12" clears the error and stores 1200.
    await fireEvent.changeText(a6One, "12");
    expect(a6One.props.value).toBe("12");
    expect(screen.queryByText("Whole pesos only, no centavos")).toBeNull();
    expect(useAddProducts.getState().drafts.ap_flyers?.prices).toEqual([
      { optionKey: "a6.one_side", priceMinor: 1200 },
    ]);

    // Typing "12,50" key by key in a second box also keeps raw text, shows the error, and never stores 125000.
    let commaTyped = "";
    for (const ch of "12,50") {
      commaTyped += ch;
      await fireEvent.changeText(a6Two, commaTyped);
      expect(
        useAddProducts.getState().drafts.ap_flyers?.prices.some((p) => p.priceMinor === 125000),
      ).toBe(false);
    }
    expect(a6Two.props.value).toBe("12,50");
    expect(screen.getByText("Whole pesos only, no centavos")).toBeTruthy();
    expect(useAddProducts.getState().drafts.ap_flyers?.prices).toEqual([
      { optionKey: "a6.one_side", priceMinor: 1200 },
    ]);

    // Pasting "12.50" directly keeps the raw text, shows the error, and stores no price.
    await fireEvent.changeText(a6Two, "");
    await fireEvent.changeText(a6Two, "12.50");
    expect(a6Two.props.value).toBe("12.50");
    expect(screen.getByText("Whole pesos only, no centavos")).toBeTruthy();
    expect(useAddProducts.getState().drafts.ap_flyers?.prices).toEqual([
      { optionKey: "a6.one_side", priceMinor: 1200 },
    ]);

    // Clearing removes the box and its error; valid whole pesos store cleanly.
    await fireEvent.changeText(a6Two, "");
    expect(screen.queryByText("Whole pesos only, no centavos")).toBeNull();
    await fireEvent.changeText(a6One, "450");
    expect(useAddProducts.getState().drafts.ap_flyers?.prices).toEqual([
      { optionKey: "a6.one_side", priceMinor: 45000 },
    ]);

    await view.unmount();
  });

  it("relabels every box when unit changes, warns when prices are already typed, and steps minimum by pack size", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesScreen />);

    expect(screen.getAllByText("/pack")).toHaveLength(8);
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(100);

    // Step by pack size (100): 100 -> 200 -> 100, and floor stays 100.
    await fireEvent.press(screen.getByTestId("minimum-order-plus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(200);
    await fireEvent.press(screen.getByTestId("minimum-order-minus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(100);

    // Type a price, then switch unit to Piece: every box relabels to /pc, value stays, notice appears, step becomes 1.
    await fireEvent.changeText(screen.getByTestId("price-box-a6.one_side"), "450");
    await fireEvent.press(screen.getByTestId("price-unit-pc"));

    expect(screen.getAllByText("/pc")).toHaveLength(8);
    expect(screen.queryByText("/pack")).toBeNull();
    expect(screen.getByTestId("price-box-a6.one_side").props.value).toBe("450");
    expect(screen.getByTestId("price-unit-changed-notice")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("minimum-order-minus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(99);

    await view.unmount();
  });

  it("opens Pack size sheet from editable pack chip, enforces bounds 2..10,000, updates minimum step, and preserves typed prices", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-a6.one_side"), "500");

    // Selected Pack of 100 chip with pencil opens pack-size sheet.
    await fireEvent.press(screen.getByTestId("price-unit-pack"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/pack-size",
      params: { serviceId: "ap_flyers", unitCode: "pack" },
    });

    // Mount Pack size sheet over the live Prices screen (mirrors formSheet presentation).
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      category: "marketing_collateral",
      serviceId: "ap_flyers",
      unitCode: "pack",
    });
    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsPackSizeSheet />
      </View>,
    );
    expect(screen.getByText("Pack size")).toBeTruthy();
    expect(screen.getByTestId("sheet-close")).toBeTruthy();

    const input = screen.getByLabelText("Pieces per pack");
    await fireEvent.changeText(input, "1");
    expect(screen.getByText(/2.*10,000/)).toBeTruthy();
    expect(screen.queryByTestId("pack-size-save")).toBeNull();

    await fireEvent.changeText(input, "10001");
    expect(screen.getByText(/2.*10,000/)).toBeTruthy();
    expect(screen.queryByTestId("pack-size-save")).toBeNull();

    await fireEvent.changeText(input, "50");
    await fireEvent.press(screen.getByTestId("pack-size-save"));
    expect(router.back).toHaveBeenCalled();

    // Dismiss sheet: Prices behind kept 500, chip reads Pack of 50, minimum steps by 50.
    await view.rerender(<AddProductsPricesScreen />);
    expect(screen.getByText("Pack of 50")).toBeTruthy();
    expect(screen.getByTestId("price-box-a6.one_side").props.value).toBe("500");
    await fireEvent.press(screen.getByTestId("minimum-order-minus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(50);

    await view.unmount();
  });

  it("opens Custom unit sheet from + Other, relabels boxes and keeps typed prices", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-a5.one_side"), "900");

    await fireEvent.press(screen.getByTestId("price-unit-other"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/custom-unit",
      params: { serviceId: "ap_flyers" },
    });

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      category: "marketing_collateral",
      serviceId: "ap_flyers",
    });
    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsCustomUnitSheet />
      </View>,
    );
    expect(screen.getByText("Custom unit")).toBeTruthy();
    expect(screen.getByTestId("sheet-close")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Unit name"), "Ream");
    await fireEvent.changeText(screen.getByLabelText("Pieces per unit (optional)"), "500");
    await fireEvent.press(screen.getByTestId("custom-unit-save"));
    expect(router.back).toHaveBeenCalled();

    await view.rerender(<AddProductsPricesScreen />);
    expect(screen.getAllByText("/ream")).toHaveLength(8);
    expect(screen.getByText("Ream of 500")).toBeTruthy();
    expect(screen.getByTestId("price-box-a5.one_side").props.value).toBe("900");
    // Minimum aligned up to 500 (1 ream of 500).
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(500);

    await view.unmount();
  });

  it("returns Flyers minimum to 100 on pack 100 -> 30 -> 100 and reports minimum movement in unit notice (F2)", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      category: "marketing_collateral",
      serviceId: "ap_flyers",
      unitCode: "pack",
    });

    const view = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(100);

    // Pack 100 -> 30 aligns 100 up to 120 and says so in the unit-change notice.
    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsPackSizeSheet />
      </View>,
    );
    await fireEvent.changeText(screen.getByLabelText("Pieces per pack"), "30");
    await fireEvent.press(screen.getByTestId("pack-size-save"));
    await view.rerender(<AddProductsPricesScreen />);

    expect(screen.getByTestId("minimum-order-value").props.children).toBe(120);
    expect(screen.getByTestId("price-unit-changed-notice").props.children).toContain("120");

    // Pack 30 -> back to 100 re-aligns from remembered 100 (NOT 120) so minimum returns to 100.
    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsPackSizeSheet />
      </View>,
    );
    await fireEvent.changeText(screen.getByLabelText("Pieces per pack"), "100");
    await fireEvent.press(screen.getByTestId("pack-size-save"));
    await view.rerender(<AddProductsPricesScreen />);

    expect(screen.getByTestId("minimum-order-value").props.children).toBe(100);
    expect(screen.getByTestId("price-unit-changed-notice").props.children).toContain("100");

    await view.unmount();
  });

  it("keeps Jackets Soon and stores the six Merch options independently per shirt, shirt included", async () => {
    const category = "corporate_event_merch";
    await openVisitWith(category, []);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category });
    const services = await render(<AddProductsServicesScreen />);
    expect(screen.getByLabelText("Jackets, soon")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_shirts"));
    await services.unmount();
    await render(<AddProductsPricesScreen />);
    expect(screen.getByText(/Price per shirt, shirt and full colour print included/)).toBeTruthy();
    const keys = [
      "plain_shirt.front_only", "plain_shirt.front_back",
      "sport_shirt.front_only", "sport_shirt.front_back",
      "office_shirt.front_only", "office_shirt.front_back",
    ];
    expect(screen.getAllByTestId(/^price-box-/)).toHaveLength(keys.length);
    for (const [index, key] of keys.entries()) {
      const cell = screen.getByTestId(`price-box-${key}`);
      expect(cell.props.accessibilityLabel).toMatch(/\/shirt$/);
      await fireEvent.changeText(cell, String(index + 1));
    }
    expect(useAddProducts.getState().drafts.ap_shirts?.prices).toEqual(
      keys.map((optionKey, index) => ({ optionKey, priceMinor: (index + 1) * 100 })),
    );
  });

  it("steps Shirts minimum by 1 for Shirt and by 12 for Dozen, returning to 1 on shirt -> dozen -> shirt (Q12, B11, F2)", async () => {
    await openVisitWith("corporate_event_merch", ["ap_shirts"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "corporate_event_merch" });

    const view = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(1);

    // Switching to Dozen aligns 1 -> 12 and says so in the unit-change notice; Dozen is not editable.
    await fireEvent.press(screen.getByTestId("price-unit-dozen"));
    expect(screen.getAllByText("/dozen")).toHaveLength(6);
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(12);
    expect(screen.getByTestId("price-unit-changed-notice").props.children).toContain("12");
    await fireEvent.press(screen.getByTestId("price-unit-dozen"));
    expect(router.push).not.toHaveBeenCalled();

    // Switching back to Shirt restores remembered minimum 1 (no ratchet to 12!).
    await fireEvent.press(screen.getByTestId("price-unit-shirt"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(1);
    expect(screen.getByTestId("price-unit-changed-notice").props.children).toContain("1");

    // Explicit user stepping on Shirt updates remembered minimum (1 -> 2), then Dozen steps by 12 (12 -> 24).
    await fireEvent.press(screen.getByTestId("minimum-order-plus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(2);
    await fireEvent.press(screen.getByTestId("price-unit-dozen"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(12);
    await fireEvent.press(screen.getByTestId("minimum-order-plus"));
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(24);

    await view.unmount();
  });

  it("switches Stickers sheet size (A4 / A3) while preserving both sizes' entered prices", async () => {
    await openVisitWith("marketing_collateral", ["ap_stickers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-matte_paper.kiss_cut.a4"), "85");

    await fireEvent.press(screen.getByTestId("price-extra-a3"));
    await fireEvent.changeText(screen.getByTestId("price-box-matte_paper.kiss_cut.a3"), "150");

    await fireEvent.press(screen.getByTestId("price-extra-a4"));
    expect(screen.getByTestId("price-box-matte_paper.kiss_cut.a4").props.value).toBe("85");

    expect(useAddProducts.getState().drafts.ap_stickers?.prices).toEqual([
      { optionKey: "matte_paper.kiss_cut.a4", priceMinor: 8500 },
      { optionKey: "matte_paper.kiss_cut.a3", priceMinor: 15000 },
    ]);

    await view.unmount();
  });
});

describe("Add products A2: Plans row rename, paging, back persistence, and switch-off", () => {
  it("renames a Plans row through the Rename sheet and keeps typed prices", async () => {
    await openVisitWith("specialized_prototyping", ["ap_plans"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });

    const view = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-blue_paper.a0"), "120");

    await fireEvent.press(screen.getByTestId("price-row-rename-blue_paper"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/rename-row",
      params: { serviceId: "ap_plans", rowKey: "blue_paper" },
    });

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      category: "specialized_prototyping",
      serviceId: "ap_plans",
      rowKey: "blue_paper",
    });
    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsRenameRowSheet />
      </View>,
    );
    expect(screen.getByText("What do you call Blue paper?")).toBeTruthy();
    expect(screen.getByTestId("sheet-close")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Your name (optional)"), "Blueprint");
    await fireEvent.press(screen.getByTestId("rename-row-save"));
    expect(router.back).toHaveBeenCalled();

    await view.rerender(<AddProductsPricesScreen />);
    expect(screen.getByText("you call it: Blueprint")).toBeTruthy();
    expect(screen.getByTestId("price-box-blue_paper.a0").props.value).toBe("120");
    expect(useAddProducts.getState().drafts.ap_plans?.rowNames).toEqual({ blue_paper: "Blueprint" });

    await view.unmount();
  });

  it("pages 1 of 2 -> 2 of 2 across Documents and Plans and preserves both pages' entries", async () => {
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "0",
    });
    const page1 = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Documents")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("Next: Plans prices")).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("price-box-light.a4"), "10");
    await fireEvent.changeText(screen.getByTestId("price-box-full.a4"), "20");
    await fireEvent.press(screen.getByTestId("add-products-price-next"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/prices",
      params: { services: "ap_document_printing,ap_plans", index: "1" },
    });

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });
    const page2 = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Plans")).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(screen.getByText("Next: ready time")).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("price-box-whiteprint_bw.a0"), "75");
    await fireEvent.press(screen.getByTestId("add-products-price-next"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/files",
      params: { services: "ap_document_printing,ap_plans" },
    });

    // Review summarizes both pages' entries.
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
    });
    const reviewView = await render(<AddProductsReviewScreen />);
    expect(screen.getByTestId("review-summary-ap_document_printing").props.children).toBe("2 prices · from ₱10 · 15 min");
    expect(screen.getByTestId("review-summary-ap_plans").props.children).toBe("1 price · from ₱75 · 1 hour");
    await reviewView.unmount();

    await page2.unmount();
    await page1.unmount();

    // Re-mounting page 1 before visit leaves? Verify while visit is active (tested below).
  });

  it("keeps entered prices when going back to Services and forward to Prices again", async () => {
    const categoryView = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const servicesView = await render(<AddProductsServicesScreen />);
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));

    const firstPrices = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-a6.one_side"), "480");
    await fireEvent.press(screen.getByTestId("minimum-order-plus"));
    await firstPrices.unmount(); // simulates pressing Back to Services

    // Re-enter Prices from Services: entered prices and minimum are still there.
    const secondPrices = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("price-box-a6.one_side").props.value).toBe("480");
    expect(screen.getByTestId("minimum-order-value").props.children).toBe(200);

    await secondPrices.unmount();
    await servicesView.unmount();
    await categoryView.unmount();
    expect(useAddProducts.getState().drafts).toEqual({});
  });

  it("hands off to today's flow when the switch is off on Prices or Files cold deep link", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const pricesOff = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    await pricesOff.unmount();

    jest.clearAllMocks();
    const filesOff = await render(<AddProductsFilesPlaceholder />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    await filesOff.unmount();
  });

  it("renders arbitrary server-supplied rows, columns and Q4 notes from data rather than hard-coding services", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      categories: [
        { code: "custom_cat", name: "Custom", shortName: "Custom", subtitle: "New", symbol: "package", status: "open", openCount: 1 },
      ],
      services: [
        {
          id: "ap_new_from_server",
          version: 1,
          subcategoryCode: "custom_sub",
          categoryCode: "custom_cat",
          status: "open",
          name: "Labels",
          subtitle: "Roll labels",
          symbol: "sticker",
          sortOrder: 10,
          express: null,
          tabs: null,
          bigOrderLimit: null,
          table: {
            title: "Your base prices",
            subtitle: "Whole pesos.",
            rowHeader: "Material",
            rows: [
              { key: "kraft", label: "Kraft", hint: "brown paper" },
              { key: "foil", label: "Gold foil", hint: "shiny" },
            ],
            columns: [
              { key: "sm", label: "2×2", hint: "in" },
              { key: "lg", label: "4×4", hint: "in" },
            ],
            extraAxis: null,
            notes: ["Server-supplied note line."],
            priceNote: { title: null, body: "Server-supplied fixed note." },
          },
          units: { fixed: null, choices: [{ code: "pack", packQty: 250, editable: true }], default: "pack", allowOther: true },
          minimumOrder: null,
          readyChips: { choices: ["next_day", "2_3_days"], default: "next_day" },
          expressReadyMinutes: null,
          goLive: "review",
          options: [],
          addedItemIds: [],
        },
      ],
      readyTimes: SAMPLE_ADD_PRODUCTS_PAYLOAD.readyTimes,
    });
    await openVisitWith("custom_cat", ["ap_new_from_server"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "custom_cat" });

    const view = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Kraft")).toBeTruthy();
    expect(screen.getByText("Gold foil")).toBeTruthy();
    expect(screen.getByText("2×2")).toBeTruthy();
    expect(screen.getByText("4×4")).toBeTruthy();
    expect(screen.getByText("Pack of 250")).toBeTruthy();
    expect(screen.getByText("Server-supplied note line.")).toBeTruthy();
    expect(screen.getByText("Server-supplied fixed note.")).toBeTruthy();
    expect(screen.queryByText("These are base prices")).toBeNull();
    await view.unmount();
  });

  it("closing Pack size or Rename sheet without saving leaves typed prices and choices untouched", async () => {
    await openVisitWith("marketing_collateral", ["ap_flyers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      category: "marketing_collateral",
      serviceId: "ap_flyers",
      unitCode: "pack",
    });

    const view = await render(<AddProductsPricesScreen />);
    await fireEvent.changeText(screen.getByTestId("price-box-a6.one_side"), "350");

    await view.rerender(
      <View>
        <AddProductsPricesScreen />
        <AddProductsPackSizeSheet />
      </View>,
    );
    await fireEvent.changeText(screen.getByLabelText("Pieces per pack"), "25");
    await fireEvent.press(screen.getByTestId("sheet-close"));
    expect(router.back).toHaveBeenCalled();

    await view.rerender(<AddProductsPricesScreen />);
    expect(screen.getByText("Pack of 100")).toBeTruthy();
    expect(screen.getByTestId("price-box-a6.one_side").props.value).toBe("350");
    await view.unmount();
  });
});

describe("Add products A2b: Express pair (Q5) and Stickers subtitle (Q6)", () => {
  it("keeps Document printing entries on back from Plans 2 of 2 and preserves Plans entries when paging back and forth (Q5)", async () => {
    const categoryView = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Documents & Publications")).toBeTruthy();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const servicesView = await render(<AddProductsServicesScreen />);
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ checked: true });

    // Page 1 of 2: Document printing
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
    });
    const docsPage = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Documents")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("Next: Plans prices")).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("price-box-bw.a4"), "3");
    await fireEvent.changeText(screen.getByTestId("price-box-light.a4"), "10");

    // Push Page 2 of 2: Plans (native stack push keeps docsPage mounted underneath, and also persists in store)
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });
    const plansPage = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Plans")).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(screen.getByText("Next: ready time")).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("price-box-whiteprint_bw.a0"), "75");

    // Simulate header back / hardware back from Plans 2 of 2 -> returns to Document printing 1 of 2 with entries kept.
    await plansPage.unmount();
    await docsPage.unmount();
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "0",
    });
    const docsReturned = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByTestId("price-box-bw.a4").props.value).toBe("3");
    expect(screen.getByTestId("price-box-light.a4").props.value).toBe("10");

    // Going forward to Plans 2 of 2 again keeps Plans entries too.
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });
    const plansReturned = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(screen.getByTestId("price-box-whiteprint_bw.a0").props.value).toBe("75");

    await plansReturned.unmount();
    await docsReturned.unmount();
    await servicesView.unmount();
    await categoryView.unmount();
    expect(useAddProducts.getState().drafts).toEqual({});
  });

  it("pages Document printing 1 of 3 -> Plans 2 of 3 -> ID photos 3 of 3 when all three are chosen (Q5)", async () => {
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans,ap_id_photos",
      index: "0",
    });
    const p1 = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Documents")).toBeTruthy();
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect(screen.getByText("Next: Plans prices")).toBeTruthy();
    await p1.unmount();

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans,ap_id_photos",
      index: "1",
    });
    const p2 = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Plans")).toBeTruthy();
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(screen.getByText("Next: ID photos prices")).toBeTruthy();
    await p2.unmount();

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans,ap_id_photos",
      index: "2",
    });
    const p3 = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · ID photos")).toBeTruthy();
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.getByText("Next")).toBeTruthy();
    await p3.unmount();

    useAddProducts.getState().leaveFlow();
  });

  it("shows Document printing alone with no page counter when Plans is unticked, and Plans alone from Specialized (Q5)", async () => {
    await openVisitWith("document_publication", ["ap_document_printing"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });

    const docsAlone = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Documents")).toBeTruthy();
    expect(screen.queryByText("1 of 2")).toBeNull();
    expect(screen.getByText("Next: ready time")).toBeTruthy();
    await docsAlone.unmount();
    useAddProducts.getState().leaveFlow();

    await openVisitWith("specialized_prototyping", ["ap_plans"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });
    const plansAlone = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Plans")).toBeTruthy();
    expect(screen.queryByText("2 of 2")).toBeNull();
    expect(screen.getByText("Next: ready time")).toBeTruthy();
    await plansAlone.unmount();
    useAddProducts.getState().leaveFlow();
  });

  it("prefills an existing Plans table from GET /me/template-products/:id, recovers on retry, preserves edits across back/forward, and never duplicates (Q5)", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_plans" ? { ...s, addedItemIds: ["sci_plans_1"] } : s,
      ),
    });
    (api.getTemplateProduct as jest.Mock)
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce({
        item: {
          id: "sci_plans_1",
          version: 3,
          unitName: "sheet",
          minimumOrderPieces: null,
          template: {
            addProductsServiceId: "ap_plans",
            addProductsServiceVersion: 1,
            addProductsUnit: { code: "sheet", packQty: null, customName: null },
            readyTime: 60,
            rowNames: { blue_paper: "Blueprint" },
          },
        },
        prices: [
          { optionKey: "whiteprint_bw.a2_20x30", priceMinor: 2500 },
          { optionKey: "blue_paper.a0", priceMinor: 12000 },
        ],
      });

    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });
    const plansView = await render(<AddProductsPricesScreen />);

    // First attempt failed -> error notice shown, empty grid is NOT shown over the existing table.
    expect(await screen.findByText(/Cannot reach GRIDGO/)).toBeTruthy();
    expect(screen.queryByTestId("price-box-blue_paper.a0")).toBeNull();

    // Retry loads and prefills the existing Plans table.
    await fireEvent.press(screen.getByLabelText("Try again"));
    const blueA0 = await screen.findByTestId("price-box-blue_paper.a0");
    expect(blueA0.props.value).toBe("120");
    expect(screen.getByTestId("price-box-whiteprint_bw.a2_20x30").props.value).toBe("25");
    expect(screen.getByText("you call it: Blueprint")).toBeTruthy();
    expect(screen.getByText("2 of 2")).toBeTruthy();
    expect(useAddProducts.getState().drafts.ap_plans?.existingItemId).toBe("sci_plans_1");
    expect(useAddProducts.getState().drafts.ap_plans?.existingItemVersion).toBe(3);

    // Edit a box, back out to page 1, return to page 2 -> edit stays and server is not refetched.
    await fireEvent.changeText(blueA0, "135");
    await plansView.unmount();

    const plansAgain = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("price-box-blue_paper.a0").props.value).toBe("135");
    expect(api.getTemplateProduct).toHaveBeenCalledTimes(2); // initial failed + 1 retry only
    expect(useAddProducts.getState().drafts.ap_plans?.existingItemId).toBe("sci_plans_1");

    // Reaching Review lists Documents and Plans once each (never duplicated).
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
    });
    const reviewView = await render(<AddProductsReviewScreen />);
    expect(screen.getAllByTestId("review-summary-ap_plans")).toHaveLength(1);
    expect(screen.getAllByTestId("review-summary-ap_document_printing")).toHaveLength(1);
    expect(screen.getByTestId("review-summary-ap_plans").props.children).toMatch(/^2 prices · from ₱/);

    await reviewView.unmount();
    await plansAgain.unmount();
    useAddProducts.getState().leaveFlow();
  });

  it("drops an in-flight existing-Plans prefill if the acting context changes before it resolves (Q5)", async () => {
    let resolvePrefill!: (value: unknown) => void;
    const prefillPromise = new Promise<unknown>((res) => {
      resolvePrefill = res;
    });
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_plans" ? { ...s, addedItemIds: ["sci_shop_a_plans"] } : s,
      ),
    });
    (api.getTemplateProduct as jest.Mock).mockReturnValueOnce(prefillPromise);

    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });
    const view = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(api.getTemplateProduct).toHaveBeenCalledWith("sci_shop_a_plans"));

    // Acting context switches to another shop before Shop A's prefill resolves.
    await act(async () => {
      setLiveOwner("shop_2|open|||");
      resolvePrefill({
        item: { id: "sci_shop_a_plans", version: 2, template: { addProductsServiceId: "ap_plans" } },
        prices: [{ optionKey: "blue_paper.a0", priceMinor: 9900 }],
      });
      await Promise.resolve();
    });

    expect(useAddProducts.getState().drafts.ap_plans).toBeUndefined();
    await view.unmount();
    useAddProducts.getState().leaveFlow();
  });

  it("shows 'Set your price per sheet.' on Stickers while Per logo is hidden, and restores 'Set one or both ways to sell.' when Per logo opens (Q6)", async () => {
    // Hidden (default fixture: per_logo status is soon)
    await openVisitWith("marketing_collateral", ["ap_stickers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const hiddenView = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Set your price per sheet.")).toBeTruthy();
    expect(screen.queryByText("Set one or both ways to sell.")).toBeNull();
    await hiddenView.unmount();
    useAddProducts.getState().leaveFlow();

    // Shown (per_logo status is open)
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_stickers" && s.tabs
          ? {
              ...s,
              tabs: (s.tabs as { key: string; status: string }[]).map((t) =>
                t.key === "per_logo" ? { ...t, status: "open" } : t,
              ),
            }
          : s,
      ),
    });
    await openVisitWith("marketing_collateral", ["ap_stickers"]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const openView = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Set one or both ways to sell.")).toBeTruthy();
    expect(screen.queryByText("Set your price per sheet.")).toBeNull();
    await openView.unmount();
    useAddProducts.getState().leaveFlow();
  });

  it("hands off to today's flow when the switch is off on an Express pair deep link without reading Plans (Q5)", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      services: "ap_document_printing,ap_plans",
      index: "1",
    });

    const offView = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(api.getTemplateProduct).not.toHaveBeenCalled();
    await offView.unmount();
  });
});
