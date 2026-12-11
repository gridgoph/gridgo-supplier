import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";

import ListingScreen from "@/app/shop/[id]/index";
import { router } from "expo-router";
import { PRINT_LAYOUT_CODES, PRINT_LAYOUT_LABEL } from "@/lib/printLayout";
import type { Listing } from "@/lib/listings";
import {
  addGroup,
  addPrepStep,
  loadListing,
  loadPrepSteps,
  reorderPrepSteps,
  applyProductionTimeToAll,
  loadListingCount,
  loadProductionTimePreview,
  saveListing,
  submitForReview,
} from "@/lib/listingsApi";
import { invalidate } from "@/lib/live";
import { useSession } from "@/store/session";
import { usePhotoPolicy } from "@/store/photoPolicy";
import { settleConfirm, settlePhotoPolicy, useSheets } from "@/store/sheets";

// Every title the screen puts in the platform's header, which has none here.
const mockHeaderTitles: string[] = [];
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      if (options?.title) mockHeaderTitles.push(options.title);
      return null;
    },
  },
  useLocalSearchParams: () => ({ id: "sci_1" }),
  // One focus on a bench, which is the mount.
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getTaxonomy: jest.fn(async () => ({ categories: [], materials: [], finishes: [] })),
  listMyCatalogServices: jest.fn(async () => []),
  getAcceptedFileFormats: jest.fn(async () => []),
  getDownloadUrl: jest.fn(async () => ({ url: "https://example.test/photo", expiresInSeconds: 300 })),
  getSettings: jest.fn(async () => ({ sampleBatchHoldDays: 10, shopMoney: { acceptanceSeconds: 60 } })),
}));

jest.mock("@/lib/listingsApi", () => ({
  ...jest.requireActual("@/lib/listingsApi"),
  loadListing: jest.fn(),
  loadPrepSteps: jest.fn(async () => ({ status: "ok", value: [] })),
  saveListing: jest.fn(),
  loadProductionTimePreview: jest.fn(),
  loadListingCount: jest.fn(async () => null),
  applyProductionTimeToAll: jest.fn(),
  addGroup: jest.fn(),
  addPrepStep: jest.fn(),
  reorderPrepSteps: jest.fn(),
  submitForReview: jest.fn(),
}));

function listingWith(overrides: Partial<Listing> = {}): Listing {
  return {
    id: "sci_1",
    serviceLineId: "svc_1",
    subcategoryCode: "tarpaulins_outdoor_banners",
    name: "Tarpaulin, 13oz",
    description: "",
    basePriceMinor: 0,
    pricingUnit: "per_unit",
    packageQty: null,
    measureUnit: null,
    minimumWidthMilli: null,
    minimumHeightMilli: null,
    minimumLengthMilli: null,
    printerMaxWidthFeet: null,
    printLayouts: [],
    minimumOrderQuantity: null,
    priceTiers: [],
    speedTiers: [],
    turnaroundMode: "inherit",
    turnaround: null,
    fileFormatMode: "inherit",
    formatCodes: [],
    onTheBoard: false,
    sortOrder: 0,
    photos: [],
    groups: [],
    version: 7,
    updatedAt: null,
    ...overrides,
  };
}

const preview = {
  earliestReadyBy: new Date("2026-10-24T05:00:00.000Z"),
  securedReadyBy: new Date("2026-10-27T05:00:00.000Z"),
  days: [
    { day: "2026-10-24", status: "tight", reason: null, readyBy: new Date("2026-10-24T05:00:00.000Z"), rushTier: null },
    { day: "2026-10-25", status: "not_possible", reason: "gridgo_closed_sunday", readyBy: null, rushTier: null },
    { day: "2026-10-27", status: "secured", reason: null, readyBy: new Date("2026-10-27T05:00:00.000Z"), rushTier: null },
  ],
};

