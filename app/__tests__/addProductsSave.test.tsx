import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { DEFAULT_FILES_CHOICE } from "@/lib/addProductsSave";
import { router, useLocalSearchParams, useNavigation } from "expo-router";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsPricesScreen from "@/app/shop/add-products/prices";
import AddProductsFilesScreen from "@/app/shop/add-products/files";
import AddProductsReviewScreen from "@/app/shop/add-products/review";
import AddProductsResultScreen from "@/app/shop/add-products/result";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { SERVER, catalogueOf, clone } from "@/lib/__fixtures__/addProductsServerFixtures";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import { liveGeneration, setLiveOwner } from "@/lib/live";
import { useAddProducts, useAddProductsResult } from "@/store/addProducts";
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
  mockPreventRemove.length = 0;
  (useNavigation as jest.Mock).mockReturnValue(navigation);
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  setLiveOwner("shop_1|open|||");
  useAddProducts.getState().reset();
  useAddProducts.setState({ activeScreens: 0 });
  useAddProductsResult.setState({ generation: null, items: [] });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: true } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
  (api.listMyCatalogServices as jest.Mock).mockResolvedValue(LINES);
});

afterEach(() => {
  while (useAddProducts.getState().activeScreens > 0) useAddProducts.getState().leaveFlow();
});

describe("Files you accept", () => {
  it("draws the reference's ticks and Clients see, and each choice changes what is kept", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.getByText("Step 3 of 3 · Files")).toBeTruthy();
    expect(screen.getByText("Files you accept")).toBeTruthy();
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, Word, JPG, PNG · Canva, Drive");
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-webp").props.accessibilityState).toMatchObject({ checked: false });

    await fireEvent.press(screen.getByTestId("files-chip-we_transfer"));
    await fireEvent.press(screen.getByTestId("files-chip-docx"));
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, JPG, PNG · Canva, Drive, WeTransfer");
    await fireEvent.press(screen.getByText("Just this service"));
    expect(useAddProducts.getState().files).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "jpeg", "png", "canva_link", "google_drive", "we_transfer"],
      perService: {
        ap_document_printing: ["pdf", "jpeg", "png", "canva_link", "google_drive", "we_transfer"],
        ap_plans: ["pdf", "jpeg", "png", "canva_link", "google_drive", "we_transfer"],
      },
    });
    expect(api.saveAddProducts).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("files-save"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add-products/review", params: { services: PAIR } });
    await view.unmount();
  });

  it("draws no Save while nothing is ticked", async () => {
    await openPairVisit();
    const view = await render(<AddProductsFilesScreen />);
    for (const code of ["pdf", "docx", "jpeg", "png", "canva_link", "google_drive"]) {
      await fireEvent.press(screen.getByTestId(`files-chip-${code}`));
    }
    expect(screen.queryByTestId("files-save")).toBeNull();
    expect(screen.getByTestId("files-clients-see").props.children).toBe("None yet");
    await view.unmount();
  });
});

