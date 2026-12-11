import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: "item_1" }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getCatalogItem: jest.fn(),
  updateCatalogItem: jest.fn(),
  deleteCatalogItem: jest.fn(),
  getSupplierReadiness: jest.fn(),
  listMyCatalogServices: jest.fn(),
}));

jest.mock("@/store/sheets", () => ({
  ...jest.requireActual("@/store/sheets"),
  askConfirm: jest.fn(),
  askPhotoPolicy: jest.fn(),
}));

import ProductActionsSheet from "@/app/product-actions";
import {
  deleteCatalogItem,
  getCatalogItem,
  getSupplierReadiness,
  listMyCatalogServices,
  updateCatalogItem,
} from "@/lib/api";
import { useSession } from "@/store/session";
import { askConfirm, askPhotoPolicy } from "@/store/sheets";
import { ensurePhotoPolicy, usePhotoPolicy } from "@/store/photoPolicy";

/** An approved, complete listing on the board, as GRIDGO sends it. */
function item(overrides: Record<string, unknown> = {}) {
  return {
    id: "item_1",
    version: 3,
    supplierServiceId: "svc_1",
    name: "A3 prints",
    basePriceMinor: 1000,
    pricingUnit: "per_page",
    subcategoryCode: "flyers",
    fileFormatMode: "override",
    formatCodes: ["pdf"],
    active: true,
    reviewStatus: "approved",
    hasApprovedVersion: true,
    photos: [{ id: "ph_1", fileId: "file_1" }],
    ...overrides,
  };
}

