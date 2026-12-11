import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { DEFAULT_FILES_CHOICE } from "@/lib/addProductsSave";
import { router, useLocalSearchParams, useNavigation } from "expo-router";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsPricesScreen from "@/app/shop/add-products/prices";
import AddProductsFilesScreen from "@/app/shop/add-products/files";
import AddProductsReviewScreen from "@/app/shop/add-products/review";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import { liveGeneration, setLiveOwner } from "@/lib/live";
import { useAddProducts, useAddProductsResult } from "@/store/addProducts";
import { useHomePrinter } from "@/store/homePrinter";
import { askConfirm } from "@/store/sheets";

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
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: jest.fn(),
  useNavigation: jest.fn(),
}));

jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn() }));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(),
  getAddProducts: jest.fn(),
  getTemplateProduct: jest.fn(),
  listMyCatalogServices: jest.fn(),
  saveAddProducts: jest.fn(),
}));

const LINES = {
  services: [
    { id: "svc_document_publication", categoryCode: "document_publication", state: "live", version: 3 },
    { id: "svc_specialized_prototyping", categoryCode: "specialized_prototyping", state: "live", version: 1 },
    { id: "svc_marketing_collateral", categoryCode: "marketing_collateral", state: "live", version: 2 },
  ],
};

const PAIR = "ap_document_printing,ap_plans";
const navigation = { addListener: jest.fn(() => () => undefined), dispatch: jest.fn() };

function catalogueWith(change: (service: (typeof SAMPLE_ADD_PRODUCTS_PAYLOAD.services)[number]) => object) {
  return { ...SAMPLE_ADD_PRODUCTS_PAYLOAD, services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) => ({ ...s, ...change(s) })) };
}

/** Open a visit that ticked Document printing (with Plans) and typed a few prices. */
async function openPairVisit() {
  useAddProducts.getState().enterFlow();
  await useAddProducts.getState().loadForVisit(liveGeneration());
  await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
  const catalogue = useAddProducts.getState().catalogue!;
  const docs = catalogue.services.find((s) => s.id === "ap_document_printing")!;
  const plans = catalogue.services.find((s) => s.id === "ap_plans")!;
  useAddProducts.getState().toggle("document_publication", "ap_document_printing");
  useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
  useAddProducts.getState().setCellPrice(docs, "full.a4", "15");
  useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "20");
  return { docs, plans };
}

beforeEach(() => {
  jest.clearAllMocks();
  // A save left pending by one test must not answer the next.
  (api.saveAddProducts as jest.Mock).mockReset();
  (api.getTemplateProduct as jest.Mock).mockReset();
  mockPreventRemove.length = 0;
  (useNavigation as jest.Mock).mockReturnValue(navigation);
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  setLiveOwner("shop_1|open|||");
  useAddProducts.getState().reset();
  useAddProducts.setState({ activeScreens: 0 });
  useAddProductsResult.setState({ generation: null, items: [] });
  // Not a home printer, as GRIDGO answered.
  useHomePrinter.setState({ home: false });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: true } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
  (api.listMyCatalogServices as jest.Mock).mockResolvedValue(LINES);
});

afterEach(() => {
  while (useAddProducts.getState().activeScreens > 0) useAddProducts.getState().leaveFlow();
});


// The reconciliation (C1), stale (C2) and promise (B5/C4) tests read GRIDGO's own answers:
// app/__tests__/addProductsServer.test.tsx.

