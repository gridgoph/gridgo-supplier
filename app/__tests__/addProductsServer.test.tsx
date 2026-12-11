/**
 * Add products against gridgo-api's own answers (second confirmation of #361).
 *
 * Every GET and POST here is what the server's routes return in memory
 * (`lib/__fixtures__/addProductsServer.json`, made by
 * `scripts/add-products-server-fixtures.mjs`), never a hand-written payload.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsFilesScreen from "@/app/shop/add-products/files";
import AddProductsReviewScreen from "@/app/shop/add-products/review";
import { SERVER, catalogueOf, clone } from "@/lib/__fixtures__/addProductsServerFixtures";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import { normalizeAddProducts, normalizeShopLines } from "@/lib/addProducts";
import { hydrateServiceDraft } from "@/lib/addProductsPricing";
import { visitGoesLiveAtSave, DEFAULT_FILES_CHOICE, type FilesChoice } from "@/lib/addProductsSave";
import { liveGeneration, setLiveOwner } from "@/lib/live";
import { askLeaveVisit, useAddProducts, useAddProductsResult } from "@/store/addProducts";
import { useHomePrinter } from "@/store/homePrinter";
import { askConfirm } from "@/store/sheets";
import { StackRouter } from "expo-router/build/react-navigation/routers";

const mockPreventRemove: { prevent: boolean; callback: ((options: { data: { action: unknown } }) => void) | null }[] = [];
jest.mock("expo-router/react-navigation", () => ({
  usePreventRemove: (prevent: boolean, callback: (options: { data: { action: unknown } }) => void) => {
    mockPreventRemove.push({ prevent, callback });
  },
}));

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), dismiss: jest.fn(), dismissTo: jest.fn() },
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

const navigation = {
  addListener: jest.fn(() => () => undefined),
  dispatch: jest.fn(),
  goBack: jest.fn(),
  getState: jest.fn(),
  getParent: jest.fn(),
};
const parentNavigation = { dispatch: jest.fn(), getState: jest.fn() };

/** The stacks as React Navigation holds them: the `shop` stack, and the root stack that holds it. */
const SHOP_ROUTE_NAMES = ["[id]", "add-products/index", "add-products/[category]", "add-products/prices", "add-products/files", "add-products/review", "add-products/result"];
function shopStack(names: string[]) {
  return {
    stale: false as const,
    type: "stack" as const,
    key: "stack-shop",
    index: names.length - 1,
    routeNames: SHOP_ROUTE_NAMES,
    routes: names.map((name, i) => ({ key: `${name}-${i}`, name })),
    preloadedRoutes: [],
  };
}
function rootStack(shop: ReturnType<typeof shopStack>) {
  return {
    stale: false as const,
    type: "stack" as const,
    key: "stack-root",
    index: 1,
    routeNames: ["(tabs)", "shop"],
    routes: [
      { key: "tabs-0", name: "(tabs)" },
      { key: "shop-1", name: "shop", state: shop },
    ],
    preloadedRoutes: [],
  };
}
/** Run an action through Expo Router's own stack router and name the routes that remain. */
function routesAfter(state: ReturnType<typeof shopStack> | ReturnType<typeof rootStack>, action: unknown): string[] {
  const router = StackRouter({});
  const next = router.getStateForAction(state as never, action as never, {
    routeNames: state.routeNames,
    routeParamList: {},
    routeGetIdList: {},
  });
  return (next?.routes ?? []).map((route) => route.name);
}
const offline = () => new TypeError("Network request failed");

type Reads = { addProducts: { changed: { services: Record<string, unknown>[]; categories: Record<string, unknown>[] } }; lines?: unknown; table?: unknown };

/** GRIDGO answers each read as `reads` (a scenario's before or after). */
function gridgoAnswers(reads: Reads) {
  (api.getAddProducts as jest.Mock).mockResolvedValue(catalogueOf(reads.addProducts));
  if (reads.lines) (api.listMyCatalogServices as jest.Mock).mockResolvedValue(clone(reads.lines));
  if (reads.table) (api.getTemplateProduct as jest.Mock).mockResolvedValue(clone(reads.table));
}

