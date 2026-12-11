import { render, screen } from "@testing-library/react-native";

import { ListingCard } from "@/components/ListingCard";
import { ListingRow } from "@/components/ListingRow";
import type { Listing } from "@/lib/listings";

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getDownloadUrl: jest.fn(async () => {
    throw new Error("no storage on the bench");
  }),
}));

const listing: Listing = {
  id: "item_1",
  serviceLineId: "svc_1",
  subcategoryCode: "tarpaulins_outdoor_banners",
  name: "Tarpaulin, 13oz",
  description: "",
  basePriceMinor: 45000,
  pricingUnit: "per_unit",
  packageQty: null,
  measureUnit: null,
  minimumWidthMilli: null,
  minimumHeightMilli: null,
  minimumLengthMilli: null,
  printerMaxWidthFeet: 5,
  printLayouts: [],
  minimumOrderQuantity: null,
  priceTiers: [],
  speedTiers: [],
  turnaroundMode: "override",
  turnaround: { unit: "days" as const, days: 1 },
  fileFormatMode: "override",
  formatCodes: ["pdf"],
  onTheBoard: true,
  sortOrder: 0,
  photos: [{ fileId: "file_1", sortOrder: 0, altText: null }],
  groups: [],
  blockers: [],
  version: 1,
  updatedAt: null,
};

describe("listing standing chips", () => {
  it("draws Live on a tile GRIDGO has accepted onto the board, even with no description", async () => {
    const view = await render(
      <ListingCard
        listing={listing}
        catalog={null}
        services={[]}
        shopApproved
        onPress={() => undefined}
      />,
    );

    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.queryByText("Not ready yet")).toBeNull();
    await view.unmount();
  });

  it("draws the same Live chip on the list row", async () => {
    const view = await render(
      <ListingRow
        listing={listing}
        catalog={null}
        services={[]}
        shopApproved
        onPress={() => undefined}
      />,
    );

    expect(screen.getByText("Live")).toBeTruthy();
    await view.unmount();
  });

  it("draws Hidden, Not ready yet, and Waiting for shop approval as their own chips", async () => {
    const hidden = { ...listing, id: "h", onTheBoard: false };
    const unfinished = { ...listing, id: "u", blockers: ["photo"] };
    const waiting = { ...listing, id: "w" };

    const hiddenView = await render(
      <ListingCard listing={hidden} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Hidden by you")).toBeTruthy();
    await hiddenView.unmount();

    const unfinishedView = await render(
      <ListingCard listing={unfinished} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Not ready yet")).toBeTruthy();
    await unfinishedView.unmount();

    const waitingView = await render(
      <ListingCard listing={waiting} catalog={null} services={[]} shopApproved={false} onPress={() => undefined} />,
    );
    expect(screen.getByText("Waiting for shop approval")).toBeTruthy();
    await waitingView.unmount();
  });
});

describe("review and take-down on the wall", () => {
  const spec: Listing["groups"][number] = {
    id: "grp_1",
    name: "Size",
    kind: "spec",
    required: true,
    helpText: null,
    sortOrder: 0,
    version: 1,
    options: [
      { id: "opt_1", label: "2 x 3 ft", priceModifierMinor: 0, priceMultiplierBps: null, active: true, sortOrder: 0 },
    ],
  };
  const reviewed: Listing = {
    ...listing,
    groups: [spec],
    reviewStatus: "pending",
    reviewReason: null,
    reviewedAt: null,
    hasApprovedVersion: false,
  };

  it("draws Taken down by GRIDGO and the reason on the tile, never Hidden", async () => {
    const view = await render(
      <ListingCard
        listing={{ ...reviewed, onTheBoard: false, hasApprovedVersion: true, reviewStatus: "approved", suspendReason: "Logo on the sample" }}
        catalog={null}
        services={[]}
        shopApproved
        onPress={() => undefined}
      />,
    );
    expect(screen.getByText("Taken down by GRIDGO")).toBeTruthy();
    expect(screen.getByText("Reason: Logo on the sample")).toBeTruthy();
    expect(screen.queryByText("Hidden by you")).toBeNull();
    await view.unmount();
  });

  it("draws Pending review on a new listing and Needs changes with the reason when sent back", async () => {
    const pending = await render(
      <ListingCard listing={reviewed} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Pending review")).toBeTruthy();
    expect(screen.queryByText("Live")).toBeNull();
    await pending.unmount();

    const sentBack = await render(
      <ListingRow
        listing={{ ...reviewed, reviewStatus: "needs_revision", reviewReason: "Crop out the watermark" }}
        catalog={null}
        services={[]}
        shopApproved
        onPress={() => undefined}
      />,
    );
    expect(screen.getByText("Needs changes")).toBeTruthy();
    expect(screen.getByText("Reason: Crop out the watermark")).toBeTruthy();
    await sentBack.unmount();
  });

  it("keeps an approved listing Live beside its pending changes", async () => {
    const view = await render(
      <ListingCard
        listing={{ ...reviewed, hasApprovedVersion: true }}
        catalog={null}
        services={[]}
        shopApproved
        onPress={() => undefined}
      />,
    );
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Pending review")).toBeTruthy();
    await view.unmount();
  });

  it("shows Price check today and the shop's chosen box unit on a pending Add products card", async () => {
    const addProductsCard: Listing = {
      ...reviewed,
      name: "Business cards",
      subcategoryCode: "business_cards",
      basePriceMinor: 30000,
      pricingUnit: "per_package",
      packageQty: 100,
      unitName: "box",
      photos: [],
      template: {
        templateId: null,
        managed: true,
        shopConfirmed: true,
        needsPrice: false,
        readyTime: "2_3_days",
        unit: "piece",
        clientTips: [],
        mergedInto: null,
        flaggedOptionKeys: [],
        addProductsServiceId: "ap_business_cards",
      },
    };
    const view = await render(
      <ListingCard listing={addProductsCard} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Price check today")).toBeTruthy();
    expect(screen.getByText("₱300.00 per box of 100")).toBeTruthy();
    expect(screen.queryByText(/sample photo/i)).toBeNull();
    expect(screen.queryByText("Not ready yet")).toBeNull();
    await view.unmount();
  });
});

describe("Check your production time", () => {
  const flagged = { required: true, reasons: ["legacy_one_working_day"] };

  it("marks a listing GRIDGO asked the shop to check, on the wall and on the list", async () => {
    const tile = await render(
      <ListingCard listing={{ ...listing, productionTimeReview: flagged }} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Check your production time")).toBeTruthy();
    await tile.unmount();

    const row = await render(
      <ListingRow listing={{ ...listing, productionTimeReview: flagged }} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
    );
    expect(screen.getByText("Check your production time")).toBeTruthy();
    await row.unmount();
  });

  it("draws nothing once it is clear, or from an older GRIDGO", async () => {
    for (const productionTimeReview of [{ required: false, reasons: [] }, undefined]) {
      const tile = await render(
        <ListingCard listing={{ ...listing, productionTimeReview }} catalog={null} services={[]} shopApproved onPress={() => undefined} />,
      );
      expect(screen.queryByText("Check your production time")).toBeNull();
      expect(screen.queryByText("Express")).toBeNull();
      await tile.unmount();
    }
  });
});
