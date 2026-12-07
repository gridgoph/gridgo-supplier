import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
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
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { enabled: true, autoApprove: true } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
  (api.listMyCatalogServices as jest.Mock).mockResolvedValue(LINES);
});

afterEach(() => {
  while (useAddProducts.getState().activeScreens > 0) useAddProducts.getState().leaveFlow();
});


type Sent = {
  services: {
    addProductsServiceId: string;
    expectedVersion?: number;
    supplierServiceId?: string;
    prices: { optionKey: string; priceMinor: number }[];
    readyTime?: unknown;
    files?: { mode: string; formatCodes?: string[] };
  }[];
  acceptedFormats?: { formatCodes: string[]; expectedVersions: Record<string, number> };
};

const CATEGORY: Record<string, string> = { ap_document_printing: "document_publication", ap_plans: "specialized_prototyping" };

/** An Express ready time as GRIDGO projects it (`productionTime`). */
const projected = (ready: unknown) => ({ mode: "same_day", hours: ready === "same_day" ? 2 : Number(ready) / 60 });

/**
 * GRIDGO's state after `sent` landed, or with `change` applied to each listing
 * (a version that did not move, files that differ…), read through the routes
 * the visit uses: the catalogue, each table, and the shop's lines.
 */
function gridgoHolds(sent: Sent, change: (item: Record<string, unknown>, entry: Sent["services"][number]) => object = () => ({}), linesMoved = true) {
  const ids = Object.fromEntries(sent.services.map((s) => [s.addProductsServiceId, `sci_${s.addProductsServiceId}`]));
  (api.getAddProducts as jest.Mock).mockResolvedValue(
    catalogueWith((s) =>
      ids[s.id] ? { addedItemIds: [ids[s.id]], added: [{ id: ids[s.id], version: 2, status: "live", holds: [] }] } : {},
    ),
  );
  (api.getTemplateProduct as jest.Mock).mockImplementation(async (itemId: string) => {
    const entry = sent.services.find((s) => ids[s.addProductsServiceId] === itemId)!;
    const formats = entry.files?.mode === "just_this" ? entry.files.formatCodes! : (sent.acceptedFormats?.formatCodes ?? []);
    const item = {
      id: itemId,
      version: (entry.expectedVersion ?? 0) + 1,
      supplierServiceId: entry.supplierServiceId ?? `svc_${CATEGORY[entry.addProductsServiceId]}`,
      template: { addProductsServiceId: entry.addProductsServiceId, readyTime: entry.readyTime, filesMode: entry.files?.mode },
      productionTime: projected(entry.readyTime),
      fileFormatMode: entry.files?.mode === "just_this" ? "override" : "inherit",
      acceptedFormats: [...formats].sort(),
    };
    return { item: { ...item, ...change(item, entry) }, prices: entry.prices };
  });
  if (sent.acceptedFormats) {
    const formats = sent.acceptedFormats.formatCodes;
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: LINES.services.map((line) =>
        linesMoved ? { ...line, version: line.version + 1, acceptedFormats: formats } : { ...line, acceptedFormats: [] },
      ),
    });
  }
}

const docsOnly = () => [useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_document_printing")!];

/** A visit with an existing Plans listing at version 1, its table read into the draft. */
async function openExistingPlans(item: Record<string, unknown> = {}) {
  (api.getAddProducts as jest.Mock).mockResolvedValue(
    catalogueWith((s) =>
      s.id === "ap_plans" ? { addedItemIds: ["sci_plans_1"], added: [{ id: "sci_plans_1", version: 1, status: "live", holds: [] }] } : {},
    ),
  );
  (api.getTemplateProduct as jest.Mock).mockResolvedValueOnce({
    item: {
      id: "sci_plans_1",
      version: 1,
      supplierServiceId: "svc_specialized_prototyping",
      template: { addProductsServiceId: "ap_plans", readyTime: 120, filesMode: "just_this" },
      productionTime: { mode: "same_day", hours: 2 },
      fileFormatMode: "override",
      acceptedFormats: ["pdf"],
      ...item,
    },
    prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2000 }],
  });
  useAddProducts.getState().enterFlow();
  await useAddProducts.getState().loadForVisit(liveGeneration());
  await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
  const plans = useAddProducts.getState().catalogue!.services.find((s) => s.id === "ap_plans")!;
  await useAddProducts.getState().prefillExistingService(liveGeneration(), plans);
  useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
  return plans;
}