describe("review C3: refusals the shop can act on", () => {
  it("reads a changed table again, names the boxes that went, and keeps the rest", async () => {
    const { docs } = await openPairVisit();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, {
        error: "invalid_template_options",
        message: "Price each box of this table once.",
        field: "services[0].prices[1].optionKey",
        serviceIndex: 0,
        step: "prices",
      }),
    );
    // Operations took the colour row off Document printing.
    (api.getAddProducts as jest.Mock).mockResolvedValue({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) => {
        const table = (s as unknown as { table?: { rows: { key: string }[] } }).table;
        return s.id === "ap_document_printing" && table
          ? { ...s, table: { ...table, rows: table.rows.filter((row) => row.key !== "full") } }
          : s;
      }),
    });
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("refused");
    const refusal = useAddProducts.getState().refusal!;
    expect(refusal).toMatchObject({ serviceId: "ap_document_printing", step: "prices" });
    expect(refusal.details?.[0]).toMatch(/^No longer on the table: .*₱15/);
    expect(useAddProducts.getState().drafts.ap_document_printing.cellInputs).toEqual({ "bw.a4": "3" });
    expect(useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!.table!.rows.some((r) => r.key === "full")).toBe(false);
  });

  it("never saves without a line while not exactly one is live, and carries on once the lines are settled", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => (s.id === "ap_flyers" ? { serviceLine: { status: "choose", supplierServiceIds: ["svc_a", "svc_b"] } } : {})),
    );
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: [
        ...LINES.services,
        { id: "svc_a", categoryCode: "marketing_collateral", state: "live", version: 1 },
        { id: "svc_b", categoryCode: "marketing_collateral", state: "live", version: 1 },
      ],
    });
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
    const flyers = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_flyers")!;
    useAddProducts.getState().toggle("marketing_collateral", "ap_flyers");
    useAddProducts.getState().setCellPrice(flyers, "a5.one_side", "450");
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [flyers])).toBe("refused");
    expect(api.saveAddProducts).not.toHaveBeenCalled();
    expect(useAddProducts.getState().refusal).toMatchObject({
      step: "services",
      recheckLines: true,
      message: "You have more than one service line for this kind of work. Contact GRIDGO support to choose one.",
    });

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const view = await render(<AddProductsServicesScreen />);
    // Operations put one line back to draft.
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: [
        ...LINES.services,
        { id: "svc_a", categoryCode: "marketing_collateral", state: "draft", version: 2 },
        { id: "svc_b", categoryCode: "marketing_collateral", state: "live", version: 1 },
      ],
    });
    await fireEvent.press(screen.getByLabelText("Check again"));
    await waitFor(() => expect(useAddProducts.getState().refusal).toBeNull());
    expect(useAddProducts.getState().drafts.ap_flyers.cellInputs["a5.one_side"]).toBe("450");
    await view.unmount();

    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce({ items: [{ addProductsServiceId: "ap_flyers", status: "live", holds: [] }] });
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [flyers])).toBe("saved");
    expect((api.saveAddProducts as jest.Mock).mock.calls[0][0].services[0].supplierServiceId).toBe("svc_b");
  });
});

describe("review B6: only a whole, valid answer ends the visit", () => {
  it.each([
    ["no items", { items: [] }],
    ["an unknown status", { items: [{ addProductsServiceId: "ap_document_printing", status: "published", holds: [] }] }],
    ["another service", { items: [{ addProductsServiceId: "ap_flyers", status: "live", holds: [] }] }],
  ])("treats %s as an unknown outcome", async (_name, answer) => {
    await openPairVisit();
    const sequence = [useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!];
    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce(answer);
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), sequence)).not.toBe("saved");
    expect(useAddProducts.getState().completed).toBe(false);
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    expect(useAddProducts.getState().drafts.ap_document_printing.prices).toHaveLength(2);
  });

  it("treats a partial answer for two services as unknown", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const catalogue = useAddProducts.getState().catalogue!;
    const sequence = ["ap_document_printing", "ap_plans"].map((id) => catalogue.services.find((s) => s.id === id)!);
    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce({
      items: [{ addProductsServiceId: "ap_document_printing", status: "live", holds: [] }],
    });
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), sequence)).not.toBe("saved");
    expect(useAddProducts.getState().uncertain).not.toBeNull();
  });
});