async function openVisit(reads: Reads) {
  gridgoAnswers(reads);
  useAddProducts.getState().enterFlow();
  await useAddProducts.getState().loadForVisit(liveGeneration());
  await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
  return useAddProducts.getState().catalogue!;
}

const serviceOf = (id: string) => useAddProducts.getState().catalogue!.services.find((s) => s.id === id)!;

/** The existing Plans listing of `reads`, prefilled into the visit and ticked. */
async function openExistingPlans(reads: Reads) {
  await openVisit(reads);
  const plans = serviceOf("ap_plans");
  expect(await useAddProducts.getState().prefillExistingService(liveGeneration(), plans)).toBe("ready");
  useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
  return plans;
}

beforeEach(() => {
  jest.clearAllMocks();
  (api.saveAddProducts as jest.Mock).mockReset();
  (api.getTemplateProduct as jest.Mock).mockReset();
  mockPreventRemove.length = 0;
  (useNavigation as jest.Mock).mockReturnValue(navigation);
  navigation.getParent.mockReturnValue(parentNavigation);
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  setLiveOwner("shop_1|open|||");
  useAddProducts.getState().reset();
  useAddProducts.setState({ activeScreens: 0 });
  useAddProductsResult.setState({ generation: null, items: [] });
  useHomePrinter.setState({ home: false, load: jest.fn(async () => false) });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: true } });
});

afterEach(() => {
  while (useAddProducts.getState().activeScreens > 0) useAddProducts.getState().leaveFlow();
});

describe("C1: a lost save, proved from GRIDGO's own reads", () => {
  it("calls a real Just-this update Saved: formats come back as GRIDGO's records", async () => {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.getState().toggleFileFormat("webp");
    // Only PDF and WebP, as the server fixture sent.
    for (const code of (useAddProducts.getState().files ?? DEFAULT_FILES_CHOICE).formatCodes) if (!["pdf", "webp"].includes(code)) useAddProducts.getState().toggleFileFormat(code);
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [plans])).toBe("failed");
    // What the app sent is what the server fixture sent.
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    const fixture = SERVER.justThisUpdate.body.services as Record<string, unknown>[];
    expect(sent.services[0]).toMatchObject({
      addProductsServiceId: "ap_plans",
      expectedVersion: fixture[0].expectedVersion,
      prices: fixture[0].prices,
      readyTime: fixture[0].readyTime,
      files: { mode: "just_this", formatCodes: expect.arrayContaining(["pdf", "webp"]) },
    });
    gridgoAnswers(SERVER.justThisUpdate.after);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("saved");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(useAddProductsResult.getState().items).toEqual([{ serviceId: "ap_plans", name: "Plans", status: "live", reasons: [] }]);
  });

  it("calls a real new listing (Same for all) Saved, lines included", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    useAddProducts.getState().setCellPrice(docs, "full.a4", "15");
    useAddProducts.setState({ files: { mode: "same_for_all", formatCodes: ["pdf", "docx", "canva_link"] } });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    const sent = (api.saveAddProducts as jest.Mock).mock.calls[0][0];
    expect(sent.acceptedFormats.expectedVersions).toEqual((SERVER.newListing.body.acceptedFormats as { expectedVersions: unknown }).expectedVersions);
    gridgoAnswers(SERVER.newListing.after);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("saved");
    expect(useAddProductsResult.getState().items).toEqual([
      { serviceId: "ap_document_printing", name: "Documents", status: "live", reasons: [] },
    ]);
  });

  it("calls nothing proved while the catalogue leaves the service out: frozen, never a retry", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    useAddProducts.getState().setFilesMode("just_this");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    (api.getAddProducts as jest.Mock).mockResolvedValue({ categories: [] });
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("failed");
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("blocked");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
  });

  it("calls nothing proved when the table answers without its version", async () => {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.setState((s) => ({ files: { ...(s.files ?? DEFAULT_FILES_CHOICE), formatCodes: ["pdf", "webp"] } }));
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    gridgoAnswers(SERVER.justThisUpdate.after);
    const table = clone(SERVER.justThisUpdate.after.table!) as { item: Record<string, unknown> };
    delete table.item.version;
    (api.getTemplateProduct as jest.Mock).mockResolvedValue(table);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("failed");
    expect(useAddProducts.getState().completed).toBe(false);
    expect(useAddProducts.getState().uncertain).not.toBeNull();
  });

  it("calls nothing proved when the catalogue and the table disagree on the version", async () => {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.setState((s) => ({ files: { ...(s.files ?? DEFAULT_FILES_CHOICE), formatCodes: ["pdf", "webp"] } }));
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    // The catalogue still lists version 1 while the table says 2.
    gridgoAnswers({ ...SERVER.justThisUpdate.after, addProducts: SERVER.justThisUpdate.before.addProducts });
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("failed");
  });

  it("calls nothing proved when a line the save sent a version for is missing from the read", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    useAddProducts.getState().setCellPrice(docs, "full.a4", "15");
    useAddProducts.setState({ files: { mode: "same_for_all", formatCodes: ["pdf", "docx", "canva_link"] } });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    gridgoAnswers(SERVER.newListing.after);
    const lines = clone(SERVER.newListing.after.lines!) as { services: unknown[] };
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({ services: lines.services.slice(1) });
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("failed");
  });

  it("calls a real unchanged state not landed, and lets the same attempt go again", async () => {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    gridgoAnswers(SERVER.justThisUpdate.before);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("not_landed");
    expect(useAddProducts.getState().uncertain).toBeNull();
  });
});