describe("Review and go live", () => {
  it("shows Express ready times, the summary from what will be sent, and the drawn Home line", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.getByText("Review")).toBeTruthy();
    expect(screen.getByText("How fast is it ready?")).toBeTruthy();
    expect(screen.getByTestId("review-ready-ap_document_printing-15").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("review-ready-ap_plans-60").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("review-ready-ap_plans-same_day")).toBeTruthy();
    expect(screen.queryByTestId("review-ready-ap_document_printing-same_day")).toBeNull();
    expect(screen.getByText("GOES LIVE ON THE EXPRESS MAP")).toBeTruthy();
    expect(screen.getByTestId("review-summary-ap_document_printing").props.children).toBe("2 prices · from ₱3 · 15 min");

    await fireEvent.press(screen.getByTestId("review-ready-ap_plans-same_day"));
    expect(screen.getByTestId("review-summary-ap_plans").props.children).toBe("1 price · from ₱20 · Same day");
    // No listing of this shop is live yet, so going live at save is not proved: GRIDGO checks it first (Q4, 7 Dec).
    expect(screen.getByTestId("review-express-check").props.children).toBe(
      "GRIDGO checks this before clients can order. Change prices or times anytime from Home.",
    );
    expect(api.saveAddProducts).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("does not promise going live at save while auto-approve is off, and lists regular services apart", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: false } });
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    const flyers = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_flyers")!;
    useAddProducts.getState().toggle("marketing_collateral", "ap_flyers");
    useAddProducts.getState().setCellPrice(flyers, "a5.one_side", "450");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.queryByText("How fast is it ready?")).toBeNull();
    expect(screen.queryByText("GOES LIVE ON GRIDGO")).toBeNull();
    expect(screen.getByText("MARKETING & PROMOTIONAL")).toBeTruthy();
    expect(screen.getByTestId("review-summary-ap_flyers").props.children).toBe("1 price · from ₱450 · 2–3 days");
    expect(screen.queryByTestId("review-express-check")).toBeNull();
    // A visit with no Express card says it under its first card (Q4, 7 Dec), with the Home line the CEO kept.
    expect(screen.getByTestId("review-regular-marketing_collateral-check").props.children).toBe(
      "GRIDGO checks this before clients can order. Change prices or times anytime from Home.",
    );
    await view.unmount();
  });

  it("saves once, from the route only, and records the finished flow for the result", async () => {
    const { plans } = await openPairVisit();
    // Untick the pair: the Plans draft stays in the store but must not be saved.
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "25");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    let answer: (value: unknown) => void = () => undefined;
    (api.saveAddProducts as jest.Mock).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const view = await render(<AddProductsReviewScreen />);

    await fireEvent.press(screen.getByTestId("review-save"));
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("review-save").props.accessibilityState).toMatchObject({ disabled: true });
    const body = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(body.services.map((s: { addProductsServiceId: string }) => s.addProductsServiceId)).toEqual(["ap_document_printing"]);
    expect(body.acceptedFormats.expectedVersions).toEqual({
      svc_document_publication: 3,
      svc_specialized_prototyping: 1,
      svc_marketing_collateral: 2,
    });

    await act(async () => {
      answer({ items: [{ addProductsServiceId: "ap_document_printing", status: "live", holds: [] }], acceptedFormats: null });
    });
    // The flow's first screen routes to the result (review B3), not Review.
    expect(router.dismissTo).not.toHaveBeenCalled();
    expect(useAddProducts.getState().completed).toBe(true);
    expect(useAddProductsResult.getState().items).toEqual([
      { serviceId: "ap_document_printing", name: "Documents", status: "live", reasons: [] },
    ]);
    await view.unmount();
  });

  it("keeps every entry when the connection drops, checks GRIDGO before anything else, then sends the same attempt again", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    const view = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(await screen.findByText(/save your products/)).toBeTruthy();
    expect(useAddProducts.getState().drafts.ap_document_printing.prices).toHaveLength(2);
    expect(useAddProducts.getState().completed).toBe(false);
    expect(router.dismissTo).not.toHaveBeenCalled();
    // The outcome is unknown: no Save, only a read of GRIDGO.
    expect(screen.queryByTestId("review-save")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Check again"));
    // Nothing moved on GRIDGO: the attempt did not land, and Save comes back.
    await waitFor(() => expect(screen.getByTestId("review-save")).toBeTruthy());
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);

    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce({
      items: [
        { addProductsServiceId: "ap_document_printing", status: "live", holds: [] },
        { addProductsServiceId: "ap_plans", status: "live", holds: [] },
      ],
    });
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(api.saveAddProducts).toHaveBeenCalledTimes(2);
    // A retry of the same attempt carries the same Idempotency-Key.
    const [first, second] = (api.saveAddProducts as jest.Mock).mock.calls;
    expect(second[1]).toBe(first[1]);
    expect(useAddProducts.getState().completed).toBe(true);
    await view.unmount();
  });

  it("takes a refused box back to its own Prices page with GRIDGO's reason", async () => {
    await openPairVisit();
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
    // Review, Files and nothing else: Plans is the last Prices page.
    await waitFor(() => expect(router.dismiss).toHaveBeenCalledWith(2));
    expect(useAddProducts.getState().refusal).toEqual({
      serviceId: "ap_plans",
      step: "prices",
      field: "prices[0].priceMinor",
      optionKey: "whiteprint_bw.a0",
      formatCode: null,
      message: "Enter a price greater than zero, or leave the box empty.",
    });
    await review.unmount();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR, index: "1" });
    const prices = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Enter a price greater than zero, or leave the box empty.")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("price-box-whiteprint_bw.a0"), "30");
    expect(useAddProducts.getState().refusal).toBeNull();
    await prices.unmount();
  });

  it("takes a files refusal back to Files", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, {
        error: "invalid_file_format",
        message: "Choose an active governed file format.",
        field: "acceptedFormats.formatCodes[0]",
        step: "files",
      }),
    );
    const review = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    await waitFor(() => expect(router.dismiss).toHaveBeenCalledWith(1));
    await review.unmount();
    const files = await render(<AddProductsFilesScreen />);
    expect(screen.getByText("Choose an active governed file format.")).toBeTruthy();
    await files.unmount();
  });

  it("re-reads a real listing that moved on: takes GRIDGO's untouched ready time, keeps the shop's price, saves with the new version", async () => {
    // GRIDGO's own answers (scripts/add-products-server-fixtures.mjs): Same day, then the bulk route's two hours.
    (api.getAddProducts as jest.Mock).mockResolvedValue(catalogueOf(SERVER.sameDay.addProducts));
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(clone(SERVER.sameDay.lines));
    (api.getTemplateProduct as jest.Mock).mockResolvedValueOnce(clone(SERVER.sameDay.table));
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
    const plans = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_plans")!;
    await useAddProducts.getState().prefillExistingService(liveGeneration(), plans);
    expect(useAddProducts.getState().drafts.ap_plans.expressReadyTime).toBe("same_day");
    useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");

    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_plans" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "catalog_item_stale", message: "This record changed.", serviceIndex: 0, step: "prices" }),
    );
    (api.getAddProducts as jest.Mock).mockResolvedValue(catalogueOf(SERVER.bulkTwoHours.addProducts));
    (api.getTemplateProduct as jest.Mock).mockResolvedValueOnce(clone(SERVER.bulkTwoHours.table));
    const view = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(await screen.findByText("Plans changed since you opened it. Check what changed, then save again.")).toBeTruthy();
    // The ready time was GRIDGO's change alone: taken, and said; Same day is not sent again unpicked.
    expect(screen.getByText("Ready in: Same day → 2 hours")).toBeTruthy();
    expect(screen.getByTestId("review-ready-ap_plans-120").props.accessibilityState).toMatchObject({ selected: true });
    expect(router.dismiss).not.toHaveBeenCalled();

    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce({
      items: [{ addProductsServiceId: "ap_plans", status: "live", holds: [] }],
    });
    await fireEvent.press(screen.getByTestId("review-save"));
    const second = (api.saveAddProducts as jest.Mock).mock.calls[1][0];
    expect(second.services[0]).toMatchObject({ expectedVersion: 2, readyTime: 120, prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2200 }] });
    await view.unmount();
  });
});