describe("review B3: the save's answer routes without Review", () => {
  it("ends the flow from its first screen when the answer arrives after Review has gone", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    let answer: (value: unknown) => void = () => undefined;
    (api.saveAddProducts as jest.Mock).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const first = await render(<AddProductsCategoryScreen />);
    const review = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    // Review holds its place while the save is out.
    expect(mockPreventRemove.some((call) => call.prevent)).toBe(true);
    await review.unmount();
    await act(async () => {
      answer({ items: [{ addProductsServiceId: "ap_document_printing", status: "live", holds: [] }] });
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add-products/result"));
    expect(router.dismissTo).toHaveBeenCalledWith("/shop/add-products");
    await first.unmount();
  });

  // Production switch-on, 11 Dec 2026: Save and go live crashed Android. The confirmed save
  // stands down this screen's and Review's leave guards, React Navigation answers that by
  // changing both screens' headers, and leaving in that same turn put the header change after
  // their removal in one native batch (react-native-screens asserts on a header whose screen
  // has left the stack). Jest has no native stack; this pins the app's half: the leave waits
  // for a later turn than the one that releases the guards.
  it("leaves for the result only after the guards have stood down", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    let answer: (value: unknown) => void = () => undefined;
    (api.saveAddProducts as jest.Mock).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const first = await render(<AddProductsCategoryScreen />);
    const review = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(mockPreventRemove.some((call) => call.prevent)).toBe(true);

    jest.useFakeTimers();
    try {
      await act(async () => {
        answer({ items: [{ addProductsServiceId: "ap_document_printing", status: "live", holds: [] }] });
      });
      expect(useAddProducts.getState().completed).toBe(true);
      // Both guards have been drawn released, and nothing has left yet.
      expect(mockPreventRemove.slice(-2).map((call) => call.prevent)).toEqual([false, false]);
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();

      await act(async () => {
        jest.runOnlyPendingTimers();
      });
      expect(router.dismissTo).toHaveBeenCalledWith("/shop/add-products");
      expect(router.replace).toHaveBeenCalledWith("/shop/add-products/result");
    } finally {
      jest.useRealTimers();
    }
    await review.unmount();
    await first.unmount();
  });

  it("asks one question when a second removal arrives while the first is open", async () => {
    let decide: (value: boolean) => void = () => undefined;
    (askConfirm as jest.Mock).mockImplementation(() => new Promise((resolve) => (decide = resolve)));
    const view = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(useAddProducts.getState().catalogue).not.toBeNull());
    await act(async () => useAddProducts.getState().toggle("marketing_collateral", "ap_flyers"));
    const guard = mockPreventRemove.at(-1)!;
    await act(async () => guard.callback!({ data: { action: { type: "POP" } } }));
    await act(async () => guard.callback!({ data: { action: { type: "GO_BACK" } } }));
    expect(askConfirm).toHaveBeenCalledTimes(1);
    expect((askConfirm as jest.Mock).mock.calls[0][0]).toMatchObject({
      question: "Leave Add products?",
      consequence: "What you entered here is not saved yet.",
      confirmLabel: "Leave",
      cancelLabel: "Keep editing",
    });
    await act(async () => decide(false));
    expect(navigation.dispatch).not.toHaveBeenCalled();
    await view.unmount();
  });
});