describe("review C1: a save whose answer was lost", () => {
  it("freezes the visit, reads GRIDGO, and shows the result only when every part is proved", async () => {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    const view = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    // Frozen: no Save, and nothing typed now can change what was sent.
    expect(screen.queryByTestId("review-save")).toBeNull();
    const docs = docsOnly()[0];
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "9");
    expect(useAddProducts.getState().drafts.ap_document_printing.cellInputs["bw.a4"]).toBe("3");

    gridgoHolds((api.saveAddProducts as jest.Mock).mock.calls[0][0]);
    await fireEvent.press(screen.getByLabelText("Check again"));
    await waitFor(() => expect(useAddProducts.getState().completed).toBe(true));
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(useAddProductsResult.getState().items).toEqual([
      { serviceId: "ap_document_printing", name: "Documents", status: "live", reasons: [] },
    ]);
    await view.unmount();
  });

  it("never calls a save landed when the listing still holds its old version and files", async () => {
    const plans = await openExistingPlans();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "20");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.setState((state) => ({ files: { ...state.files, formatCodes: ["pdf", "webp"] } }));
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    // GRIDGO still holds version 1 accepting PDF only: the same table, but nothing moved.
    (api.getTemplateProduct as jest.Mock).mockResolvedValueOnce({
      item: {
        id: "sci_plans_1",
        version: 1,
        supplierServiceId: "svc_specialized_prototyping",
        template: { addProductsServiceId: "ap_plans", readyTime: 120, filesMode: "just_this" },
        productionTime: { mode: "same_day", hours: 2 },
        fileFormatMode: "override",
        acceptedFormats: ["pdf"],
      },
      prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2000 }],
    });
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("not_landed");
    expect(useAddProducts.getState().completed).toBe(false);
    expect(useAddProducts.getState().uncertain).toBeNull();
  });

  it("shows a listing that moved but differs from what was sent, and writes nothing on its own", async () => {
    const plans = await openExistingPlans();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0] as Sent;
    // Version 2, but someone else's prices: not this attempt.
    gridgoHolds(sent, () => ({}));
    (api.getTemplateProduct as jest.Mock).mockImplementationOnce(async () => ({
      item: {
        id: "sci_ap_plans",
        version: 2,
        supplierServiceId: "svc_specialized_prototyping",
        template: { addProductsServiceId: "ap_plans", readyTime: 120, filesMode: "same_for_all" },
        productionTime: { mode: "same_day", hours: 2 },
        acceptedFormats: sent.acceptedFormats?.formatCodes ?? [],
      },
      prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2400 }],
    }));
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("stale_listing");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(useAddProducts.getState().completed).toBe(false);
    expect(useAddProducts.getState().staleNotices.map((n) => n.serviceId)).toEqual(["ap_plans"]);
    expect(useAddProducts.getState().drafts.ap_plans.existingItemVersion).toBe(2);
  });

  it("keeps the visit frozen while a read fails, and never sends", async () => {
    await openPairVisit();
    const sequence = docsOnly();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    (api.getAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), sequence)).toBe("failed");
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), sequence)).toBe("blocked");
    // A table that cannot be read is unknown too.
    gridgoHolds((api.saveAddProducts as jest.Mock).mock.calls[0][0]);
    (api.getTemplateProduct as jest.Mock).mockReset().mockRejectedValue(new TypeError("Network request failed"));
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), sequence)).toBe("failed");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(useAddProducts.getState().uncertain).not.toBeNull();
  });

  it("sends one Idempotency-Key per attempt: the same on its retry, a new one after an edit", async () => {
    await openPairVisit();
    const sequence = docsOnly();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), sequence)).toBe("not_landed");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(400, { error: "template_price_required", message: "Fill at least one price box.", serviceIndex: 0, step: "prices" }),
    );
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    useAddProducts.getState().setCellPrice(sequence[0], "bw.a4", "4");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    const keys = (api.saveAddProducts as jest.Mock).mock.calls.map((call) => call[1]);
    expect(keys).toHaveLength(3);
    expect(typeof keys[0]).toBe("string");
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("compares again when the retry meets a version refusal: the first attempt landed late", async () => {
    await openPairVisit();
    const sequence = docsOnly();
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    await useAddProducts.getState().saveVisit(liveGeneration(), sequence);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0] as Sent;
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), sequence)).toBe("not_landed");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "add_products_service_already_added", message: "You already added this service.", serviceIndex: 0 }),
    );
    gridgoHolds(sent);
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), sequence)).toBe("saved");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(2);
    expect(useAddProducts.getState().staleNotices).toEqual([]);
  });

  it("asks before leaving Review while the outcome is unknown", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(false);
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed"));
    const view = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    const guard = mockPreventRemove.at(-1)!;
    expect(guard.prevent).toBe(true);
    await act(async () => guard.callback!({ data: { action: { type: "POP" } } }));
    expect(askConfirm).toHaveBeenCalledTimes(1);
    expect(navigation.dispatch).not.toHaveBeenCalled();
    await view.unmount();
  });
});