describe("the result", () => {
  it("shows live, in review and on hold with GRIDGO's reasons, and goes Home", async () => {
    useAddProductsResult.setState({
      generation: liveGeneration(),
      items: [
        { serviceId: "ap_document_printing", name: "Documents", status: "live", reasons: [] },
        { serviceId: "ap_plans", name: "Plans", status: "in_review", reasons: ["Your prices go live after GRIDGO's price check."] },
        { serviceId: "ap_flyers", name: "Flyers", status: "held", reasons: ["Add your payout QR. It goes on sale then."] },
      ],
    });
    const view = await render(<AddProductsResultScreen />);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Pending review")).toBeTruthy();
    // Light warning ink is 2.65:1 on white: "On hold" reads in primary ink, the tone stays on border and icon (review B8).
    expect(screen.getByText("On hold").props.className).toMatch(/text-text-primary/);
    expect(screen.getByText("Live").props.className).toMatch(/text-success/);
    expect(screen.getByText("Add your payout QR. It goes on sale then.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("result-home"));
    expect(router.dismissTo).toHaveBeenCalledWith("/(tabs)/home");
    await view.unmount();
  });

  it("goes Home when opened with nothing saved behind it", async () => {
    const view = await render(<AddProductsResultScreen />);
    expect(router.replace).toHaveBeenCalledWith("/(tabs)/home");
    await view.unmount();
  });
});

describe("pair and Plans from Specialized", () => {
  it("offers Plans with Document printing only where GRIDGO says the shop can save it", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => (s.id === "ap_plans" ? { serviceLine: { status: "missing", supplierServiceIds: [] } } : {})),
    );
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);
    await fireEvent.press(await screen.findByTestId("add-products-service-ap_document_printing"));
    const pair = screen.getByTestId("add-products-pair-ap_plans");
    expect(pair.props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(screen.getByText(/Add this kind of work to Services you offer first/)).toBeTruthy();
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Document printing");
    await view.unmount();
  });

  it("keeps an added Plans table editable from Specialized", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => (s.id === "ap_plans" ? { addedItemIds: ["sci_plans_1"] } : {})),
    );
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });
    const view = await render(<AddProductsServicesScreen />);
    const row = await screen.findByTestId("add-products-service-ap_plans");
    expect(screen.queryByTestId("add-products-service-ap_plans-added")).toBeNull();
    expect(screen.getByText("Already added — loads your current prices")).toBeTruthy();
    await fireEvent.press(row);
    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/prices",
      params: { category: "specialized_prototyping" },
    });
    await view.unmount();
  });
});

describe("an existing Plans table that cannot load", () => {
  it.each([
    ["is gone", () => Promise.reject(new ApiError(404, { error: "not_found", message: "Not found." }))],
    [
      "belongs to another service",
      () => Promise.resolve({ item: { id: "sci_plans_1", version: 2, template: { addProductsServiceId: "ap_flyers" } }, prices: [] }),
    ],
  ])("stops offering Try again when the table %s", async (_label, answer) => {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => (s.id === "ap_plans" ? { addedItemIds: ["sci_plans_1"] } : {})),
    );
    (api.getTemplateProduct as jest.Mock).mockImplementation(answer);
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });
    const view = await render(<AddProductsPricesScreen />);
    expect(await screen.findByText("Could not load your current prices.")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    await view.unmount();
  });

  it("keeps Try again when the connection failed", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => (s.id === "ap_plans" ? { addedItemIds: ["sci_plans_1"] } : {})),
    );
    (api.getTemplateProduct as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });
    const view = await render(<AddProductsPricesScreen />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    await view.unmount();
  });
});