describe("the listing editor", () => {
  let view: Awaited<ReturnType<typeof render>> | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    mockHeaderTitles.length = 0;
    usePhotoPolicy.setState({ confirmed: [] });
    useSheets.setState({ photoPolicy: null });
    (saveListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
    (loadPrepSteps as jest.Mock).mockResolvedValue({ status: "ok", value: [] });
    (addGroup as jest.Mock).mockResolvedValue({ status: "ok", value: null });
    (addPrepStep as jest.Mock).mockResolvedValue({ status: "ok", value: null });
    (reorderPrepSteps as jest.Mock).mockResolvedValue({ status: "ok", value: null });
    (loadProductionTimePreview as jest.Mock).mockResolvedValue({ status: "ok", value: preview });
    useSession.setState({
      user: {
        id: "u1",
        email: "shop@example.com",
        name: "Ben",
        role: "supplier",
        supplierName: "PrintRight",
        verificationStatus: "approved",
      },
      loading: false,
      error: null,
      authSource: "clerk",
      identity: { kind: "supplier" },
    });
  });

  afterEach(async () => {
    await view?.unmount();
    view = undefined;
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
    });
  });

  /**
   * The captain's report: "GRIDGO did not return this listing" on a listing
   * GRIDGO answered 200 for.
   */

  // Production switch-on, 11 Dec 2026: on Android, a screen that changes its header in the
  // same turn it leaves the stack crashes the app (react-native-screens asserts on a header
  // whose screen has already left). Opening an Add products listing here did exactly that:
  // its name went into the header as the screen handed itself to the price table. Jest has no
  // native stack, so this pins the app's half: the hand-over never retitles the screen.
  it("hands a GRIDGO template product to its price table without retitling the screen it leaves", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        name: "Business cards",
        template: {
          templateId: "tpl_cards",
          managed: true,
          shopConfirmed: true,
          needsPrice: false,
          readyTime: "next_day",
          unit: null,
          clientTips: [],
          mergedInto: null,
          flaggedOptionKeys: [],
        },
      }),
    });
    view = await render(<ListingScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/product/sci_1"));
    expect(mockHeaderTitles).toEqual([]);
    expect(screen.getByLabelText("Loading this listing")).toBeTruthy();
  });

  it("puts an ordinary listing's name in the header", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
    view = await render(<ListingScreen />);

    await waitFor(() => expect(mockHeaderTitles).toContain("Tarpaulin, 13oz"));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("opens a listing GRIDGO answered with, rather than saying it is unreachable", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("PRICE")).toBeTruthy();
    expect(screen.queryByText("This listing did not load")).toBeNull();
  });

  it("still loads as one page, not the add-a-listing wizard", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("PRICE")).toBeTruthy();
    expect(screen.getByText("PRODUCTION TIME")).toBeTruthy();
    expect(screen.getByText("WHAT A CLIENT PICKS")).toBeTruthy();
    expect(screen.getByText("ARTWORK YOU ACCEPT")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Proceed" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Place on Board" })).toBeNull();
    expect(screen.queryByLabelText("Add a listing steps")).toBeNull();
  });

  it("names GRIDGO's own accept window on the Express switch", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        subcategoryCode: "document_printing",
        pricingUnit: "per_page",
        onTheBoard: true,
        express: false,
      }),
    });
    view = await render(<ListingScreen />);

    const field = within(await screen.findByTestId("express-field"));
    expect(
      await field.findByText("Nearby clients send files to print now. You get 60 seconds to accept each one."),
    ).toBeTruthy();
    expect(field.queryByText(/5 minutes/)).toBeNull();
  });

  it("selects all layouts before saving Express and blocks saving when they are all cleared", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        subcategoryCode: "document_printing",
        pricingUnit: "per_page",
        onTheBoard: true,
        express: false,
      }),
    });
    view = await render(<ListingScreen />);

    const toggle = await screen.findByRole("switch", { name: "Take Express orders" });
    await fireEvent.press(toggle);
    const field = within(screen.getByTestId("express-field"));
    expect(field.getByText("Express orders need at least one print layout")).toBeTruthy();
    for (const code of PRINT_LAYOUT_CODES) {
      const layout = field.getByRole("checkbox", { name: PRINT_LAYOUT_LABEL[code], checked: true });
      await fireEvent.press(layout);
    }
    await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    expect(saveListing).not.toHaveBeenCalled();

    await fireEvent.press(field.getByRole("checkbox", { name: "Fit to paper", checked: false }));
    await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saveListing).toHaveBeenCalledWith(
      expect.objectContaining({ express: false }),
      expect.objectContaining({ express: true, printLayouts: ["fit_to_paper"] }),
    ));
  });

  it("asks a blueprint listing for its plan prices before it can save Express on", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        subcategoryCode: "blueprint_cad_plotting",
        pricingUnit: "per_unit",
        printLayouts: ["fit_to_paper"],
        onTheBoard: true,
        express: false,
      }),
    });
    view = await render(<ListingScreen />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Take Express orders" }));
    const prices = within(screen.getByTestId("express-plan-prices"));
    expect(prices.getByText("Express plan orders need at least one plan price")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    expect(saveListing).not.toHaveBeenCalled();

    // One ink of a Whiteprint size is not enough: GRIDGO needs both.
    const label = (name: string) => `${name}, your price per sheet. Blank is not offered.`;
    await fireEvent.changeText(prices.getByLabelText(label("Whiteprint, 24×36 in, B&W")), "35");
    expect(prices.getByRole("alert")).toHaveTextContent(
      "Whiteprint 24×36 in: price both B&W and colour, or leave both blank.",
    );
    await fireEvent.changeText(prices.getByLabelText(label("Whiteprint, 24×36 in, Colour")), "55");
    await fireEvent.press(prices.getByRole("radio", { name: "Blue paper" }));
    await fireEvent.changeText(prices.getByLabelText(label("Blue ink on blue paper, A1")), "60");

    expect(prices.getByText("Offered: Whiteprint 1 size · Blue paper 1 size")).toBeTruthy();
    expect(prices.getByText(/Saving sends these prices to the GRIDGO Team for review/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(saveListing).toHaveBeenCalledWith(
      expect.objectContaining({ express: false }),
      expect.objectContaining({
        express: true,
        expressPricing: {
          plans: {
            whiteprint: { "24x36": { bw: 3500, colour: 5500 } },
            blue_paper: { a1: { blue: 6000 } },
          },
        },
      }),
    ));
  });

  it("does not offer Express on a blueprint listing priced by colour coverage", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        subcategoryCode: "blueprint_cad_plotting",
        pricingUnit: "per_page",
        pricedByColour: true,
        colourSupported: true,
        onTheBoard: true,
      }),
    });
    view = await render(<ListingScreen />);

    await screen.findByText("PRICE");
    expect(screen.queryByRole("switch", { name: "Take Express orders" })).toBeNull();
  });

  it("shows a rejected Express save next to the switch and keeps the choices available", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ subcategoryCode: "document_printing", pricingUnit: "per_page", onTheBoard: true }),
    });
    (saveListing as jest.Mock).mockResolvedValueOnce({
      status: "failed",
      message: "Express orders need at least one print layout",
    });
    view = await render(<ListingScreen />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Take Express orders" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save changes" }));

    const field = within(screen.getByTestId("express-field"));
    expect(field.getByRole("alert")).toBeTruthy();
    expect(field.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
  });

  /**
   * The captain's report: samples were added and one empty frame was drawn.
   * All of them go in the strip — a shop that added six and saw four believed
   * two had not saved.
   */
  it("shows every sample, with the first one named as the board photo", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        photos: [
          { fileId: "file_1", sortOrder: 0, altText: null },
          { fileId: "file_2", sortOrder: 1, altText: null },
          { fileId: "file_3", sortOrder: 2, altText: null },
        ],
      }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Board photo")).toBeTruthy();
    expect(screen.getByText("Sample 2")).toBeTruthy();
    expect(screen.getByText("Sample 3")).toBeTruthy();
    expect(screen.queryByText("No samples yet")).toBeNull();
  });

  /**
   * The captain's report: a price typed here and ₱0.00 on the preview.
   *
   * The preview reads GRIDGO's copy, so a price that never left the phone is
   * not on it. Every way out of this screen saves first.
   */
  it("saves a typed price before opening what clients see", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Your price"), "450");
    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1", version: 7 }),
        expect.objectContaining({ basePriceMinor: 45000 }),
      ),
    );
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/[id]/preview",
      params: { id: "sci_1" },
    });
  });

  it("marks print layouts, says clients must choose and that review applies, and saves the set", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ reviewStatus: "approved", hasApprovedVersion: true, basePriceMinor: 45000 }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("PRINT LAYOUTS")).toBeTruthy();
    expect(screen.getByText("With none marked, clients are not asked about layout.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Actual size, centred"));
    await fireEvent.press(screen.getByLabelText("Fit to paper"));

    expect(screen.getByText("Clients must choose one of these layouts before they can order this listing.")).toBeTruthy();
    expect(
      screen.getByText(
        "Saving sends this change to the GRIDGO Team for review. Until it is approved, clients keep the layouts they see now.",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1", version: 7 }),
        // Canonical order, whatever order they were ticked in.
        expect.objectContaining({ printLayouts: ["fit_to_paper", "actual_size_centered"] }),
      ),
    );
  });

  it("asks how long it takes and saves Days as a productionTime range", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("How long does this take?")).toBeTruthy();
    // No time anywhere: nothing is chosen until the shop picks.
    expect(screen.getByText("No production time yet, so clients cannot be offered a date. Pick one.")).toBeTruthy();
    await fireEvent.press(within(screen.getByLabelText("How long does this take?")).getByText("Days"));
    expect(screen.getByLabelText("Longest working days").props.accessibilityValue).toEqual({ text: "3 working days" });
    await fireEvent.press(screen.getByLabelText("Increase Longest working days"));
    expect(screen.getByLabelText("Longest working days").props.accessibilityValue).toEqual({ text: "4 working days" });
    expect(screen.queryByRole("switch", { name: "Express" })).toBeNull();

    // GRIDGO's own dates for the answer, once the shop stops tapping, in the dashboard's words.
    expect(await screen.findByText("Dates clients will see")).toBeTruthy();
    expect(
      await screen.findByText(
        "If a client orders now, the soonest it can be ready is Sat 24 Oct, 1:00 PM. Dates from Tue 27 Oct, 1:00 PM are Secured.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Tight")).toBeTruthy();
    expect(screen.getByText("Ready by Sat 24 Oct, 1:00 PM")).toBeTruthy();
    expect(screen.getByText("Not offered")).toBeTruthy();
    expect(screen.getByText("GRIDGO is closed on Sundays")).toBeTruthy();
    expect(loadProductionTimePreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "sci_1" }),
      { mode: "days", minDays: 1, maxDays: 4 },
    );

    await fireEvent.changeText(screen.getByLabelText("Your price"), "450");
    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        expect.objectContaining({ productionTime: { mode: "days", minDays: 1, maxDays: 4 } }),
      ),
    );
    const patch = (saveListing as jest.Mock).mock.calls.at(-1)?.[1];
    expect(patch).not.toHaveProperty("turnaroundMode");
    expect(patch).not.toHaveProperty("turnaroundDays");
    expect(patch).not.toHaveProperty("express");
  });

  it("asks for the dates again for a newer saved listing, and after a failure on Try again", async () => {
    const days = { mode: "days" as const, minDays: 2, maxDays: 3 };
    const rush = { id: "speed_1", label: "Rush", turnaround: { unit: "hours" as const, minutes: 240 }, priceMinor: 90_000, surchargeMinor: null };
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ version: 7, productionTime: days, speedTiers: [rush] }),
    });
    (loadProductionTimePreview as jest.Mock).mockResolvedValueOnce({
      status: "failed",
      message: "Cannot reach GRIDGO to show the dates clients will see. Check this device's connection, then try again.",
    });

    view = await render(<ListingScreen />);

    // A failed read keeps GRIDGO's reason and offers the same question again.
    expect(
      await screen.findByText(
        "Cannot reach GRIDGO to show the dates clients will see. Check this device's connection, then try again.",
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/^If a client orders now/)).toBeTruthy();
    expect(loadProductionTimePreview).toHaveBeenCalledTimes(2);

    // A faster option changed elsewhere: the newer version is asked about too.
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ version: 8, productionTime: days, speedTiers: [] }),
    });
    await act(async () => invalidate("catalog"));
    await waitFor(() => expect(loadProductionTimePreview).toHaveBeenCalledTimes(3));
    expect((loadProductionTimePreview as jest.Mock).mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ version: 8 }),
    );
  });

  it("says the dates use the saved faster price options while the shop's are not saved", async () => {
    const rush = { id: "speed_1", label: "Rush", turnaround: { unit: "hours" as const, minutes: 240 }, priceMinor: 90_000, surchargeMinor: null };
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ productionTime: { mode: "days", minDays: 2, maxDays: 3 }, speedTiers: [rush] }),
    });

    view = await render(<ListingScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
    const note = "These dates use your saved faster price options. Save to see your changes in them.";
    expect(screen.queryByText(note)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Remove Rush"));
    expect(screen.getByText(note)).toBeTruthy();
  });

  // Report 39853344: a job a shop finishes in an hour was promised a working day later.
  it("saves Same day as exact hours", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    await fireEvent.press(within(await screen.findByLabelText("How long does this take?")).getByText("Same day"));
    expect(screen.getByText("Ready in")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Increase Hours until ready"));
    expect(screen.getByLabelText("Hours until ready").props.accessibilityValue).toEqual({ text: "2½ hours" });
    await fireEvent.changeText(screen.getByLabelText("Your price"), "450");
    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        expect.objectContaining({ productionTime: { mode: "same_day", hours: 2.5 } }),
      ),
    );
  });

  it("leaves the production time out of a save that did not touch it", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ productionTime: { mode: "days", minDays: 1, maxDays: 2 } }),
    });

    view = await render(<ListingScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Your price"), "450");
    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() => expect(saveListing).toHaveBeenCalled());
    expect((saveListing as jest.Mock).mock.calls.at(-1)?.[1]).not.toHaveProperty("productionTime");
  });

  /**
   * "Before they order" is a sequence, so it is numbered and it can be moved.
   * The first step cannot go earlier and the last cannot go later, and those
   * arrows are drawn dimmed rather than dropped so the row never reflows.
   */
  it("numbers the steps a client reads first, and lets them be moved", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
    (loadPrepSteps as jest.Mock).mockResolvedValue({
      status: "ok",
      value: [
        { id: "cps_1", title: "Flatten your artwork", body: "", sortOrder: 0 },
        { id: "cps_2", title: "Outline your fonts", body: "", sortOrder: 1 },
      ],
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Flatten your artwork")).toBeTruthy();
    expect(screen.getByText("Outline your fonts")).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText("Move step 2, Outline your fonts, earlier"),
    );

    await waitFor(() =>
      expect(reorderPrepSteps).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        [
          expect.objectContaining({ id: "cps_2" }),
          expect.objectContaining({ id: "cps_1" }),
        ],
      ),
    );
  });

  /**
   * These routes are the newest thing on GRIDGO. A deployment without them
   * says so and offers to look again — it never grows a set of steps that
   * exist on one phone.
   */
  it("says plainly when GRIDGO has not opened the guide steps", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
    (loadPrepSteps as jest.Mock).mockResolvedValue({ status: "not_open_yet" });

    view = await render(<ListingScreen />);

    expect(await screen.findByText(/GRIDGO has not opened this section yet/)).toBeTruthy();
    expect(screen.getByText("Check again")).toBeTruthy();
    expect(screen.queryByLabelText("Add a step to Before they order")).toBeNull();
  });

  /**
   * The captain's report: `POST .../option-groups 400 expected_version_required`.
   * The listing goes to the API layer whole, so its version travels with it.
   */
  it("opens an add-on against the listing GRIDGO answered with", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });

    view = await render(<ListingScreen />);

    await fireEvent.press(await screen.findByLabelText("Add an add-on"));
    await fireEvent.changeText(screen.getByLabelText("Add-on name"), "Rush");
    await fireEvent.changeText(screen.getByLabelText("First choice"), "Ready in 24 hours");
    await fireEvent.changeText(
      screen.getByLabelText("What this choice adds to the price"),
      "200",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(addGroup).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1", version: 7 }),
        expect.objectContaining({
          name: "Rush",
          kind: "addon",
          required: false,
          firstOption: { label: "Ready in 24 hours", priceModifierMinor: 20000 },
        }),
      ),
    );
  });

  it("asks a tarpaulin listing for max printer width in feet before it can go up", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({
        description: "Printed on 13oz matte tarpaulin.",
        basePriceMinor: 45000,
        turnaroundMode: "override",
        turnaround: { unit: "days" as const, days: 1 },
        fileFormatMode: "override",
        formatCodes: ["pdf"],
        photos: [{ fileId: "file_1", sortOrder: 0, altText: null }],
        printerMaxWidthFeet: null,
      }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByLabelText("Max printer width in feet")).toBeTruthy();
    expect(screen.getByText(/5 ft printers/)).toBeTruthy();
    // The missing step stands in for the action; no yellow button that cannot be pressed.
    expect(screen.queryByRole("button", { name: "Put on the board" })).toBeNull();
    expect(
      within(screen.getByTestId("step-before-board")).getByText(
        "Set your max printer width in feet before it can go on the board.",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Increase Max printer width in feet"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Put on the board" }).props.accessibilityState).toEqual(
        expect.objectContaining({ disabled: false }),
      );
    });
    expect(screen.queryByTestId("step-before-board")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Put on the board" }));
    // Photo policies first: nothing goes up until the shop confirms.
    await waitFor(() => expect(useSheets.getState().photoPolicy?.request.moment).toBe("submit"));
    expect(saveListing).not.toHaveBeenCalled();
    await act(async () => settlePhotoPolicy("confirmed"));
    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        expect.objectContaining({ printerMaxWidthFeet: 1, active: true }),
      ),
    );
  });

  it("hides the printer cap on every other kind of work and clears it on save", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ printerMaxWidthFeet: 5 }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByLabelText("Max printer width in feet")).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Flyers" }));
    expect(screen.queryByLabelText("Max printer width in feet")).toBeNull();

    await fireEvent.press(screen.getByLabelText("See what clients see"));

    await waitFor(() =>
      expect(saveListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: "sci_1" }),
        expect.objectContaining({
          subcategoryCode: "flyers",
          printerMaxWidthFeet: null,
        }),
      ),
    );
  });

  it("lets a shop type AI and take a link instead of inventing a type", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: listingWith({ fileFormatMode: "override", formatCodes: ["pdf"] }),
    });

    view = await render(<ListingScreen />);

    await fireEvent.press(await screen.findByLabelText("Another type"));
    await fireEvent.changeText(screen.getByLabelText("Type of file they send"), "AI");
    await fireEvent(screen.getByLabelText("Type of file they send"), "submitEditing");

    expect(await screen.findByText(/GRIDGO can't take that file yet/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Use Any other https link"));
    expect(screen.getByLabelText("Accept a Any other https link link on this listing")).toBeTruthy();
  });
  it("saves an edited price using the version advanced by adding a prep step", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok", value: listingWith({ basePriceMinor: 10000 }),
    });
    view = await render(<ListingScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Your price"), "150");
    await fireEvent.press(screen.getByLabelText("Add a step to Before they order"));
    await fireEvent.changeText(screen.getByLabelText("Step title"), "Flatten your artwork");
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok", value: listingWith({ basePriceMinor: 10000, version: 8 }),
    });
    await fireEvent.press(screen.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(screen.queryByLabelText("Step title")).toBeNull());
    expect(addPrepStep).toHaveBeenCalledWith(
      expect.objectContaining({ version: 7 }),
      [],
      expect.objectContaining({ title: "Flatten your artwork" }),
    );
    expect(screen.getByLabelText("Your price").props.value).toBe("150");
    await fireEvent.press(screen.getByLabelText("See what clients see"));
    expect(saveListing).toHaveBeenCalledWith(
      expect.objectContaining({ version: 8 }),
      expect.objectContaining({ basePriceMinor: 15000 }),
    );
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/[id]/preview", params: { id: "sci_1" },
    });
  });

  it("adopts a remote price while clean without saving the previous price", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith({ basePriceMinor: 10000 }) });
    view = await render(<ListingScreen />);
    await screen.findByLabelText("Your price");
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith({ basePriceMinor: 20000, version: 8 }) });
    const { invalidate } = jest.requireActual("@/lib/live");
    await act(async () => { invalidate("catalog"); });
    await waitFor(() => expect(screen.getByLabelText("Your price").props.value).toBe("200.00"));
    await fireEvent.press(screen.getByLabelText("See what clients see"));
    expect(saveListing).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalled();
  });

  it("keeps an edit and its original version when a live request finishes", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith({ basePriceMinor: 10000 }) });
    view = await render(<ListingScreen />);
    await screen.findByLabelText("Your price");
    let receive!: (value: { status: "ok"; value: Listing }) => void;
    (loadListing as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { receive = resolve; }));
    const { invalidate } = jest.requireActual("@/lib/live");
    await act(async () => { invalidate("catalog"); });
    await waitFor(() => expect(loadListing).toHaveBeenCalledTimes(2));
    await fireEvent.changeText(screen.getByLabelText("Your price"), "150");
    await act(async () => { receive({ status: "ok", value: listingWith({ basePriceMinor: 20000, version: 8 }) }); });
    expect(screen.getByLabelText("Your price").props.value).toBe("150");
    await fireEvent.press(screen.getByLabelText("See what clients see"));
    expect(saveListing).toHaveBeenCalledWith(expect.objectContaining({ version: 7 }), expect.objectContaining({ basePriceMinor: 15000 }));
  });

  describe("Sample available", () => {
    it("offers a paid sample with its price, saved live without review", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ basePriceMinor: 45000, sampleAvailable: false, samplePriceMinor: null }),
      });
      view = await render(<ListingScreen />);

      expect(await screen.findByText("PAID SAMPLE")).toBeTruthy();
      expect(screen.getByText("Goes live as soon as you save. Operations does not review it.")).toBeTruthy();
      expect(screen.queryByLabelText("Your price for one sample")).toBeNull();

      await fireEvent.press(screen.getByRole("switch", { name: "Sample available" }));
      expect(screen.getByRole("switch", { name: "Sample available" }).props.accessibilityState).toEqual(
        expect.objectContaining({ checked: true }),
      );
      // The hold comes from GRIDGO's settings, not a number written here.
      expect(await screen.findByText(/for 10 days after it arrives/)).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText("Your price for one sample"), "120");
      await fireEvent.press(screen.getByLabelText("See what clients see"));

      await waitFor(() =>
        expect(saveListing).toHaveBeenCalledWith(
          expect.objectContaining({ id: "sci_1" }),
          expect.objectContaining({ sampleAvailable: true, samplePriceMinor: 12000 }),
        ),
      );
    });

    it("holds an offer without a price, and names what is missing", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ basePriceMinor: 45000, sampleAvailable: false, samplePriceMinor: null }),
      });
      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("switch", { name: "Sample available" }));
      // The next step is said at the field itself, before any save.
      expect(screen.getByText("Set a price for one sample before offering it.")).toBeTruthy();
      await fireEvent.press(screen.getByLabelText("See what clients see"));

      // The refused save says it again where the editor reports a failed save.
      expect(await screen.findAllByText("Set a price for one sample before offering it.")).toHaveLength(2);
      expect(saveListing).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();

      await fireEvent.changeText(screen.getByLabelText("Your price for one sample"), "0");
      expect(screen.getAllByText("Set a price for one sample before offering it.").length).toBeGreaterThan(0);
    });

    it("says a colour-priced listing cannot offer one, instead of a switch", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({
          pricingUnit: "per_page",
          colourSupported: true,
          pricedByColour: true,
          sampleAvailable: false,
          samplePriceMinor: null,
        }),
      });
      view = await render(<ListingScreen />);

      expect(await screen.findByText("Listings priced by colour cannot offer a sample.")).toBeTruthy();
      expect(screen.queryByRole("switch", { name: "Sample available" })).toBeNull();
    });

    it("draws nothing for a GRIDGO without Sample First", async () => {
      (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
      view = await render(<ListingScreen />);

      expect(await screen.findByText("PRICE")).toBeTruthy();
      expect(screen.queryByText("PAID SAMPLE")).toBeNull();
    });
  });

});