describe("C1: what the shop sees and what is sent while the outcome is unknown", () => {
  it("freezes Review on a real lost save: edits do nothing, Check again reads and shows the result", async () => {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.setState((s) => ({ files: { ...(s.files ?? DEFAULT_FILES_CHOICE), formatCodes: ["pdf", "webp"] } }));
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_plans" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    const view = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getByTestId("review-save"));
    expect(await screen.findByLabelText("Check again")).toBeTruthy();
    expect(screen.queryByTestId("review-save")).toBeNull();
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "30");
    useAddProducts.getState().toggleFileFormat("pdf");
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("22");
    expect((useAddProducts.getState().files ?? DEFAULT_FILES_CHOICE).formatCodes).toEqual(["pdf", "webp"]);
    gridgoAnswers(SERVER.justThisUpdate.after);
    await fireEvent.press(screen.getByLabelText("Check again"));
    await waitFor(() => expect(useAddProducts.getState().completed).toBe(true));
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("shows a listing that moved but is not this save (a real bulk edit), and writes nothing", async () => {
    const plans = await openExistingPlans(SERVER.sameDay);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    gridgoAnswers(SERVER.bulkTwoHours);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [plans])).toBe("stale_listing");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
    expect(useAddProducts.getState().uncertain).toBeNull();
    expect(useAddProducts.getState().staleNotices.map((n) => n.serviceId)).toEqual(["ap_plans"]);
    expect(useAddProducts.getState().drafts.ap_plans).toMatchObject({ existingItemVersion: 2, expressReadyTime: 120 });
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("22");
  });

  it("sends one Idempotency-Key per attempt: the same on its retry, a new one after an edit", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("not_landed");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("not_landed");
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "4");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    const keys = (api.saveAddProducts as jest.Mock).mock.calls.map((call) => call[1]);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("checks again when the retry meets a version refusal: the first attempt landed late", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    useAddProducts.getState().setCellPrice(docs, "full.a4", "15");
    useAddProducts.setState({ files: { mode: "same_for_all", formatCodes: ["pdf", "docx", "canva_link"] } });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("not_landed");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "supplier_services_stale", message: "Your services changed. Refresh them and choose your files again.", step: "files" }),
    );
    gridgoAnswers(SERVER.newListing.after);
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("saved");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(2);
  });
});