describe("navigation", () => {
  it("keeps the files choice and ready time going back from Review to Files to Prices", async () => {
    const { plans } = await openPairVisit();
    useAddProducts.getState().toggleFileFormat("webp");
    useAddProducts.getState().setExpressReadyTime(plans, 120);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR, index: "0" });
    const prices = await render(<AddProductsPricesScreen />);
    const files = await render(<AddProductsFilesScreen />);
    const review = await render(<AddProductsReviewScreen />);
    await review.unmount();
    await files.unmount();
    expect(prices.getByTestId("price-box-bw.a4").props.value).toBe("3");
    expect((useAddProducts.getState().files ?? DEFAULT_FILES_CHOICE).formatCodes).toContain("webp");
    expect(useAddProducts.getState().drafts.ap_plans.expressReadyTime).toBe(120);
    await prices.unmount();
  });

  it("asks once before leaving the flow with entries, and not at all without", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(true);
    const view = await render(<AddProductsCategoryScreen />);
    expect(mockPreventRemove.at(-1)?.prevent).toBe(false);

    await waitFor(() => expect(useAddProducts.getState().catalogue).not.toBeNull());
    await act(async () => useAddProducts.getState().toggle("marketing_collateral", "ap_flyers"));
    const guard = mockPreventRemove.at(-1)!;
    expect(guard.prevent).toBe(true);
    await act(async () => guard.callback!({ data: { action: { type: "POP" } } }));
    expect(askConfirm).toHaveBeenCalledTimes(1);
    // The guard stands down before the same removal goes through.
    await waitFor(() => expect(navigation.dispatch).toHaveBeenCalledWith({ type: "POP" }));
    expect(mockPreventRemove.at(-1)?.prevent).toBe(false);
    await view.unmount();
  });
});

describe("Leave waits a turn after the guard stands down (production switch-on, 11 Dec 2026)", () => {
  // Standing the guard down changes the screen's header; removing the screen in that same turn
  // crashed Android (react-native-screens). Jest has no native stack: this pins the app's half.
  it("removes the first screen only on a later turn than the one that releases its guard", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(true);
    const view = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(useAddProducts.getState().catalogue).not.toBeNull());
    await act(async () => useAddProducts.getState().toggle("marketing_collateral", "ap_flyers"));
    const guard = mockPreventRemove.at(-1)!;
    expect(guard.prevent).toBe(true);

    jest.useFakeTimers();
    try {
      await act(async () => guard.callback!({ data: { action: { type: "POP" } } }));
      expect(mockPreventRemove.at(-1)?.prevent).toBe(false);
      expect(navigation.dispatch).not.toHaveBeenCalled();
      await act(async () => {
        jest.runOnlyPendingTimers();
      });
      expect(navigation.dispatch).toHaveBeenCalledWith({ type: "POP" });
    } finally {
      jest.useRealTimers();
    }
    await view.unmount();
  });
});