/** A finished listing: everything review asks for, including a required spec. */
function finishedListing(overrides: Partial<Listing> = {}): Listing {
  return listingWith({
    subcategoryCode: "flyers",
    basePriceMinor: 40000,
    fileFormatMode: "override",
    formatCodes: ["pdf"],
    photos: [{ fileId: "file_1", sortOrder: 0, altText: null, downloadUrl: null, downloadUrlExpiresAt: null }],
    groups: [
      {
        id: "grp_1",
        name: "Size",
        kind: "spec",
        required: true,
        helpText: null,
        sortOrder: 0,
        version: 1,
        options: [
          { id: "opt_1", label: "A5", priceModifierMinor: 0, priceMultiplierBps: null, active: true, sortOrder: 0 },
        ],
      },
    ],
    reviewStatus: "pending",
    reviewReason: null,
    reviewedAt: null,
    hasApprovedVersion: false,
    ...overrides,
  });
}

describe("the listing editor under review and take-down", () => {
  let view: Awaited<ReturnType<typeof render>> | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    // The photo policies were already confirmed for this listing.
    usePhotoPolicy.setState({ confirmed: ["sci_1"] });
    useSheets.setState({ photoPolicy: null });
    (loadPrepSteps as jest.Mock).mockResolvedValue({ status: "ok", value: [] });
    useSession.setState({
      user: {
        id: "u1",
        email: "shop@example.com",
        name: "Ben",
        role: "supplier",
        supplierName: "PrintRight",
        verificationStatus: "approved",
      },
      loading: false,
      error: null,
      authSource: "clerk",
      identity: { kind: "supplier" },
    });
  });

  afterEach(async () => {
    await view?.unmount();
    view = undefined;
  });

  it("shows a take-down as Taken down by GRIDGO, with the reason and when, and no way back up", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: finishedListing({
        hasApprovedVersion: true,
        reviewStatus: "approved",
        suspendReason: "The sample carries a shop logo",
        suspendedAt: "2026-10-05T13:55:00.000Z",
      }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Taken down by GRIDGO")).toBeTruthy();
    expect(screen.getByText("The sample carries a shop logo")).toBeTruthy();
    expect(screen.getByText(/^Taken down Oct 5, 2026/)).toBeTruthy();
    expect(screen.queryByText("Hidden by you")).toBeNull();
    expect(screen.queryByRole("button", { name: "Put on the board" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });

  it("submits a sent-back listing again, putting it up in the same save", async () => {
    const sentBack = finishedListing({
      reviewStatus: "needs_revision",
      reviewReason: "Show the flyer without your logo",
      reviewedAt: "2026-10-05T02:00:00.000Z",
    });
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: sentBack });
    (saveListing as jest.Mock).mockResolvedValue({ status: "ok", value: { ...sentBack, onTheBoard: true } });
    (submitForReview as jest.Mock).mockResolvedValue({
      status: "ok",
      value: { ...sentBack, onTheBoard: true, reviewStatus: "pending", reviewReason: null },
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Needs changes")).toBeTruthy();
    expect(screen.getByText("What Operations asked for")).toBeTruthy();
    expect(screen.getByText("Show the flyer without your logo")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Submit for review" }));

    await waitFor(() => expect(submitForReview).toHaveBeenCalled());
    expect(saveListing).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sci_1" }),
      expect.objectContaining({ active: true }),
    );
    expect(await screen.findByText(/^Sent to Operations for review/)).toBeTruthy();
  });

  it("names the missing spec instead of offering a submission that would be refused", async () => {
    (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: finishedListing({ groups: [] }) });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Not ready yet")).toBeTruthy();
    const submit = screen.getByRole("button", { name: "Submit for review" });
    expect(submit.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  });

  it("reads Pending review once a new listing is with Operations, and only saves", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: finishedListing({ onTheBoard: true }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Pending review")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
    // Nothing to save is said, not drawn as a button that cannot be pressed.
    expect(screen.getByText("All changes saved")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Saved" })).toBeNull();
    expect(screen.queryByLabelText("Loading this listing")).toBeNull();
  });

  it("keeps an approved listing Live while its edits wait for review", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: finishedListing({ onTheBoard: true, hasApprovedVersion: true, reviewStatus: "pending" }),
    });

    view = await render(<ListingScreen />);

    expect(await screen.findByText("Live")).toBeTruthy();
    expect(screen.getByText("Pending review")).toBeTruthy();
    expect(screen.getByText(/Clients see the approved version until then/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take it off the board" })).toBeTruthy();
  });

  it("keeps Take it off the board away from Save, and asks before it does anything", async () => {
    (loadListing as jest.Mock).mockResolvedValue({
      status: "ok",
      value: finishedListing({ onTheBoard: true, hasApprovedVersion: true, reviewStatus: "approved" }),
    });

    view = await render(<ListingScreen />);

    const takeOff = await screen.findByRole("button", { name: "Take it off the board" });
    expect(screen.getByText("All changes saved")).toBeTruthy();
    // It sits with Remove at the end of the form, not in the foot beside Save.
    const labels = screen
      .getAllByRole("button")
      .map((b) => within(b).queryAllByText(/./).map((t) => t.props.children).join(" "));
    const takeOffAt = labels.indexOf("Take it off the board");
    const removeAt = labels.indexOf("Remove this listing");
    expect(takeOffAt).toBeGreaterThan(-1);
    expect(removeAt).toBe(takeOffAt + 1);

    await fireEvent.press(takeOff);
    await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
    expect(useSheets.getState().confirm?.request).toEqual(
      expect.objectContaining({ confirmLabel: "Take it off", destructive: true }),
    );
    expect(saveListing).not.toHaveBeenCalled();
    await act(async () => settleConfirm(false));
    expect(saveListing).not.toHaveBeenCalled();
  });

  describe("Check your production time", () => {
    const flagged = (reason: string, productionTime: Listing["productionTime"]) =>
      listingWith({ productionTime, productionTimeReview: { required: true, reasons: [reason] } });

    it("asks the shop to confirm an older 1-working-day time, and Keep 1 working day saves it", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: flagged("legacy_one_working_day", { mode: "days", minDays: 1, maxDays: 1 }),
      });

      view = await render(<ListingScreen />);

      // Once at the top, with the way to it, and once over the question.
      expect(await screen.findAllByText("Check your production time")).toHaveLength(2);
      expect(screen.getByRole("button", { name: "Check production time" })).toBeTruthy();
      expect(
        screen.getByText(
          "This listing has an older 1-working-day setting. Confirm it, or set the time it really takes.",
        ),
      ).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Keep 1 working day" }));

      // Saves the held time on its own, nothing else.
      await waitFor(() =>
        expect(saveListing).toHaveBeenCalledWith(expect.objectContaining({ id: "sci_1" }), {
          productionTime: { mode: "days", minDays: 1, maxDays: 1 },
        }),
      );
    });

    it("says to save instead once the shop has changed the time", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: flagged("legacy_one_working_day", { mode: "days", minDays: 1, maxDays: 1 }),
      });

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByLabelText("Increase Longest working days"));
      expect(screen.queryByRole("button", { name: "Keep 1 working day" })).toBeNull();
      expect(screen.getByText(/Save to confirm it/)).toBeTruthy();
    });

    it("asks a former Express listing for its hours, with nothing to keep", async () => {
      (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: flagged("express_missing_hours", null) });

      view = await render(<ListingScreen />);

      expect(await screen.findAllByText("Check your production time")).toHaveLength(2);
      expect(
        screen.getByText(
          "This was an Express listing with no production time. Express is now Same day: say how many hours it takes.",
        ),
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Keep / })).toBeNull();
      expect(screen.getByText("No production time yet, so clients cannot be offered a date. Pick one.")).toBeTruthy();
    });

    it("keeps exact hours of a working day or more, previews them and lets the shop keep them", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: flagged("legacy_one_working_day", { mode: "same_day", minutes: 720 }),
      });
      (loadProductionTimePreview as jest.Mock).mockResolvedValue({ status: "ok", value: preview });

      view = await render(<ListingScreen />);

      expect(await screen.findByText("How long does this take?")).toBeTruthy();
      expect(screen.getByLabelText("Hours until ready").props.accessibilityValue).toEqual({ text: "12 hours" });
      expect(
        screen.getByText(
          "This is one working day of open hours or more. GRIDGO keeps it exactly, so the work is ready on a later working day; the dates below show when.",
        ),
      ).toBeTruthy();
      expect(screen.queryByText("Fix the time above to see the dates.")).toBeNull();
      await waitFor(() =>
        expect(loadProductionTimePreview).toHaveBeenCalledWith(expect.objectContaining({ id: "sci_1" }), {
          mode: "same_day",
          minutes: 720,
        }),
      );

      await fireEvent.press(screen.getByRole("button", { name: "Keep Same day, ready in 12 hours" }));
      await waitFor(() =>
        expect(saveListing).toHaveBeenCalledWith(expect.objectContaining({ id: "sci_1" }), {
          productionTime: { mode: "same_day", hours: 12 },
        }),
      );
    });

    it("shows an older range that mixes hours and working days as it is, until the shop picks", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({
          productionTime: null,
          turnaroundMode: "override",
          minimumTurnaround: { unit: "hours", minutes: 120 },
          turnaround: { unit: "days", days: 2 },
        }),
      });
      (loadProductionTimePreview as jest.Mock).mockResolvedValue({ status: "ok", value: preview });

      view = await render(<ListingScreen />);

      expect(await screen.findByText("Now: Ready in 2 hours to 2 working days")).toBeTruthy();
      expect(
        screen.getByText(
          "This older setting mixes hours and working days, so it fits neither answer. It still sets the dates clients are offered. Choosing an answer changes them from now on; orders already placed keep their dates.",
        ),
      ).toBeTruthy();
      expect(screen.queryByText("No production time yet, so clients cannot be offered a date. Pick one.")).toBeNull();
      expect(screen.queryByText("Dates clients will see")).toBeNull();
      expect(loadProductionTimePreview).not.toHaveBeenCalled();

      // An unrelated save leaves it alone.
      await fireEvent.changeText(screen.getByLabelText("Your price"), "450");
      await fireEvent.press(screen.getByLabelText("See what clients see"));
      await waitFor(() => expect(saveListing).toHaveBeenCalled());
      expect((saveListing as jest.Mock).mock.calls.at(-1)?.[1]).not.toHaveProperty("productionTime");
    });

    it("shows nothing on a listing GRIDGO did not flag", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ productionTime: { mode: "same_day", minutes: 120 } }),
      });

      view = await render(<ListingScreen />);

      expect(await screen.findByText("How long does this take?")).toBeTruthy();
      expect(screen.queryByText("Check your production time")).toBeNull();
      expect(screen.getByLabelText("Hours until ready").props.accessibilityValue).toEqual({ text: "2 hours" });
    });
  });

  describe("More options", () => {
    it("keeps the faster price tiers under More options", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({
          productionTime: { mode: "days", minDays: 2, maxDays: 3 },
          speedTiers: [
            { id: "speed_1", label: "Rush", turnaround: { unit: "hours", minutes: 240 }, priceMinor: 90000, surchargeMinor: null },
          ],
        }),
      });

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      expect(screen.getByText("Faster price options")).toBeTruthy();
      expect(screen.getByText("Rush")).toBeTruthy();
    });

    it("asks before using this time for all listings, then applies it", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ productionTime: { mode: "same_day", minutes: 120 } }),
      });
      (applyProductionTimeToAll as jest.Mock).mockResolvedValue({ status: "ok", value: 8 });

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      expect(useSheets.getState().confirm?.request).toEqual(
        expect.objectContaining({
          question: "Use Same day, ready in 2 hours for all your listings?",
          confirmLabel: "Use for all",
          cancelLabel: "Cancel",
        }),
      );
      expect(applyProductionTimeToAll).not.toHaveBeenCalled();
      await act(async () => settleConfirm(true));

      await waitFor(() => expect(applyProductionTimeToAll).toHaveBeenCalledWith({ mode: "same_day", minutes: 120 }));
      expect(await screen.findByText("Done. All 8 listings take Same day, ready in 2 hours now.")).toBeTruthy();
    });

    it("keeps an edit made while it applies, and sends it on the new version without the old time", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ productionTime: { mode: "days", minDays: 2, maxDays: 3 } }),
      });
      let finish: (value: unknown) => void = () => undefined;
      (applyProductionTimeToAll as jest.Mock).mockReturnValue(new Promise((resolve) => (finish = resolve)));

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      await act(async () => settleConfirm(true));
      await waitFor(() => expect(applyProductionTimeToAll).toHaveBeenCalled());

      // The shop types a price while GRIDGO is still applying.
      await fireEvent.changeText(screen.getByLabelText("Your price"), "450");
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 8, productionTime: { mode: "days", minDays: 2, maxDays: 3 } }),
      });
      await act(async () => finish({ status: "ok", value: 8 }));
      expect(await screen.findByText("Done. All 8 listings take 2 to 3 working days now.")).toBeTruthy();
      expect(screen.getByLabelText("Your price").props.value).toBe("450");
      expect(saveListing).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByLabelText("See what clients see"));
      await waitFor(() =>
        expect(saveListing).toHaveBeenCalledWith(
          expect.objectContaining({ version: 8 }),
          expect.objectContaining({ basePriceMinor: 45000 }),
        ),
      );
      expect((saveListing as jest.Mock).mock.calls.at(-1)?.[1]).not.toHaveProperty("productionTime");
    });

    it("never sends an older price under the newer version Use for all leaves behind", async () => {
      const days = { mode: "days" as const, minDays: 2, maxDays: 3 };
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 7, basePriceMinor: 10_000, productionTime: days }),
      });
      let finish: (value: unknown) => void = () => undefined;
      (applyProductionTimeToAll as jest.Mock).mockReturnValue(new Promise((resolve) => (finish = resolve)));

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      await act(async () => settleConfirm(true));
      await waitFor(() => expect(applyProductionTimeToAll).toHaveBeenCalled());

      // Only the name is changed here; another device moves the price meanwhile.
      await fireEvent.changeText(screen.getByLabelText("Listing name"), "Tarpaulin, 15oz");
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 8, basePriceMinor: 20_000, productionTime: days }),
      });
      await act(async () => finish({ status: "ok", value: 8 }));
      expect(await screen.findByText("Done. All 8 listings take 2 to 3 working days now.")).toBeTruthy();
      expect(screen.getByLabelText("Your price").props.value).toBe("200.00");

      await fireEvent.press(screen.getByLabelText("See what clients see"));
      await waitFor(() => expect(saveListing).toHaveBeenCalled());
      const [base, patch] = (saveListing as jest.Mock).mock.calls.at(-1) ?? [];
      expect(base).toEqual(expect.objectContaining({ version: 8 }));
      expect(patch).toEqual(expect.objectContaining({ name: "Tarpaulin, 15oz", basePriceMinor: 20_000 }));
    });

    it("never takes a live refresh during Use for all as the shop's own edit", async () => {
      const days = { mode: "days" as const, minDays: 2, maxDays: 3 };
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 3, basePriceMinor: 40_000, productionTime: days }),
      });
      let finish: (value: unknown) => void = () => undefined;
      (applyProductionTimeToAll as jest.Mock).mockReturnValue(new Promise((resolve) => (finish = resolve)));

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      await act(async () => settleConfirm(true));
      await waitFor(() => expect(applyProductionTimeToAll).toHaveBeenCalled());

      // Another device sets ₱450; the live refresh lands on a clean screen.
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 4, basePriceMinor: 45_000, productionTime: days }),
      });
      await act(async () => invalidate("catalog"));
      await waitFor(() => expect(screen.getByLabelText("Your price").props.value).toBe("450.00"));

      // The shop edits the name only; GRIDGO ends at ₱500 after the bulk change.
      await fireEvent.changeText(screen.getByLabelText("Listing name"), "Tarpaulin, 15oz");
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 6, basePriceMinor: 50_000, productionTime: days }),
      });
      await act(async () => finish({ status: "ok", value: 8 }));
      expect(await screen.findByText("Done. All 8 listings take 2 to 3 working days now.")).toBeTruthy();
      expect(screen.getByLabelText("Your price").props.value).toBe("500.00");
      // Nothing is saved behind the shop's back.
      expect(saveListing).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByLabelText("See what clients see"));
      await waitFor(() => expect(saveListing).toHaveBeenCalled());
      const [base, patch] = (saveListing as jest.Mock).mock.calls.at(-1) ?? [];
      expect(base).toEqual(expect.objectContaining({ version: 6 }));
      expect(patch).toEqual(expect.objectContaining({ name: "Tarpaulin, 15oz", basePriceMinor: 50_000 }));
    });

    it("reads again when a refresh that overtook the read after Use for all is held", async () => {
      const days = { mode: "days" as const, minDays: 2, maxDays: 3 };
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ version: 7, basePriceMinor: 10_000, productionTime: days }),
      });
      let finish: (value: unknown) => void = () => undefined;
      (applyProductionTimeToAll as jest.Mock).mockReturnValue(new Promise((resolve) => (finish = resolve)));

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      await act(async () => settleConfirm(true));
      await waitFor(() => expect(applyProductionTimeToAll).toHaveBeenCalled());

      // The read after Use for all, then a live refresh, both held open.
      const fresh = { status: "ok", value: listingWith({ version: 8, basePriceMinor: 20_000, productionTime: days }) };
      let afterApply: (value: unknown) => void = () => undefined;
      let live: (value: unknown) => void = () => undefined;
      (loadListing as jest.Mock)
        .mockReturnValueOnce(new Promise((resolve) => (afterApply = resolve)))
        .mockReturnValueOnce(new Promise((resolve) => (live = resolve)))
        .mockResolvedValue(fresh);
      const before = (loadListing as jest.Mock).mock.calls.length;
      await act(async () => finish({ status: "ok", value: 8 }));
      await waitFor(() => expect(loadListing).toHaveBeenCalledTimes(before + 1));
      await act(async () => invalidate("catalog"));
      await waitFor(() => expect(loadListing).toHaveBeenCalledTimes(before + 2));

      // The shop starts typing before either lands: the refresh is held, so it reads again.
      await fireEvent.changeText(screen.getByLabelText("Listing name"), "Tarpaulin, 15oz");
      await act(async () => afterApply(fresh));
      await act(async () => live(fresh));
      await waitFor(() => expect(loadListing).toHaveBeenCalledTimes(before + 3));
      await waitFor(() => expect(screen.getByLabelText("Your price").props.value).toBe("200.00"));

      await fireEvent.press(screen.getByLabelText("See what clients see"));
      await waitFor(() => expect(saveListing).toHaveBeenCalled());
      const [base, patch] = (saveListing as jest.Mock).mock.calls.at(-1) ?? [];
      expect(base).toEqual(expect.objectContaining({ version: 8 }));
      expect(patch).toEqual(expect.objectContaining({ name: "Tarpaulin, 15oz", basePriceMinor: 20_000 }));
    });

    it("names how many listings it will change when GRIDGO says", async () => {
      (loadListing as jest.Mock).mockResolvedValue({
        status: "ok",
        value: listingWith({ productionTime: { mode: "days", minDays: 1, maxDays: 3 } }),
      });
      (loadListingCount as jest.Mock).mockResolvedValue(12);

      view = await render(<ListingScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: /More options/ }));
      await waitFor(() => expect(loadListingCount).toHaveBeenCalled());
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      expect(useSheets.getState().confirm?.request.consequence).toBe(
        "All 12 of your listings, hidden ones and drafts included, will take this production time. New orders get dates from it straight away. Orders already placed keep their dates, and your prices and faster options do not change.",
      );
      await act(async () => settleConfirm(false));
      expect(applyProductionTimeToAll).not.toHaveBeenCalled();
    });

    it("says so when the listing cannot be refreshed, instead of showing the old one as current", async () => {
      (loadListing as jest.Mock).mockResolvedValue({ status: "ok", value: listingWith() });
      (applyProductionTimeToAll as jest.Mock).mockResolvedValue({ status: "ok", value: 8 });

      view = await render(<ListingScreen />);

      await fireEvent.press(within(await screen.findByLabelText("How long does this take?")).getByText("Days"));
      (loadListing as jest.Mock).mockResolvedValue({ status: "failed", message: "Check this phone's connection." });
      await fireEvent.press(screen.getByRole("button", { name: /More options/ }));
      await fireEvent.press(screen.getByRole("button", { name: "Use for all my listings" }));
      await waitFor(() => expect(useSheets.getState().confirm).not.toBeNull());
      await act(async () => settleConfirm(true));

      expect(
        await screen.findByText(
          "This listing could not be refreshed, so what you see may be out of date. Check this phone's connection.",
        ),
      ).toBeTruthy();
    });
  });
});