describe("C2: a real listing that changed meanwhile", () => {
  /** Plans opened at ₱20; the shop types ₱25 while the real update sets ₱22. */
  async function conflictOnPlans() {
    const plans = await openExistingPlans(SERVER.justThisUpdate.before);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "25");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "catalog_item_stale", message: "This record changed.", serviceIndex: 0, step: "prices" }),
    );
    gridgoAnswers(SERVER.justThisUpdate.after);
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [plans])).toBe("stale_listing");
    return plans;
  }

  it("keeps both answers available until Save, each putting in its own value", async () => {
    const plans = await conflictOnPlans();
    useAddProducts.getState().resolveConflict(plans, "cell:whiteprint_bw.a0", "theirs");
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("22");
    useAddProducts.getState().resolveConflict(plans, "cell:whiteprint_bw.a0", "mine");
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("25");
  });

  it("holds only a save that includes the listing, and brings its question back with it", async () => {
    await conflictOnPlans();
    const docs = serviceOf("ap_document_printing");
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

describe("C2: Same day and two hours, as GRIDGO projects them", () => {
  it("reads a real Same day listing as Same day", () => {
    const service = normalizeAddProducts(catalogueOf(SERVER.sameDay.addProducts)).services.find((s) => s.id === "ap_plans")!;
    expect(hydrateServiceDraft(service, clone(SERVER.sameDay.table))?.expressReadyTime).toBe("same_day");
  });

  it("reads the bulk route's exact two hours as 2 hours, though template.readyTime still says same_day", () => {
    const table = SERVER.bulkTwoHours.table as unknown as { item: { template: { readyTime: unknown }; express: unknown } };
    expect([table.item.template.readyTime, table.item.express]).toEqual(["same_day", false]);
    const service = normalizeAddProducts(catalogueOf(SERVER.bulkTwoHours.addProducts)).services.find((s) => s.id === "ap_plans")!;
    expect(hydrateServiceDraft(service, clone(SERVER.bulkTwoHours.table))?.expressReadyTime).toBe(120);
  });

  it("rebases onto the bulk two hours and sends 2 hours, never Same day, unless the shop picks it again", async () => {
    const plans = await openExistingPlans(SERVER.sameDay);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "22");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, { error: "catalog_item_stale", message: "This record changed.", serviceIndex: 0, step: "prices" }),
    );
    gridgoAnswers(SERVER.bulkTwoHours);
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [plans])).toBe("stale_listing");
    expect(useAddProducts.getState().drafts.ap_plans).toMatchObject({ expressReadyTime: 120, existingItemVersion: 2 });
    expect(useAddProducts.getState().drafts.ap_plans.cellInputs["whiteprint_bw.a0"]).toBe("22");
    expect(useAddProducts.getState().staleNotices[0].taken).toEqual(["Ready in: Same day → 2 hours"]);
    useAddProducts.getState().acknowledgeListingChange("ap_plans");
    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce(clone(SERVER.justThisUpdate.save));
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    const resent = (api.saveAddProducts as jest.Mock).mock.calls[1][0];
    expect(resent.services[0]).toMatchObject({ readyTime: 120, expectedVersion: 2 });
  });
});

describe("C3: the Plans pair while not exactly one line is live", () => {
  it("offers Check again on the unavailable pair row, and offers Plans once Operations settles it", async () => {
    await openVisit(SERVER.twoNonLiveLines);
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);
    const pair = screen.getByTestId("add-products-pair-ap_plans");
    expect(pair.props.accessibilityState).toMatchObject({ disabled: true, checked: false });
    expect(screen.getByText("You have more than one service line for this kind of work. Contact GRIDGO support to choose one.")).toBeTruthy();
    // Operations made one line live.
    const lines = clone(SERVER.twoNonLiveLines.lines!) as { services: Record<string, unknown>[] };
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: lines.services.map((l) => (l.id === "service_plans" ? { ...l, state: "live", version: 2 } : l)),
    });
    await fireEvent.press(screen.getByLabelText("Check again"));
    await waitFor(() => expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ disabled: false }));
    expect(screen.queryByLabelText("Check again")).toBeNull();
    await view.unmount();
  });

  it("reads the lines again on coming back to Services", async () => {
    await openVisit(SERVER.twoNonLiveLines);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const focus: (() => void)[] = [];
    (useFocusEffect as jest.Mock).mockImplementation((effect: () => void) => focus.push(effect));
    const view = await render(<AddProductsServicesScreen />);
    const before = (api.listMyCatalogServices as jest.Mock).mock.calls.length;
    await act(async () => focus.at(-1)!());
    expect((api.listMyCatalogServices as jest.Mock).mock.calls.length).toBe(before);
    await act(async () => focus.at(-1)!());
    expect((api.listMyCatalogServices as jest.Mock).mock.calls.length).toBe(before + 1);
    await view.unmount();
  });
});