describe("review C2: a listing that moved on", () => {
  async function conflictOnPlans() {
    const plans = await openExistingPlans();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "catalog_item_stale", message: "This record changed.", serviceIndex: 0, step: "prices" }),
    );
    (api.getTemplateProduct as jest.Mock).mockResolvedValueOnce({
      item: {
        id: "sci_plans_1",
        version: 2,
        supplierServiceId: "svc_specialized_prototyping",
        template: { addProductsServiceId: "ap_plans", readyTime: 120, filesMode: "just_this" },
        // A bulk edit moved the production time to one hour and left the stored chip behind.
        productionTime: { mode: "same_day", hours: 1 },
        acceptedFormats: ["pdf"],
      },
      prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2400 }],
    });
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [plans])).toBe("stale_listing");
    return plans;
  }

  it("keeps both answers available until Save, each putting in its own value", async () => {
    const plans = await conflictOnPlans();
    useAddProducts.getState().resolveConflict(plans, "cell:whiteprint_bw.a0", "theirs");
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("24");
    useAddProducts.getState().resolveConflict(plans, "cell:whiteprint_bw.a0", "mine");
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("22");
  });

  it("takes the ready time GRIDGO projects, not the chip it left behind", async () => {
    await conflictOnPlans();
    expect(useAddProducts.getState().drafts.ap_plans.expressReadyTime).toBe(60);
    expect(useAddProducts.getState().staleNotices[0].taken).toEqual(["Ready in: 2 hours → 1 hour"]);
  });

  it("holds only a save that includes the listing, and brings its question back with it", async () => {
    await conflictOnPlans();
    const catalogue = useAddProducts.getState().catalogue!;
    const docs = catalogue.services.find((s) => s.id === "ap_document_printing")!;
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_document_printing" });
    const docsView = await render(<AddProductsReviewScreen />);
    expect(screen.queryByTestId("review-stale")).toBeNull();
    expect(screen.getByTestId("review-save")).toBeTruthy();
    await docsView.unmount();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_document_printing,ap_plans" });
    const both = await render(<AddProductsReviewScreen />);
    expect(screen.getByTestId("review-stale")).toBeTruthy();
    expect(screen.queryByTestId("review-save")).toBeNull();
    await both.unmount();
  });
});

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
      message: "You have more than one service line for this kind of work. Contact Operations to choose one.",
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
    const code = useAddProducts.getState().files.formatCodes[0];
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

describe("review B5: Review promises only what GRIDGO's state supports", () => {
  function withListings(plans: string | null, other: string | null) {
    (api.getAddProducts as jest.Mock).mockResolvedValue(
      catalogueWith((s) => {
        if (s.id === "ap_plans" && plans) return { addedItemIds: ["sci_plans"], added: [{ id: "sci_plans", version: 2, status: plans, holds: [] }] };
        if (s.id === "ap_flyers" && other) return { addedItemIds: ["sci_fly"], added: [{ id: "sci_fly", version: 1, status: other, holds: [] }] };
        return {};
      }),
    );
    (api.getTemplateProduct as jest.Mock).mockResolvedValue({
      item: { id: "sci_plans", version: 2, template: { addProductsServiceId: "ap_plans", readyTime: 60 } },
      prices: [{ optionKey: "whiteprint_bw.a0", priceMinor: 2000 }],
    });
  }

  /** The line under the Express card for Documents with Plans. */
  async function reviewLine() {
    await openPairVisit();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsReviewScreen />);
    const line = screen.getByTestId("review-express-check").props.children;
    await view.unmount();
    return line;
  }

  it("says students can order at save when the shop is live and nothing is held", async () => {
    withListings(null, "live");
    expect(await reviewLine()).toBe("Students can order as soon as you save. Change prices or times anytime from Home.");
  });

  it.each([
    ["a held listing", null, "held"],
    ["Plans' own listing in review", "in_review", "live"],
  ])("keeps only the Home line with %s", async (_name, docs, other) => {
    withListings(docs, other);
    expect(await reviewLine()).toBe("Change prices or times anytime from Home.");
  });

  it.each([
    ["a home printer, who sells Document printing only", { version: 1, status: { mode: "online" }, pin: null }],
    ["a home-printer answer not read yet", null],
  ])("keeps only the Home line for Plans with %s", async (_name, home) => {
    withListings(null, "live");
    useHomePrinter.setState({ home: home as never, load: async () => null });
    expect(await reviewLine()).toBe("Change prices or times anytime from Home.");
  });

  it("never reaches Save with a service that has no price, and sends the shop back to it", async () => {
    withListings(null, "live");
    const { plans } = await openPairVisit();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: PAIR });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.getByTestId("review-unpriced-ap_plans")).toBeTruthy();
    expect(screen.getByText("Plans: Fill at least one price box.")).toBeTruthy();
    expect(screen.getByTestId("review-express-check").props.children).toBe("Change prices or times anytime from Home.");
    expect(screen.queryByTestId("review-save")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add prices"));
    // Review, Files, then Plans is the last prices page.
    expect(router.dismiss).toHaveBeenCalledWith(2);
    await view.unmount();
  });

  it("keeps only the Home line when the service line is suspended", async () => {
    withListings(null, "live");
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: LINES.services.map((l) => (l.categoryCode === "document_publication" ? { ...l, state: "suspended" } : l)),
    });
    expect(await reviewLine()).toBe("Change prices or times anytime from Home.");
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