describe("a product's quick actions", () => {
  let view: Awaited<ReturnType<typeof render>> | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    (getCatalogItem as jest.Mock).mockResolvedValue(item());
    // No `operational`: the phone's own standing, as on an older GRIDGO.
    (getSupplierReadiness as jest.Mock).mockResolvedValue({});
    (listMyCatalogServices as jest.Mock).mockResolvedValue({
      services: [{ id: "svc_1", categoryCode: "marketing_collateral", state: "live" }],
    });
    useSession.setState({ user: { id: "u1", role: "supplier", verificationStatus: "approved" } as never });
  });

  afterEach(async () => {
    await view?.unmount();
    view = undefined;
    useSession.setState({ user: null });
  });

  it("says Live under the switch for a product clients can order", async () => {
    view = await render(<ProductActionsSheet />);

    await screen.findByRole("switch", { name: "Show to clients" });
    expect(await screen.findByText("Live. Hiding is instant. Your prices are kept.")).toBeTruthy();
  });

  it("names no standing under the switch when the product's category line could not be read", async () => {
    (listMyCatalogServices as jest.Mock).mockRejectedValue(new Error("offline"));
    view = await render(<ProductActionsSheet />);

    await screen.findByRole("switch", { name: "Show to clients" });
    await waitFor(() => expect(listMyCatalogServices).toHaveBeenCalled());
    expect(screen.queryByText(/^On, /)).toBeNull();
    expect(screen.queryByText(/^Live\./)).toBeNull();
  });

  // Production switch-on, 11 Dec 2026: an Add products listing just saved,
  // with no sample photo and waiting for its first check, read "Live".
  it("never calls a product Live that is on but not ready yet", async () => {
    (getCatalogItem as jest.Mock).mockResolvedValue(
      item({
        name: "Business cards",
        reviewStatus: "pending",
        hasApprovedVersion: false,
        photos: [],
        template: { templateId: "tpl_cards", managed: true, shopConfirmed: true, readyTime: "next_day" },
      }),
    );
    view = await render(<ProductActionsSheet />);

    const toggle = await screen.findByRole("switch", { name: "Show to clients" });
    expect(toggle.props.accessibilityState?.checked ?? toggle.props.value).toBe(true);
    expect(await screen.findByText(/^On, not ready yet\. Add at least one sample photo/)).toBeTruthy();
    expect(screen.queryByText(/^Live\./)).toBeNull();
  });

  it("takes GRIDGO's word for a product that is on and still being checked", async () => {
    (getSupplierReadiness as jest.Mock).mockResolvedValue({
      operational: {
        ready: false,
        missing: [],
        listings: [
          {
            catalogItemId: "item_1",
            ready: false,
            missing: [{ code: "photo", message: "Attach at least one fully uploaded listing photo." }],
          },
        ],
      },
    });
    view = await render(<ProductActionsSheet />);

    expect(await screen.findByText("On, not ready yet. Attach at least one fully uploaded listing photo.")).toBeTruthy();
    expect(screen.queryByText(/^Live\./)).toBeNull();
  });

  it("hides it from clients, keeps its prices, and offers Undo", async () => {
    (updateCatalogItem as jest.Mock)
      .mockResolvedValueOnce(item({ active: false, version: 4 }))
      .mockResolvedValueOnce(item({ active: true, version: 5 }));
    view = await render(<ProductActionsSheet />);

    // One fixed question, so "Off" can only mean clients cannot see it.
    await fireEvent.press(await screen.findByRole("switch", { name: "Show to clients" }));

    expect(updateCatalogItem).toHaveBeenCalledWith("item_1", 3, { active: false });
    expect(await screen.findByText(/Your prices and ready time are kept/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Undo, show it to clients again"));
    expect(updateCatalogItem).toHaveBeenLastCalledWith("item_1", 4, { active: true });
    expect(await screen.findByText("Live again. Clients can order it.")).toBeTruthy();
  });

  it("shows a hidden approved product again without asking the photo rules again", async () => {
    // Showing it again is no new submission: GRIDGO already approved its photos.
    (getCatalogItem as jest.Mock).mockResolvedValue(item({ active: false, photos: [{ id: "ph_1", fileId: "file_1" }] }));
    (updateCatalogItem as jest.Mock).mockResolvedValueOnce(item({ active: true, version: 4 }));
    view = await render(<ProductActionsSheet />);

    const toggle = await screen.findByRole("switch", { name: "Show to clients" });
    expect(screen.getByText(/^Hidden\./)).toBeTruthy();
    await fireEvent.press(toggle);

    expect(askPhotoPolicy).not.toHaveBeenCalled();
    expect(updateCatalogItem).toHaveBeenCalledWith("item_1", 3, { active: true });
    expect(await screen.findByText("Live again. Clients can order it.")).toBeTruthy();
  });

  it("ends the photo submission when it shows again, so the next photo visit asks the rules", async () => {
    const hidden = item({ active: false, photos: [{ id: "ph_1", fileId: "file_1" }] });
    (askPhotoPolicy as jest.Mock).mockResolvedValue("confirmed");
    usePhotoPolicy.setState({ confirmed: [] });
    // A photo replaced while it was hidden: the rules were heard for that edit.
    await ensurePhotoPolicy(hidden as never, "photos");
    expect(askPhotoPolicy).toHaveBeenCalledTimes(1);

    (getCatalogItem as jest.Mock).mockResolvedValue(hidden);
    (updateCatalogItem as jest.Mock).mockResolvedValueOnce(item({ active: true, version: 4 }));
    view = await render(<ProductActionsSheet />);
    await fireEvent.press(await screen.findByRole("switch", { name: "Show to clients" }));
    expect(await screen.findByText("Live again. Clients can order it.")).toBeTruthy();
    // Showing it asked nothing...
    expect(askPhotoPolicy).toHaveBeenCalledTimes(1);

    // ...and the next visit to its photos, now live, asks again.
    await ensurePhotoPolicy(item({ photos: [{ id: "ph_1", fileId: "file_1" }] }) as never, "photos");
    expect(askPhotoPolicy).toHaveBeenCalledTimes(2);
  });

  it("asks before removing, and removes nothing when the shop keeps it", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(false);
    view = await render(<ProductActionsSheet />);

    await fireEvent.press(await screen.findByText("Remove product"));

    expect(askConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "Remove “A3 prints” from your shop?",
        consequence: expect.stringMatching(/Open orders for it still get finished/),
        destructive: true,
      }),
    );
    expect(deleteCatalogItem).not.toHaveBeenCalled();
  });

  it("removes it after the shop confirms, and says a kept one is archived", async () => {
    (askConfirm as jest.Mock).mockResolvedValue(true);
    (deleteCatalogItem as jest.Mock).mockResolvedValue(item({ active: false }));
    view = await render(<ProductActionsSheet />);

    await fireEvent.press(await screen.findByText("Remove product"));

    expect(deleteCatalogItem).toHaveBeenCalledWith("item_1", 3);
    expect(await screen.findByText(/Kept for a job already ordered/)).toBeTruthy();
    expect(screen.queryByText("Remove product")).toBeNull();
  });

  it("offers no switch for a listing GRIDGO took down", async () => {
    (getCatalogItem as jest.Mock).mockResolvedValue(item({ suspendReason: "Wrong photos" }));
    view = await render(<ProductActionsSheet />);

    expect(await screen.findByText(/Only GRIDGO can put it back/)).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Show to clients" })).toBeNull();
  });

  it("reloads a product another phone changed, and removes only after a fresh confirm", async () => {
    const { ApiError } = jest.requireActual("@/lib/api");
    (askConfirm as jest.Mock).mockResolvedValue(true);
    (getCatalogItem as jest.Mock).mockResolvedValueOnce(item()).mockResolvedValue(item({ version: 4 }));
    (deleteCatalogItem as jest.Mock)
      .mockRejectedValueOnce(new ApiError(409, { error: "catalog_item_stale" }))
      .mockResolvedValueOnce(null);
    view = await render(<ProductActionsSheet />);

    await fireEvent.press(await screen.findByText("Remove product"));

    expect(deleteCatalogItem).toHaveBeenCalledTimes(1);
    expect(getCatalogItem).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/changed on another screen or phone/)).toBeTruthy();

    await fireEvent.press(screen.getByText("Remove product"));
    expect(askConfirm).toHaveBeenCalledTimes(2);
    expect(deleteCatalogItem).toHaveBeenLastCalledWith("item_1", 4);
    expect(await screen.findByText("Removed from your shop.")).toBeTruthy();
  });
});