describe("C4: the promise needs a file an Express order can start from", () => {
  const promise = (formatCodes: string[]) => {
    const catalogue = normalizeAddProducts(catalogueOf(SERVER.linkOnly.addProducts));
    const plans = catalogue.services.find((s) => s.id === "ap_plans")!;
    const draft = hydrateServiceDraft(plans, clone(SERVER.linkOnly.table))!;
    return visitGoesLiveAtSave({
      sequence: [plans],
      catalogue,
      lines: normalizeShopLines(clone(SERVER.linkOnly.lines)),
      autoApprove: true,
      drafts: { ap_plans: draft },
      homePrinter: false,
      files: { mode: "just_this", formatCodes },
    });
  };

  it("leaves it out for a real link-only listing", () => {
    expect(promise(["canva_link"])).toBe(false);
    expect(promise(["canva_link", "google_drive", "we_transfer"])).toBe(false);
  });

  it("still says GRIDGO checks it first once the shop ticks an upload type: nothing of GRIDGO's says it takes it (review of #364, 4)", () => {
    expect(promise(["canva_link", "pdf"])).toBe(false);
  });

  it("says nothing on Review for Plans with links only", async () => {
    const plans = await openExistingPlans(SERVER.linkOnly);
    useAddProducts.getState().setFilesMode("just_this");
    useAddProducts.setState((s) => ({ files: { ...(s.files ?? DEFAULT_FILES_CHOICE), formatCodes: ["canva_link"] } }));
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: plans.id });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.getByTestId("review-express-check").props.children).toBe(
      "GRIDGO checks this before clients can order. Change prices or times anytime from Home.",
    );
    await view.unmount();
  });
});