describe("the switch", () => {
  it("hands Files and Review to today's flow when the switch is off, saving nothing", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    const files = await render(<AddProductsFilesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    await files.unmount();
    (router.replace as jest.Mock).mockClear();
    const review = await render(<AddProductsReviewScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    await review.unmount();
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(api.listMyCatalogServices).not.toHaveBeenCalled();
    expect(api.saveAddProducts).not.toHaveBeenCalled();
  });
});

describe("Files you accept, CEO answer of 7 December 2026 (Q1)", () => {
  const FILED = {
    services: [
      { ...LINES.services[0], acceptedFormats: ["pdf", "png"] },
      { ...LINES.services[1], acceptedFormats: ["psd", "google_drive"] },
      { ...LINES.services[2], acceptedFormats: ["pdf"] },
    ],
  };

  it("opens on the files the shop already takes, not the drawn ticks", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, PNG");
    expect(screen.getByTestId("files-chip-png").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-docx").props.accessibilityState).toMatchObject({ checked: false });
    // Documents and Plans accept different files in FILED, so 3A starts on Just this service.
    expect(screen.getByLabelText("Just this service").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText("Same for all my services").props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId("files-scope-names").props.children).toBe("Documents, Plans");
    // A first change on Documents starts from what Documents saw and leaves Plans' ticks intact.
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    expect(useAddProducts.getState().files).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png", "webp"],
      perService: {
        ap_document_printing: ["pdf", "png", "webp"],
        ap_plans: ["psd", "google_drive"],
      },
    });
    await view.unmount();
  });

  it("changes no file a shop already takes when it saves without touching the screen", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    const { docs, plans } = await openPairVisit();
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    // No shop-wide set (the Marketing line outside this visit keeps PDF only), and no listing's own.
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services.map((s: { files?: unknown }) => s.files)).toEqual([undefined, undefined]);
  });

  it("starts a shop with no files from the drawn ticks and saves them as before", async () => {
    const { docs, plans } = await openPairVisit();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats.formatCodes).toEqual(DEFAULT_FILES_CHOICE.formatCodes);
  });

  it("saves a choice put back where it started exactly like an untouched one (review of #364, 2)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    const { docs, plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    // Tick and untick one chip, then switch scope away (Same for all) and back (Just this): back where it started.
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    await fireEvent.press(screen.getByText("Same for all my services"));
    await fireEvent.press(screen.getByText("Just this service"));
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, PNG");
    await view.unmount();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    // Nothing about files: the Plans and Marketing lines keep theirs.
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services.map((s: { files?: unknown }) => s.files)).toEqual([undefined, undefined]);
  });

  it("keeps a saved file type no chip draws through a chip edit (review of #364, 2)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: [{ ...LINES.services[0], acceptedFormats: ["pdf", "tiff"] }, LINES.services[1], LINES.services[2]],
    });
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    await fireEvent.press(screen.getByTestId("files-chip-png"));
    expect(useAddProducts.getState().files).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png", "tiff"],
      perService: {
        ap_document_printing: ["pdf", "png", "tiff"],
        ap_plans: ["pdf", "tiff"],
      },
    });
    await view.unmount();
  });

  it("keeps Files still until the lines that set its baseline are read (review of #364, 2)", async () => {
    let answer: (value: unknown) => void = () => undefined;
    (api.listMyCatalogServices as jest.Mock).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    // The drawn ticks show, but nothing can change them yet: no full-screen spinner, just still controls.
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(screen.getByLabelText("Just this service").props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    await fireEvent.press(screen.getByText("Just this service"));
    expect(useAddProducts.getState().files).toBeNull();
    // The lines answer: the shop's own files show and can be changed.
    await act(async () => answer({ services: [{ ...LINES.services[0], acceptedFormats: ["pdf"] }, LINES.services[1], LINES.services[2]] }));
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF");
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ disabled: false });
    await view.unmount();
  });

  it("keeps Files still after a failed lines read, with Check again (review of #364, 2)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockRejectedValue(new ApiError(503, { error: "unavailable" }));
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    await waitFor(() => expect(useAddProducts.getState().linesFailed).toBe(true));
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ disabled: true });
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(LINES);
    await fireEvent.press(screen.getByLabelText("Check again"));
    await waitFor(() => expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ disabled: false }));
    expect(screen.queryByLabelText("Check again")).toBeNull();
    await view.unmount();
  });

  it("measures the save against the files the shop first changed, not a later read (review of #364, 2)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    const { docs, plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    await fireEvent.press(screen.getByTestId("files-chip-webp"));
    await view.unmount();
    // The lines are read again meanwhile (another screen's Check again): Documents now takes PDF only.
    useAddProducts.setState({ lines: [{ ...useAddProducts.getState().lines![0], acceptedFormats: ["pdf"] }, ...useAddProducts.getState().lines!.slice(1)] });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    // Put back where it started: nothing about files is sent, so PDF and PNG are not pushed shop-wide.
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services.map((x: { files?: unknown }) => x.files)).toEqual([undefined, undefined]);
  });

  it("names every service of the visit under Just this service (Q2)", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    await fireEvent.press(screen.getByText("Just this service"));
    expect(screen.getByTestId("files-scope-names").props.children).toBe("Documents, Plans");
    await view.unmount();
  });

  it("opens on Same for all when every selected service accepts identical file types, and manual switching still works (3A)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: [
        { ...LINES.services[0], acceptedFormats: ["png", "pdf"] },
        { ...LINES.services[1], acceptedFormats: ["pdf", "png"] },
        { ...LINES.services[2], acceptedFormats: ["psd"] },
      ],
    });
    const { docs, plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.getByLabelText("Same for all my services").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText("Just this service").props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByTestId("files-scope-names")).toBeNull();
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, PNG");

    // Switching manually to Just this service works and names the visit's services.
    await fireEvent.press(screen.getByText("Just this service"));
    expect(screen.getByLabelText("Just this service").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("files-scope-names").props.children).toBe("Documents, Plans");
    expect(useAddProducts.getState().files).toEqual({
      mode: "just_this",
      formatCodes: ["pdf", "png"],
      perService: {
        ap_document_printing: ["pdf", "png"],
        ap_plans: ["pdf", "png"],
      },
    });

    // Switching back to Same for all returns to the untouched baseline (sends nothing about files).
    await fireEvent.press(screen.getByText("Same for all my services"));
    expect(screen.getByLabelText("Same for all my services").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId("files-scope-names")).toBeNull();
    await view.unmount();

    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services.map((s: { files?: unknown }) => s.files)).toEqual([undefined, undefined]);
  });

  it("opens on Just this service when selected services differ, and switching manually to Same for all saves shop-wide (3A)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    const { docs, plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    expect(screen.getByLabelText("Just this service").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText("Same for all my services").props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId("files-scope-names").props.children).toBe("Documents, Plans");

    // Switching manually to Same for all works and writes shop-wide acceptedFormats on save.
    await fireEvent.press(screen.getByText("Same for all my services"));
    expect(screen.getByLabelText("Same for all my services").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId("files-scope-names")).toBeNull();
    await view.unmount();

    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats).toEqual({
      formatCodes: ["pdf", "png"],
      expectedVersions: { svc_document_publication: 3, svc_specialized_prototyping: 1, svc_marketing_collateral: 2 },
    });
    expect(sent.services.map((s: { files?: unknown }) => s.files)).toEqual([
      { mode: "same_for_all" },
      { mode: "same_for_all" },
    ]);
  });

  it("shows each service's own ticks in a mixed visit, and toggling one chip keeps the other service's set on save (F1)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    const { docs, plans } = await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);

    // Starts on Just this service with Documents active (PDF, PNG).
    expect(screen.getByTestId("files-service-ap_document_printing").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("files-service-ap_plans").props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-png").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-psd").props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, PNG");

    // Switching to Plans shows Plans' own ticks (PSD + Google Drive), not Documents'.
    await fireEvent.press(screen.getByTestId("files-service-ap_plans"));
    expect(screen.getByTestId("files-service-ap_plans").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("files-chip-psd").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-google_drive").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId("files-chip-pdf").props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PSD · Drive");

    // Switch back to Documents and toggle JPG: only Documents changes, Plans keeps PSD + Google Drive.
    await fireEvent.press(screen.getByTestId("files-service-ap_document_printing"));
    await fireEvent.press(screen.getByTestId("files-chip-jpeg"));
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, JPG, PNG");

    await fireEvent.press(screen.getByTestId("files-service-ap_plans"));
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PSD · Drive");
    await view.unmount();

    // Save body updates Documents only; Plans stays untouched (keeping its line's PSD + Drive).
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services[0].files).toEqual({ mode: "just_this", formatCodes: ["pdf", "jpeg", "png"] });
    expect(sent.services[1].files).toBeUndefined();
  });

  it("hides Save in multi-service Just this mode if any service has no ticks left (F1)", async () => {
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(FILED);
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsFilesScreen />);
    // Untick all of Documents' chips (PDF and PNG).
    await fireEvent.press(screen.getByTestId("files-chip-pdf"));
    await fireEvent.press(screen.getByTestId("files-chip-png"));
    expect(screen.queryByTestId("files-save")).toBeNull();
    // Switching to Plans (which still has PSD + Drive) keeps Save hidden while Documents has none.
    await fireEvent.press(screen.getByTestId("files-service-ap_plans"));
    expect(screen.queryByTestId("files-save")).toBeNull();
    // Re-ticking one chip on Documents restores Save.
    await fireEvent.press(screen.getByTestId("files-service-ap_document_printing"));
    await fireEvent.press(screen.getByTestId("files-chip-pdf"));
    expect(screen.getByTestId("files-save")).toBeTruthy();
    await view.unmount();
  });
});