describe("review B4: GRIDGO's own field and reason stay until the shop edits them", () => {
  it("keeps a refused box through Files and back, and only an edit of that box clears it", async () => {
    const { plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, {
        error: "template_price_required",
        message: "Enter a price greater than zero, or leave the box empty.",
        field: "services[1].prices[0].priceMinor",
        serviceIndex: 1,
        addProductsServiceId: "ap_plans",
        step: "prices",
      }),
    );
    const review = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    await waitFor(() => expect(useAddProducts.getState().refusal).not.toBeNull());
    await review.unmount();
    // Moving through the flow (a Files choice, another table's tab) keeps it.
    useAddProducts.getState().setActiveExtraKey(plans, "blue_paper");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.getState().setCellPrice(plans, "blue_paper.a1_24x36", "60");
    expect(useAddProducts.getState().refusal?.optionKey).toBe("whiteprint_bw.a0");

    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR, index: "1" });
    const prices = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Enter a price greater than zero, or leave the box empty.")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("price-box-whiteprint_bw.a0"), "30");
    expect(useAddProducts.getState().refusal).toBeNull();
    await prices.unmount();
  });

  it("marks the minimum-order control GRIDGO names", async () => {
    await openPairVisit();
    const flyers = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_flyers")!;
    useAddProducts.getState().toggle("marketing_collateral", "ap_flyers");
    useAddProducts.getState().setCellPrice(flyers, "a5.one_side", "450");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, {
        error: "template_minimum_invalid",
        message: "Choose a minimum order GRIDGO offers.",
        field: "services[0].minimumOrder.pieces",
        serviceIndex: 0,
        addProductsServiceId: "ap_flyers",
        step: "prices",
      }),
    );
    await useAddProducts.getState().saveVisit(liveGeneration(), [flyers]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral", index: "0" });
    const prices = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("price-minimum-mark").props.className).toMatch(/border-error/);
    expect(screen.queryByTestId("price-unit-mark")?.props.className ?? "").not.toMatch(/border-error/);
    await prices.unmount();
  });

  it("marks the refused file chip on Files", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const catalogue = useAddProducts.getState().catalogue!;
    const sequence = ["ap_document_printing", "ap_plans"].map((id) => catalogue.services.find((s) => s.id === id)!);
    // "Same for all my services" sends the shop's ticks in order: index 0 is the first.
    const code = (useAddProducts.getState().files ?? DEFAULT_FILES_CHOICE).formatCodes[0];
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, {
        error: "invalid_file_format",
        message: "Choose an active governed file format.",
        field: "acceptedFormats.formatCodes[0]",
        step: "files",
      }),
    );
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    expect(useAddProducts.getState().refusal?.formatCode).toBe(code);
    const files = await render(<AddProductsFilesScreen />);
    const chip = screen.getByTestId(`files-chip-${code}`);
    expect(chip.props.className ?? "").toMatch(/border-error/);
    await files.unmount();
  });

  it("re-reads the lines after a missing service line and shows GRIDGO's own reason", async () => {
    await openPairVisit();
    const sequence = [useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!];
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, {
        error: "template_service_required",
        message: "Your Document printing line is suspended. Contact Operations.",
        field: "services[0].supplierServiceId",
        serviceIndex: 0,
        addProductsServiceId: "ap_document_printing",
        step: "services",
      }),
    );
    const linesReads = (api.listMyCatalogServices as jest.Mock).mock.calls.length;
    const catalogueReads = (api.getAddProducts as jest.Mock).mock.calls.length;
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), sequence)).toBe("refused");
    expect(useAddProducts.getState().refusal).toMatchObject({
      serviceId: "ap_document_printing",
      step: "services",
      message: "Your Document printing line is suspended. Contact Operations.",
    });
    expect((api.listMyCatalogServices as jest.Mock).mock.calls.length).toBeGreaterThan(linesReads);
    expect((api.getAddProducts as jest.Mock).mock.calls.length).toBeGreaterThan(catalogueReads);
  });
});

describe("review B7: one Files choice names the services it covers", () => {
  it("lists the services under Just this service when the visit saves more than one", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.queryByTestId("files-scope-names")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Just this service"));
    expect(screen.getByTestId("files-scope-names").props.children).toBe("Documents, Plans");
    await view.unmount();
  });

  it("names nothing for a single service", async () => {
    await openPairVisit();
    useAddProducts.getState().togglePairWithPlans();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsFilesScreen />);
    await fireEvent.press(screen.getByLabelText("Just this service"));
    expect(screen.queryByTestId("files-scope-names")).toBeNull();
    await view.unmount();
  });
});