describe("B5/C4: the promise on Review, from GRIDGO's own state", () => {
  const LIVE_PROMISE = "Students can order as soon as you save. Change prices or times anytime from Home.";
  const CHECKED_FIRST = "GRIDGO checks this before clients can order. Change prices or times anytime from Home.";

  /**
   * Review's line for the real live Plans listing, its files untouched: GRIDGO's own record says it
   * takes PDF, active (the only proof Review takes, review of #364, 4). `change` edits one real field.
   */
  async function reviewLine(
    change: (reads: { addProducts: Record<string, unknown>; lines: { services: Record<string, unknown>[] }; table: Record<string, unknown> }) => void = () =>
      undefined,
    files: FilesChoice | null = null,
  ) {
    const reads = {
      addProducts: catalogueOf(SERVER.sameDay.addProducts),
      lines: clone(SERVER.sameDay.lines!) as { services: Record<string, unknown>[] },
      table: clone(SERVER.sameDay.table) as Record<string, unknown>,
    };
    change(reads);
    (api.getAddProducts as jest.Mock).mockResolvedValue(reads.addProducts);
    (api.listMyCatalogServices as jest.Mock).mockResolvedValue(reads.lines);
    (api.getTemplateProduct as jest.Mock).mockResolvedValue(reads.table);
    useAddProducts.getState().enterFlow();
    await useAddProducts.getState().loadForVisit(liveGeneration());
    await waitFor(() => expect(useAddProducts.getState().lines).not.toBeNull());
    const plans = serviceOf("ap_plans");
    await useAddProducts.getState().prefillExistingService(liveGeneration(), plans);
    useAddProducts.getState().toggle("specialized_prototyping", "ap_plans");
    if (files) useAddProducts.setState({ files });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_plans" });
    const view = await render(<AddProductsReviewScreen />);
    const line = screen.getByTestId("review-express-check").props.children;
    await view.unmount();
    return line;
  }
  const plansRow = (reads: { addProducts: Record<string, unknown> }) =>
    (reads.addProducts.services as Record<string, unknown>[]).find((row) => row.id === "ap_plans") as { added: Record<string, unknown>[] };

  it("promises when the listing is live, its line live, a price and GRIDGO's own active upload type", async () => {
    expect(await reviewLine()).toBe(LIVE_PROMISE);
  });

  const tableFormats = (reads: { table: Record<string, unknown> }) =>
    (reads.table.item as { acceptedFormats: Record<string, unknown>[] }).acceptedFormats;

  it("says GRIDGO checks it first when GRIDGO marks the listing's only upload type inactive (review of #364, 4)", async () => {
    expect(await reviewLine((reads) => (tableFormats(reads)[0].active = false))).toBe(CHECKED_FIRST);
  });

  it("says GRIDGO checks it first when no field says the files are active", async () => {
    expect(await reviewLine((reads) => tableFormats(reads).forEach((format) => delete format.active))).toBe(CHECKED_FIRST);
  });

  it("says GRIDGO checks it first once the shop changes the files: the app's own list proves nothing", async () => {
    expect(await reviewLine(undefined, { mode: "just_this", formatCodes: ["pdf", "png"] })).toBe(CHECKED_FIRST);
  });

  it("says GRIDGO checks it first while the listing is in review", async () => {
    expect(await reviewLine((reads) => (plansRow(reads).added[0].status = "in_review"))).toBe(CHECKED_FIRST);
  });

  it("says GRIDGO checks it first while the listing is held", async () => {
    expect(await reviewLine((reads) => (plansRow(reads).added[0].status = "held"))).toBe(CHECKED_FIRST);
  });

  it("says GRIDGO checks it first when the Plans line is suspended", async () => {
    expect(
      await reviewLine((reads) => {
        for (const line of reads.lines.services) if (line.id === "service_plans") line.state = "suspended";
      }),
    ).toBe(CHECKED_FIRST);
  });

  it.each([
    ["a home printer, who sells Document printing only", { version: 1, status: { mode: "online" }, pin: null }],
    ["a home-printer answer not read yet", null],
  ])("says GRIDGO checks it first for Plans with %s", async (_name, home) => {
    useHomePrinter.setState({ home: home as never, load: jest.fn(async () => null) });
    expect(await reviewLine()).toBe(CHECKED_FIRST);
  });

  it("marks a service with no price, keeps Save away, and sends the shop back to it", async () => {
    const plans = await openExistingPlans(SERVER.linkOnly);
    useAddProducts.getState().setCellPrice(plans, "whiteprint_bw.a0", "");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ services: "ap_plans" });
    const view = await render(<AddProductsReviewScreen />);
    expect(screen.getByText("Plans: Fill at least one price box.")).toBeTruthy();
    expect(screen.getByTestId("review-express-check").props.children).toBe(CHECKED_FIRST);
    expect(screen.queryByTestId("review-save")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add prices"));
    // Review, then Files: Plans is the last prices page.
    expect(router.dismiss).toHaveBeenCalledWith(2);
    await view.unmount();
  });
});

describe("B3: one leave question for the visit", () => {
  async function unknownSaveOnReview() {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().togglePairWithPlans();
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    const files = await render(<AddProductsFilesScreen />);
    const review = await render(<AddProductsReviewScreen />);
    await fireEvent.press(screen.getAllByTestId("review-save").at(-1)!);
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    // Review has drawn the unknown outcome: its guard now holds the current state.
    expect(await screen.findByLabelText("Check again")).toBeTruthy();
    return { files, review };
  }

  it("asks once for two removals, and leaves the whole flow: Category goes, no step is left half-cleared", async () => {
    let answer: (leave: boolean) => void = () => undefined;
    (askConfirm as jest.Mock).mockImplementation(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const { files, review } = await unknownSaveOnReview();
    const guard = mockPreventRemove.at(-1)!;
    expect(guard.prevent).toBe(true);
    await act(async () => {
      guard.callback!({ data: { action: { type: "POP" } } });
      guard.callback!({ data: { action: { type: "POP" } } });
    });
    expect(askConfirm).toHaveBeenCalledTimes(1);
    await act(async () => answer(true));
    expect(useAddProducts.getState().leaving).toBe("flow");
    // Nothing is cleared under the screens still mounted: Files keeps its page.
    expect(useAddProducts.getState().drafts.ap_document_printing.cellInputs["bw.a4"]).toBe("3");
    expect(screen.queryByTestId("add-products-loading")).toBeNull();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    // Category takes itself, and every step above it, off the stack: run through the real stack router.
    const shop = shopStack(["[id]", "add-products/index", "add-products/[category]", "add-products/prices", "add-products/files", "add-products/review"]);
    navigation.getState.mockReturnValue(shop);
    parentNavigation.getState.mockReturnValue(rootStack(shop));
    const category = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(navigation.dispatch).toHaveBeenCalledTimes(1));
    expect(routesAfter(shop, navigation.dispatch.mock.calls[0][0])).toEqual(["[id]"]);
    expect(navigation.goBack).not.toHaveBeenCalled();
    await review.unmount();
    await files.unmount();
    await category.unmount();
  });

  it("keeps the visit when the shop stays", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(false);
    const { files, review } = await unknownSaveOnReview();
    const guard = mockPreventRemove.at(-1)!;
    expect(guard.prevent).toBe(true);
    await act(async () => guard.callback!({ data: { action: { type: "POP" } } }));
    expect(useAddProducts.getState().leaving).toBeNull();
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    await review.unmount();
    await files.unmount();
  });
});