describe("Opened from Home to change prices or times (CEO answer of 7 December 2026, Q5)", () => {
  const AFTER = SERVER.newListing.after;

  type Reads = {
    addProducts: { services: Record<string, unknown>[] } & Record<string, unknown>;
    lines: { services: Record<string, unknown>[] };
    table: Record<string, unknown>;
  };

  async function openFromHome(change: (reads: Reads) => void = () => undefined) {
    const reads = {
      addProducts: catalogueOf(AFTER.addProducts),
      lines: clone(AFTER.lines),
      table: clone(AFTER.table),
    } as unknown as Reads;
    change(reads);
    (api.getAddProducts as jest.Mock).mockResolvedValue(reads.addProducts);
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(reads.lines);
    (api.getTemplateProduct as jest.Mock).mockResolvedValue(reads.table);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ from: "home" });
    const category = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
    return category;
  }

  it("ticks a saved service again, where a visit from My shop shows it as Added", async () => {
    const category = await openFromHome();
    expect(useAddProducts.getState().editSaved).toBe(true);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const services = await render(<AddProductsServicesScreen />);
    expect(screen.queryByTestId("add-products-service-ap_document_printing-added")).toBeNull();
    expect(screen.getByText("Already added — loads your current prices")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    expect(useAddProducts.getState().picked.document_publication).toEqual(["ap_document_printing"]);
    await services.unmount();
    await category.unmount();

    // Entered any other way, the same saved service is Added and does not tick.
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const plain = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(useAddProducts.getState().catalogue).not.toBeNull());
    expect(useAddProducts.getState().editSaved).toBe(false);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const again = await render(<AddProductsServicesScreen />);
    expect(screen.getByTestId("add-products-service-ap_document_printing-added")).toBeTruthy();
    await again.unmount();
    await plain.unmount();
  });

  it("loads the saved table and saves it back to the same listing at its version, files untouched", async () => {
    const category = await openFromHome();
    const docs = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      expect(await useAddProducts.getState().prefillExistingService(liveGeneration(), docs)).toBe("ready");
    });
    const draft = useAddProducts.getState().drafts[docs.id];
    expect(draft.cellInputs).toEqual({ "bw.a4": "3", "full.a4": "15" });
    expect(draft.expressReadyTime).toBe(15);
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "4");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services).toEqual([
      {
        addProductsServiceId: "ap_document_printing",
        expectedVersion: 1,
        prices: [
          { optionKey: "bw.a4", priceMinor: 400 },
          { optionKey: "full.a4", priceMinor: 1500 },
        ],
        unit: { code: "page" },
        readyTime: 15,
      },
    ]);
    await category.unmount();
  });

  it("keeps a saved listing on its own line: an untouched save names no other line (review of #364, 1)", async () => {
    // Its line is suspended now, and the kind of work has one other live line taking Canva only.
    const category = await openFromHome((reads) => {
      for (const line of reads.lines.services) if (line.id === "service_docs") line.state = "suspended";
      reads.lines.services.push({ ...reads.lines.services.find((l) => l.id === "service_docs")!, id: "service_docs_2", state: "live", acceptedFormats: ["canva_link"] });
      const docs = reads.addProducts.services.find((s) => s.id === "ap_document_printing")!;
      docs.serviceLine = { status: "choose", supplierServiceIds: ["service_docs", "service_docs_2"] };
    });
    const docs = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      await useAddProducts.getState().prefillExistingService(liveGeneration(), docs);
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: docs.id });
    const files = await render(<AddProductsFilesScreen />);
    expect(screen.getByTestId("files-clients-see").props.children).toBe("PDF, Word · Canva");
    await files.unmount();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats).toBeUndefined();
    expect(sent.services[0]).toMatchObject({ addProductsServiceId: "ap_document_printing", expectedVersion: 1 });
    expect(sent.services[0]).not.toHaveProperty("supplierServiceId");
    expect(sent.services[0]).not.toHaveProperty("files");
    await category.unmount();
  });

  it("never drops a saved price the changed table cannot show: that service waits, the rest save (review of #364, 3)", async () => {
    // GRIDGO took the Full colour row off Document printing; the listing still holds ₱15 for it.
    const category = await openFromHome((reads) => {
      const docs = reads.addProducts.services.find((s) => s.id === "ap_document_printing")! as { table: { rows: { key: string }[] } };
      docs.table = { ...docs.table, rows: docs.table.rows.filter((row) => row.key !== "full") };
    });
    const services = useAddProducts.getState().catalogue!.services;
    const docs = services.find((s) => s.id === "ap_document_printing")!;
    const flyers = services.find((s) => s.id === "ap_flyers")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      await useAddProducts.getState().prefillExistingService(liveGeneration(), docs);
    });
    const LINE = "No longer on the table: Documents / Full colour / A4 (₱15). Contact GRIDGO support to change these prices.";
    expect(useAddProducts.getState().drafts[docs.id].cellInputs).toEqual({ "bw.a4": "3" });

    // On the price editor: the exact 2A line appears above the grid while keeping the valid price.
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: docs.id, index: "0" });
    const editor = await render(<AddProductsPricesScreen />);
    const editorNotice = screen.getByTestId("price-unshown");
    expect(editorNotice).toBeTruthy();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByTestId("price-box-bw.a4").props.value).toBe("3");
    await editor.unmount();

    // Alone on Review, it cannot be saved from this visit: the exact 2A line, and no Save.
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: docs.id });
    const alone = await render(<AddProductsReviewScreen />);
    expect(screen.getByTestId("review-unshown-ap_document_printing")).toBeTruthy();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.queryByTestId("review-save")).toBeNull();
    await alone.unmount();
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("blocked");
    expect(api.saveAddProducts).not.toHaveBeenCalled();

    // With another service, that one saves and Document printing is not sent.
    await act(async () => {
      useAddProducts.getState().toggle("marketing_collateral", flyers.id);
      useAddProducts.getState().setCellPrice(flyers, `${flyers.table!.rows[0].key}.${flyers.table!.columns[0].key}`, "450");
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: `${docs.id},${flyers.id}` });
    const both = await render(<AddProductsReviewScreen />);
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(screen.getByTestId("review-save")).toBeTruthy();
    await both.unmount();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs, flyers]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.services.map((s: { addProductsServiceId: string }) => s.addProductsServiceId)).toEqual(["ap_flyers"]);
    await category.unmount();
  });

  it("holds a service out after GRIDGO refuses a box its table no longer has, never re-saving it without that box (review of #364, 3)", async () => {
    const category = await openFromHome();
    const services = useAddProducts.getState().catalogue!.services;
    const docs = services.find((s) => s.id === "ap_document_printing")!;
    const flyers = services.find((s) => s.id === "ap_flyers")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      await useAddProducts.getState().prefillExistingService(liveGeneration(), docs);
    });
    // GRIDGO took the Full colour row off after the visit opened: the save is refused and the table read again.
    const changed = catalogueOf(AFTER.addProducts) as unknown as { services: { id: string; table: { rows: { key: string }[] } }[] };
    const row = changed.services.find((x) => x.id === "ap_document_printing")!;
    row.table = { ...row.table, rows: row.table.rows.filter((r) => r.key !== "full") };
    (api.getAddProducts as jest.Mock).mockResolvedValue(changed);
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, { error: "invalid_template_options", message: "Choose options from the table.", serviceIndex: 0, field: "prices[1]" }),
    );
    // The refusal re-reads the table, which the open screens draw: inside act.
    let outcome: unknown;
    await act(async () => {
      outcome = await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    });
    expect(outcome).toBe("refused");
    expect(useAddProducts.getState().drafts[docs.id].unshownPrices).toEqual(["Full colour / A4 (₱15)"]);
    // Returning to the editor shows the exact 2A wording once (never duplicated in refusal details without the service/support text).
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: docs.id, index: "0" });
    const editor = await render(<AddProductsPricesScreen />);
    expect(screen.getByTestId("price-unshown")).toBeTruthy();
    expect(
      screen.getAllByText(
        "No longer on the table: Documents / Full colour / A4 (₱15). Contact GRIDGO support to change these prices.",
      ),
    ).toHaveLength(1);
    expect(screen.queryByTestId("price-refusal-detail")).toBeNull();
    await editor.unmount();
    // Alone it is not sent again.
    await act(async () => {
      outcome = await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    });
    expect(outcome).toBe("blocked");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    // Beside another service, only that one goes.
    const fresh = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!;
    await act(async () => {
      useAddProducts.getState().toggle("marketing_collateral", flyers.id);
      useAddProducts.getState().setCellPrice(flyers, `${flyers.table!.rows[0].key}.${flyers.table!.columns[0].key}`, "450");
    });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new ApiError(503, { error: "unavailable" }));
    await act(async () => {
      await useAddProducts.getState().saveVisit(liveGeneration(), [fresh, flyers]);
    });
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[1][0];
    expect(sent.services.map((x: { addProductsServiceId: string }) => x.addProductsServiceId)).toEqual(["ap_flyers"]);
    await category.unmount();
  });

  it("still names a newly typed value in refusal details when GRIDGO removes a saved box (F2)", async () => {
    const category = await openFromHome();
    const docs = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      await useAddProducts.getState().prefillExistingService(liveGeneration(), docs);
      // Shop edits the saved ₱15 Full colour / A4 box to ₱18 before GRIDGO removes the row.
      useAddProducts.getState().setCellPrice(docs, "full.a4", "18");
    });
    const changed = catalogueOf(AFTER.addProducts) as unknown as { services: { id: string; table: { rows: { key: string }[] } }[] };
    const row = changed.services.find((x) => x.id === "ap_document_printing")!;
    row.table = { ...row.table, rows: row.table.rows.filter((r) => r.key !== "full") };
    (api.getAddProducts as jest.Mock).mockResolvedValue(changed);
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, { error: "invalid_template_options", message: "Choose options from the table.", serviceIndex: 0, field: "prices[1]" }),
    );
    await act(async () => {
      expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("refused");
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: docs.id, index: "0" });
    const editor = await render(<AddProductsPricesScreen />);
    // The saved price stays in price-unshown with exact 2A wording, while the dropped typed edit (₱18) is still named.
    expect(
      screen.getByText(
        "No longer on the table: Documents / Full colour / A4 (₱15). Contact GRIDGO support to change these prices.",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId("price-refusal-detail").props.children).toBe("No longer on the table: Full colour / A4 (₱18)");
    await editor.unmount();
    await category.unmount();
  });

  it("offers Save for the other services when every saved box of one is gone from its table (review of #364, 3)", async () => {
    const category = await openFromHome((reads) => {
      const docs = reads.addProducts.services.find((s) => s.id === "ap_document_printing")! as { table: { rows: { key: string }[] } };
      docs.table = { ...docs.table, rows: docs.table.rows.filter((row) => row.key !== "full" && row.key !== "bw") };
    });
    const services = useAddProducts.getState().catalogue!.services;
    const docs = services.find((s) => s.id === "ap_document_printing")!;
    const flyers = services.find((s) => s.id === "ap_flyers")!;
    await act(async () => {
      useAddProducts.getState().toggle("document_publication", docs.id);
      await useAddProducts.getState().prefillExistingService(liveGeneration(), docs);
      useAddProducts.getState().toggle("marketing_collateral", flyers.id);
      useAddProducts.getState().setCellPrice(flyers, `${flyers.table!.rows[0].key}.${flyers.table!.columns[0].key}`, "450");
    });
    expect(useAddProducts.getState().drafts[docs.id].prices).toEqual([]);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: `${docs.id},${flyers.id}` });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.queryByText("Documents: Fill at least one price box.")).toBeNull();
    expect(screen.getByTestId("review-unshown-ap_document_printing")).toBeTruthy();
    expect(screen.getByTestId("review-save")).toBeTruthy();
    await view.unmount();
    await category.unmount();
  });

  it("hands the shop to today's add flow when the switch is off, as from anywhere else", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ from: "home" });
    const category = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();
    await category.unmount();
  });
});