describe("B3: Leave lands where the shop started, through the real stack router", () => {
  async function leaveFrom(shop: ReturnType<typeof shopStack>) {
    (askConfirm as jest.Mock).mockResolvedValue(true);
    await openVisit(SERVER.newListing.before);
    navigation.getState.mockReturnValue(shop);
    parentNavigation.getState.mockReturnValue(rootStack(shop));
    const category = await render(<AddProductsCategoryScreen />);
    await act(async () => {
      await askLeaveVisit("flow");
    });
    await waitFor(() => expect(navigation.dispatch.mock.calls.length + parentNavigation.dispatch.mock.calls.length).toBe(1));
    await category.unmount();
  }

  it("pops the visit inside the shop stack when the shop came from a shop screen", async () => {
    const shop = shopStack(["[id]", "add-products/index", "add-products/[category]", "add-products/prices", "add-products/files", "add-products/review"]);
    await leaveFrom(shop);
    expect(routesAfter(shop, navigation.dispatch.mock.calls[0][0])).toEqual(["[id]"]);
  });

  it("takes the whole shop stack off when the visit was all it held (opened from the tabs)", async () => {
    const shop = shopStack(["add-products/index", "add-products/[category]", "add-products/prices", "add-products/files", "add-products/review"]);
    await leaveFrom(shop);
    expect(navigation.dispatch).not.toHaveBeenCalled();
    expect(routesAfter(rootStack(shop), parentNavigation.dispatch.mock.calls[0][0])).toEqual(["(tabs)"]);
  });

  // Production switch-on, 11 Dec 2026: `leaving` stands down this screen's and Review's guards,
  // which changes both headers; removing them in that same turn crashed Android. Jest has no
  // native stack: this pins the app's half, that the pop waits for a later turn.
  it("pops on a later turn than the one that stands the guards down", async () => {
    const shop = shopStack(["[id]", "add-products/index", "add-products/[category]", "add-products/prices", "add-products/files", "add-products/review"]);
    (askConfirm as jest.Mock).mockResolvedValue(true);
    await openVisit(SERVER.newListing.before);
    navigation.getState.mockReturnValue(shop);
    parentNavigation.getState.mockReturnValue(rootStack(shop));
    const category = await render(<AddProductsCategoryScreen />);
    jest.useFakeTimers();
    try {
      await act(async () => {
        await askLeaveVisit("flow");
      });
      expect(useAddProducts.getState().leaving).toBe("flow");
      expect(navigation.dispatch).not.toHaveBeenCalled();
      await act(async () => {
        jest.runOnlyPendingTimers();
      });
      expect(routesAfter(shop, navigation.dispatch.mock.calls[0][0])).toEqual(["[id]"]);
    } finally {
      jest.useRealTimers();
    }
    await category.unmount();
  });

  it("leaves from an earlier step too: only Category and above go", async () => {
    const shop = shopStack(["[id]", "add-products/index", "add-products/[category]", "add-products/prices"]);
    await leaveFrom(shop);
    expect(routesAfter(shop, navigation.dispatch.mock.calls[0][0])).toEqual(["[id]"]);
  });
});

describe("third confirmation: missing is not empty, and no proof is no Same day", () => {
  it("parses an absent listing field as unread, and an explicit empty list as read", () => {
    const catalogue = clone(SERVER.catalogue) as { services: Record<string, unknown>[] };
    const docs = catalogue.services.find((row) => row.id === "ap_document_printing")!;
    expect(normalizeAddProducts(catalogue).services.find((s) => s.id === "ap_document_printing")!.listingsRead).toBe(true);
    delete docs.addedItemIds;
    delete docs.added;
    expect(normalizeAddProducts(catalogue).services.find((s) => s.id === "ap_document_printing")!.listingsRead).toBe(false);
  });

  it("stays unknown and frozen when the re-read lists the service without its listing fields", async () => {
    await openVisit(SERVER.newListing.before);
    const docs = serviceOf("ap_document_printing");
    useAddProducts.getState().toggle("document_publication", "ap_document_printing");
    useAddProducts.getState().setCellPrice(docs, "bw.a4", "3");
    useAddProducts.getState().setFilesMode("just_this");
    (api.saveAddProducts as jest.Mock).mockRejectedValueOnce(offline());
    await useAddProducts.getState().saveVisit(liveGeneration(), [docs]);
    const reread = catalogueOf(SERVER.newListing.before.addProducts) as { services: Record<string, unknown>[] };
    const row = reread.services.find((r) => r.id === "ap_document_printing")!;
    delete row.addedItemIds;
    delete row.added;
    (api.getAddProducts as jest.Mock).mockResolvedValue(reread);
    expect(await useAddProducts.getState().recheckSave(liveGeneration(), [docs])).toBe("failed");
    expect(useAddProducts.getState().uncertain).not.toBeNull();
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [docs])).toBe("blocked");
    expect(api.saveAddProducts).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no express and no production time", ["express", "productionTime"]],
    ["no production time", ["productionTime"]],
    ["no express", ["express"]],
  ])("asks for a ready time on the real Same day listing with %s, and sends Same day only once picked", async (_name, missing) => {
    const table = clone(SERVER.sameDay.table!) as { item: Record<string, unknown> };
    for (const field of missing) delete table.item[field];
    const plans = await openExistingPlans({ ...SERVER.sameDay, table });
    expect(useAddProducts.getState().drafts.ap_plans).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
    expect(await useAddProducts.getState().saveVisit(liveGeneration(), [plans])).toBe("refused");
    expect(api.saveAddProducts).not.toHaveBeenCalled();
    useAddProducts.getState().setExpressReadyTime(plans, "same_day");
    (api.saveAddProducts as jest.Mock).mockResolvedValueOnce(clone(SERVER.justThisUpdate.save));
    await useAddProducts.getState().saveVisit(liveGeneration(), [plans]);
    expect((api.saveAddProducts as jest.Mock).mock.calls[0][0].services[0].readyTime).toBe("same_day");
  });

  it("asks too on the real post-bulk table with its proof removed", () => {
    const table = clone(SERVER.bulkTwoHours.table!) as { item: Record<string, unknown> };
    delete table.item.express;
    delete table.item.productionTime;
    const service = normalizeAddProducts(catalogueOf(SERVER.bulkTwoHours.addProducts)).services.find((s) => s.id === "ap_plans")!;
    expect(hydrateServiceDraft(service, table)).toMatchObject({ expressReadyTime: null, readyNeedsChoice: true });
  });
});

describe("switch off, entered directly", () => {
  it("reads nothing on Services refocus before the switch is known", async () => {
    let answer: (value: unknown) => void = () => undefined;
    (api.getSettings as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const focus: (() => void)[] = [];
    (useFocusEffect as jest.Mock).mockImplementation((effect: () => void) => focus.push(effect));
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);
    await act(async () => focus.at(-1)!());
    await act(async () => focus.at(-1)!());
    await act(async () => focus.at(-1)!());
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(api.listMyCatalogServices).not.toHaveBeenCalled();
    await act(async () => answer({ addProducts: { shopFlowEnabled: false } }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    await act(async () => focus.at(-1)!());
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(api.listMyCatalogServices).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("reads nothing on Review before the switch is known, home printer included", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    const load = jest.fn(async () => null);
    useHomePrinter.setState({ home: null, load });
    const view = await render(<AddProductsReviewScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(load).not.toHaveBeenCalled();
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(api.listMyCatalogServices).not.toHaveBeenCalled();
    await view.unmount();
  });
});
