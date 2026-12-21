import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";

import { formatDueFull } from "@/lib/dates";

import JobWorkspaceScreen from "@/app/job/[id]/index";
import type { MilestoneCode, Order, PayoutMilestone } from "@/lib/api";
import { getFile, getMyProductionLapses, getOrder, getRiderApproach, listCalls } from "@/lib/api";
import { router } from "expo-router";
import { NO_MONEY_TAKEN } from "@/lib/performance";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_1" }),
  useNavigation: () => ({ setOptions: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

// The rider-on-the-way map asks OSRM for a road; a test never reaches the internet.
jest.mock("@/lib/osrm", () => ({
  ...jest.requireActual("@/lib/osrm"),
  fetchRoute: jest.fn(async (from: { lat: number; lng: number }, to: { lat: number; lng: number }) =>
    jest.requireActual("@/lib/osrm").fallbackRoute(from, to),
  ),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getRiderApproach: jest.fn(async () => ({
    ping: { lat: 7.09, lng: 125.6, at: new Date().toISOString() },
    shop: { lat: 7.0731, lng: 125.6128 },
    hidden: null,
  })),
  getMyProductionLapses: jest.fn(async () => ({ lapses: [] })),
  listCalls: jest.fn(async () => []),
  getFile: jest.fn(async (fileId: string) => ({
    fileId,
    originalFilename: `${fileId}.jpg`,
    detectedContentType: fileId === "file_pdf" ? "application/pdf" : "image/jpeg",
    declaredContentType: "image/jpeg",
  })),
  getDownloadUrl: jest.fn(async (fileId: string) => ({
    fileId,
    url: `https://example.test/${fileId}.jpg`,
    expiresAt: "2099-01-01T00:00:00.000Z",
    expiresInSeconds: 300,
  })),
}));

const SHARES: Record<MilestoneCode, number> = {
  printing: 50,
  packaging_qc: 15,
  delivered: 25,
  retention: 10,
};

function milestones(
  status: Partial<Record<MilestoneCode, PayoutMilestone["status"]>> = {},
  files: Partial<Record<MilestoneCode, string[]>> = {},
): PayoutMilestone[] {
  return (Object.keys(SHARES) as MilestoneCode[]).map((code) => ({
    code,
    sharePercent: SHARES[code],
    amountMinor: Math.round((100000 * SHARES[code]) / 100),
    status: status[code] ?? "pending_pof",
    pofFileIds: files[code] ?? [],
    releasedAt: null,
  }));
}

function job(partial: Partial<Order> = {}): Order {
  return {
    id: "ord_1",
    clientId: "user_client",
    supplierId: "user_supplier",
    riderId: null,
    state: "production",
    productId: "prod_tarpaulin",
    title: "Barangay tarpaulin",
    quantity: 1,
    size: "3x5 ft",
    material: "13oz tarpaulin",
    deadline: "2026-08-12T10:00:00+08:00",
    address: "Davao",
    zone: "davao_central",
    supplierPriceMinor: 100000,
    totalMinor: 112500,
    deliveryFeeMinor: 2500,
    paymentMethod: "qr_manual",
    paymentStatus: "paid",
    payoutMilestones: milestones(),
    payoutHold: false,
    promisedDate: null,
    artworkName: null,
    createdAt: "2026-08-07T00:00:00.000Z",
    updatedAt: "2026-08-07T00:00:00.000Z",
    timeline: [],
    ...partial,
  };
}

describe("client payment hold", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("keeps a reported problem visible even after a separate claim is cleared", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({
      state: "issue_window_open", payoutHold: false, payoutMilestones: [],
      heldPayment: { status: "disputed", releaseDueAt: "2026-08-12T03:00:00Z" },
    }));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Problem reported")).toBeTruthy();
    expect(screen.getByText(/on hold while Operations reviews/)).toBeTruthy();
    expect(screen.getByText("Waiting for Operations")).toBeTruthy();
    expect(screen.queryByText(/client can still report|the hold ends/i)).toBeNull();
  });

  it("shows the server's expiry in shop time and never infers release from it", async () => {
    const releaseDueAt = "2026-08-12T03:00:00Z";
    (getOrder as jest.Mock).mockResolvedValue(job({ state: "issue_window_open", heldPayment: { status: "held", releaseDueAt } }));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByTestId("job-paid-line")).toHaveTextContent(/Paid and held by GRIDGO/);
    expect(screen.getByText(/The hold ends/).props.children).toContain(formatDueFull(releaseDueAt));
  });

  it.each([
    [{ status: "held", releaseDueAt: null }, /24 hours after pickup or delivery/],
    [{ status: "released", releasedBy: "client" }, /client confirmed receipt.*payout follows/],
    [{ status: "released", releasedBy: "timer" }, /payment hold ended.*payout follows/],
  ])("explains the hold separately from the shop payout (%j)", async (heldPayment, detail) => {
    (getOrder as jest.Mock).mockResolvedValue(job({ heldPayment }));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText(detail)).toBeTruthy();
  });
});

describe("job workspace proof photos", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each(["file_print", "file_pdf"])("retries failed metadata for %s on pull-to-refresh", async (fileId) => {
    (getOrder as jest.Mock).mockResolvedValue(job({
      payoutMilestones: milestones({ printing: "pof_attached" }, { printing: [fileId] }),
    }));
    (getFile as jest.Mock).mockRejectedValueOnce(new Error("Offline"));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Will not load")).toBeTruthy();

    const [scroll] = screen.container.queryAll((node) => node.props.refreshControl != null);
    await act(async () => { scroll.props.refreshControl.props.onRefresh(); });

    if (fileId === "file_pdf") {
      expect(await screen.findByText("PDF")).toBeTruthy();
      expect(screen.queryByLabelText("Printing evidence 1 of 1")).toBeNull();
    } else {
      await waitFor(() => expect(screen.getByLabelText("Printing evidence 1 of 1").props.source).toEqual({
        uri: `https://example.test/${fileId}.jpg`,
      }));
    }
    expect(screen.queryByText("Will not load")).toBeNull();
    expect(getFile).toHaveBeenCalledTimes(2);
    expect(getOrder).toHaveBeenCalledTimes(3);
  });

  it("shows filed shop proof photographs after the job reloads", async () => {
    (getOrder as jest.Mock)
      .mockResolvedValueOnce(job())
      .mockResolvedValue(
        job({
          payoutMilestones: milestones(
            { printing: "pof_attached" },
            { printing: ["file_print"] },
          ),
        }),
      );

    await render(<JobWorkspaceScreen />);

    await waitFor(() => {
      expect(screen.getByLabelText("Printing evidence 1 of 1").props.source).toEqual({
        uri: "https://example.test/file_print.jpg",
      });
    });
    expect(getOrder).toHaveBeenCalledTimes(2);
  });
});

describe("job workspace docket and pinned step", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("folds the offer into one docket and pins the decision under the page", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "supplier_assigned",
        readyBy: "2026-09-20T17:00:00+08:00",
        artworkFileIds: ["file_print"],
        mockupFileIds: ["file_mock"],
        timeline: [{ at: "2026-09-15T01:00:00.000Z", state: "supplier_assigned", by: "system", note: "Offered" }],
      }),
    );

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("job-brief")).toBeTruthy();
    expect(screen.getByTestId("job-brief-make")).toBeTruthy();
    expect(screen.getByText("1 print file")).toBeTruthy();
    expect(screen.getByText("1 reference picture")).toBeTruthy();
    expect(screen.getByText("1 update")).toBeTruthy();

    const bar = screen.getByTestId("job-action-bar");
    expect(within(bar).getByLabelText("Accept job")).toBeTruthy();
    expect(within(bar).getByText("Decline job")).toBeTruthy();
    expect(screen.queryByText("Open pickup handoff")).toBeNull();
  });

  it("opens the money row once the shop owes evidence, and pins the proof step", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({ state: "production", payoutMilestones: milestones({ printing: "pof_attached" }) }),
    );

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("job-brief-earnings")).toBeTruthy();
    expect(screen.queryByTestId("job-brief-make")).toBeNull();
    expect(screen.getByText("₱150.00 waiting on your proof")).toBeTruthy();
    const bar = screen.getByTestId("job-action-bar");
    expect(within(bar).getByLabelText("Add packaging proof")).toBeTruthy();
    expect(within(bar).getByText("Package for pickup")).toBeTruthy();
  });

  it("adds the pickup row while a package waits at the counter and offers the handoff", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "ready_for_dispatch",
        payoutMilestones: milestones({ printing: "pof_attached", packaging_qc: "pof_attached" }),
      }),
    );

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("job-brief-handoff")).toBeTruthy();
    expect(screen.getByText("Waiting on a rider")).toBeTruthy();
    expect(within(screen.getByTestId("job-action-bar")).getByText("Open pickup handoff")).toBeTruthy();
  });

  it("draws no bar and says whose move it is when the shop has nothing to do", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "delivered",
        payoutMilestones: milestones({
          printing: "released",
          packaging_qc: "released",
          delivered: "pof_attached",
        }),
      }),
    );

    await render(<JobWorkspaceScreen />);

    expect((await screen.findAllByText(/window to report a problem/)).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("job-action-bar")).toBeNull();
    expect(screen.getByText("₱650.00 released of ₱1,000.00")).toBeTruthy();
  });
});

/** Plan 2, the escrow split, exactly as gridgo-api serves it. */
function escrow(
  status: Partial<Record<MilestoneCode, PayoutMilestone["status"]>> = {},
  files: Partial<Record<MilestoneCode, string[]>> = {},
): PayoutMilestone[] {
  const stages = [
    { code: "production_started", label: "Start of production", sharePercent: 40, releaseRequires: "shop_proof" },
    { code: "delivered", label: "Delivered", sharePercent: 35, releaseRequires: "delivery_proof" },
    { code: "issue_window", label: "Issue window closed", sharePercent: 25, releaseRequires: "issue_window_closed" },
  ] as const;
  return stages.map((stage) => ({
    ...stage,
    amountMinor: stage.sharePercent * 1000,
    status: status[stage.code] ?? "pending_pof",
    pofFileIds: files[stage.code] ?? [],
    releasedAt: status[stage.code] === "released" ? "2026-09-26T02:00:00.000Z" : null,
  }));
}

describe("job workspace on the escrow plan", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("asks for the start-of-production proof and opens it against production_started", async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>("expo-router");
    (getOrder as jest.Mock).mockResolvedValue(
      job({ state: "production", payoutPlanVersion: 2, payoutMilestones: escrow() }),
    );

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("job-brief-earnings")).toBeTruthy();
    expect(screen.getByText("₱400.00 waiting on your proof")).toBeTruthy();
    expect(screen.getByText("Start of production")).toBeTruthy();
    expect(screen.getByText("Issue window closed")).toBeTruthy();
    expect(screen.queryByText(/Printing|Packaging|Retention/)).toBeNull();

    const bar = screen.getByTestId("job-action-bar");
    const add = within(bar).getByLabelText("Add start-of-production proof");
    await fireEvent.press(add);
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/job/[id]/fulfilment",
      params: { id: "ord_1", action: "add_proof", milestone: "production_started" },
    });
  });

  it("shows the filed start photo and says whose move the rest is after delivery", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "issue_window_open",
        payoutPlanVersion: 2,
        payoutMilestones: escrow(
          { production_started: "released", delivered: "pof_attached" },
          { production_started: ["file_start"], delivered: ["file_rider"] },
        ),
      }),
    );

    await render(<JobWorkspaceScreen />);

    await waitFor(() => {
      expect(screen.getByLabelText("Start of production evidence 1 of 1").props.source).toEqual({
        uri: "https://example.test/file_start.jpg",
      });
    });
    // The rider's delivery evidence is drawn read-only, as the rider's.
    expect(screen.getByText("1 photo from the rider")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Delivery evidence 1 of 1")).toBeTruthy());
    // A released start still takes more photos; the rider's part never does.
    expect(screen.getAllByText("Add photos")).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText("Add photos to the start of production evidence"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/job/[id]/fulfilment",
      params: { id: "ord_1", milestone: "production_started" },
    });
    expect(screen.queryByTestId("job-action-bar")).toBeNull();
    expect(screen.getByText("Window open")).toBeTruthy();
    expect(screen.getByText("₱400.00 released of ₱1,000.00")).toBeTruthy();
    expect(screen.queryByText(/retention/i)).toBeNull();
  });
});


describe("job workspace after a failed counter check", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  const blocked = () =>
    job({
      state: "rider_assigned",
      riderId: "user_rider",
      payoutMilestones: escrow({ production_started: "released" }, { production_started: ["file_start"] }),
      payoutPlanVersion: 2,
      pickupCountItems: [{ lineItemId: "cline_1", itemName: "3x5 tarpaulin", expectedQuantity: 4 }],
      pickupChecklist: {
        status: "failed_escalated",
        checks: [
          { code: "quantity_match", passed: false },
          { code: "specification_match", passed: true },
          { code: "visible_defects", passed: false },
          { code: "packaging_integrity", passed: true },
          { code: "documentation", passed: true },
          { code: "supplier_sign_off", passed: true },
        ],
        counts: [{ lineItemId: "cline_1", expectedQuantity: 4, countedQuantity: 3 }],
        failureNote: "One tarp missing, another has a torn grommet.",
        completedAt: "2026-09-27T06:14:00.000Z",
        completedBy: "user_rider",
        escalationId: "esc_1",
        handoffSignature: null,
      },
    });

  it("says what failed, the count and the rider's note, with no payout action", async () => {
    (getOrder as jest.Mock).mockResolvedValue(blocked());

    await render(<JobWorkspaceScreen />);

    const panel = await screen.findByTestId("counter-check");
    expect(within(panel).getByText("Fix it with Operations; the rider will check again")).toBeTruthy();
    expect(within(panel).getByText("Count against the order")).toBeTruthy();
    expect(within(panel).getByText("Free of visible defects")).toBeTruthy();
    expect(within(panel).getByText("1 short")).toBeTruthy();
    expect(within(panel).getByText("“One tarp missing, another has a torn grommet.”")).toBeTruthy();
    expect(screen.getAllByText("Pickup blocked").length).toBeGreaterThan(0);
    // Nothing on the job asks the shop to file or release money over it.
    expect(screen.queryByText(/Add .* proof/)).toBeNull();
    expect(screen.queryByText("Report a problem with this job")).toBeNull();
  });

  it("opens a message to Operations about this job", async () => {
    const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
    (getOrder as jest.Mock).mockResolvedValue(blocked());

    await render(<JobWorkspaceScreen />);
    fireEvent.press(await screen.findByText("Message Operations"));

    expect(router.push).toHaveBeenCalledWith({
      pathname: "/report",
      params: { orderId: "ord_1", title: "Barangay tarpaulin" },
    });
  });
});

describe("job workspace after a client refund", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  function escrowStages(
    status: Record<string, PayoutMilestone["status"]>,
  ): PayoutMilestone[] {
    return [
      { code: "production_started", label: "Start of production", releaseRequires: "shop_proof", sharePercent: 40 },
      { code: "delivered", label: "Delivered", releaseRequires: "delivery_proof", sharePercent: 35 },
      { code: "issue_window", label: "Issue window closed", releaseRequires: "issue_window_closed", sharePercent: 25 },
    ].map((stage) => ({
      ...stage,
      releaseRequires: stage.releaseRequires as PayoutMilestone["releaseRequires"],
      amountMinor: stage.sharePercent * 1000,
      status: status[stage.code],
      pofFileIds: stage.code === "production_started" ? ["file_start"] : [],
      releasedAt: status[stage.code] === "released" ? "2026-09-26T02:00:00.000Z" : null,
      receiptFileId: status[stage.code] === "released" ? "file_stage_receipt" : null,
      reference: status[stage.code] === "released" ? "GC-400" : null,
    }));
  }

  it("stops the job while a refund is requested, with no step to take", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "production",
        payoutPlanVersion: 2,
        payoutMilestones: escrowStages({
          production_started: "pending_pof",
          delivered: "pending_pof",
          issue_window: "pending_pof",
        }),
        refundHold: true,
        refundDisposition: null,
      }),
    );

    await render(<JobWorkspaceScreen />);

    const panel = await screen.findByTestId("refund-notice");
    expect(within(panel).getByText("Work is paused for a refund review")).toBeTruthy();
    expect(screen.getByText("Paused for refund")).toBeTruthy();
    expect(screen.queryByTestId("job-action-bar")).toBeNull();
    expect(screen.queryByText("Add start-of-production proof")).toBeNull();
    expect(screen.getAllByText("Paused").length).toBe(3);
  });

  it("shows replaced stages as not paid, and the settlement payout with its transfer evidence", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        state: "cancelled",
        payoutPlanVersion: 2,
        payoutMilestones: escrowStages({
          production_started: "released",
          delivered: "superseded",
          issue_window: "superseded",
        }),
        refundHold: false,
        refundDisposition: "cancelled",
        supplierSettlementPayouts: [
          {
            id: "rspay_1",
            settlementId: "rsettle_1",
            orderId: "ord_1",
            amountMinor: 20000,
            status: "released",
            reference: "SHOP-200",
            receiptFileId: "file_payout_receipt",
            releasedAt: "2026-09-28T06:00:00.000Z",
            createdAt: "2026-09-28T04:20:00.000Z",
            code: "refund_settlement",
            label: "Agreed refund settlement payout",
          },
        ],
        timeline: [
          {
            at: "2026-09-28T04:20:00.000Z",
            state: "cancelled",
            by: "user_ops",
            note: "Refund settlement approved; no client transfer recorded yet.",
          },
        ],
      }),
    );

    await render(<JobWorkspaceScreen />);

    const panel = await screen.findByTestId("refund-notice");
    expect(within(panel).getByText("Settled and closed")).toBeTruthy();
    expect(within(panel).getByText(/You keep ₱600\.00 in total/)).toBeTruthy();
    expect(screen.getByText("Cancelled and settled")).toBeTruthy();
    expect(screen.queryByTestId("job-action-bar")).toBeNull();

    const earnings = screen.getByTestId("job-brief-earnings");
    expect(within(earnings).getAllByText("Replaced by settlement")).toHaveLength(2);
    expect(within(earnings).getByText("Agreed refund settlement payout")).toBeTruthy();
    expect(within(earnings).getByText(/Agreed in the refund settlement, out of your original ₱1,000\.00/)).toBeTruthy();
    expect(
      await within(earnings).findByLabelText("Open the wallet transfer evidence for Agreed refund settlement payout"),
    ).toBeTruthy();
    expect(within(earnings).getByText("Reference SHOP-200")).toBeTruthy();
    // Nothing about the client's own refund reaches the shop.
    expect(screen.queryByText(/₱710|receiving QR|client transfer/)).toBeNull();
  });
});

describe("job workspace late production", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("says nothing about lateness for a job with no record", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job());
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Barangay tarpaulin")).toBeTruthy();
    await waitFor(() => expect(getMyProductionLapses).toHaveBeenCalled());
    expect(screen.queryByTestId("lateness-notice")).toBeNull();
  });

  it("draws this job's warning, and only this job's", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({ readyBy: "2026-08-10T02:00:00.000Z" }));
    (getMyProductionLapses as jest.Mock).mockResolvedValueOnce({
      lapses: [
        { id: "lapse_other", orderId: "ord_9", tier: "severe", status: "warned", detectedAt: "2026-08-11T00:00:00.000Z" },
        { id: "lapse_1", orderId: "ord_1", tier: "moderate", rateBps: 1500, status: "warning_only",
          deadlineAt: "2026-08-10T02:00:00.000Z", detectedAt: "2026-08-10T10:00:00.000Z",
          warnings: [{ tier: "moderate", at: "2026-08-10T10:00:00.000Z", formal: true, message: "This order missed its ready-by deadline of 2026-08-10T02:00:00.000Z." }] },
      ],
    });
    await render(<JobWorkspaceScreen />);
    const panel = await screen.findByTestId("lateness-notice");
    expect(within(panel).getByText("Moderate lateness")).toBeTruthy();
    expect(within(panel).getByText(`${NO_MONEY_TAKEN}.`)).toBeTruthy();
    expect(within(panel).queryByText(/T02:00/)).toBeNull();
    expect(screen.queryByText("Severe lateness")).toBeNull();
  });

  it("keeps the job readable when GRIDGO has no lapse route", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job());
    (getMyProductionLapses as jest.Mock).mockRejectedValueOnce(
      new (jest.requireActual("@/lib/api").ApiError)(404, { error: "not_found" }),
    );
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Barangay tarpaulin")).toBeTruthy();
    expect(screen.queryByTestId("lateness-notice")).toBeNull();
  });
});

describe("approved changes on the job", () => {
  afterEach(() => jest.clearAllMocks());

  it.each(["production", "picked_up", "completed", "payout_released"])("keeps the record but only instructs active work (%s)", async (state) => {
    (getOrder as jest.Mock).mockResolvedValue(job({
      state,
      paymentMethod: "counter_cash",
      payoutMilestones: [],
      changeRequests: [{
        id: "change_1", status: "applied", proposedSpec: "Matte finish", reason: "Reduce glare",
        extraPrincipalMinor: 5000,
      }],
    }));
    await render(<JobWorkspaceScreen />);

    const card = within(await screen.findByTestId("change-request"));
    expect(card.getByText("Approved")).toBeTruthy();
    expect(card.getByText("Matte finish")).toBeTruthy();
    expect(card.getByText("Reduce glare")).toBeTruthy();
    expect(card.getByTestId("change-request-money")).toHaveTextContent(
      state === "production" || state === "picked_up"
        ? "Waiting: GRIDGO confirmed the client's online payment and pays you the ₱50.00 extra separately from the cash."
        : "The client paid the ₱50.00 extra online.",
    );
    if (state === "production") {
      expect(card.getByText(/Make the job with this change/)).toBeTruthy();
    } else {
      if (state !== "picked_up") expect(screen.getByText("Job finished")).toBeTruthy();
      expect(card.queryByText(/Make the job with this change|part of what you agreed to make/)).toBeNull();
    }
  });
});

describe("job workspace due date", () => {
  afterEach(() => jest.clearAllMocks());

  it("states the shop's own ready-by date", async () => {
    const readyBy = "2026-10-14T18:00:00+08:00";
    (getOrder as jest.Mock).mockResolvedValue(job({ promisedDate: null, deadline: "2026-10-15T18:00:00+08:00", readyBy }));
    await render(<JobWorkspaceScreen />);
    const dates = await screen.findAllByText(`Ready by ${formatDueFull(readyBy)}`);
    expect(dates[0].props.className).toBe("text-body-lg text-text-secondary");
    expect(screen.queryByText(new RegExp(formatDueFull("2026-10-15T18:00:00+08:00")))).toBeNull();
  });

  it.each([
    { promisedDate: null, deadline: null },
    { promisedDate: null, deadline: "2026-10-15T18:00:00+08:00" },
    { promisedDate: "2026-10-14T18:00:00+08:00", deadline: "2026-10-15T18:00:00+08:00" },
  ])("never shows a client date when readyBy is missing ($promisedDate, $deadline)", async ({ promisedDate, deadline }) => {
    (getOrder as jest.Mock).mockResolvedValue(job({ promisedDate, deadline, readyBy: null }));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByLabelText(/order/i)).toBeTruthy();
    expect(screen.queryByText(/Client needs it by|Promised/)).toBeNull();
    expect(screen.queryByText(/Due in|Late by/)).toBeNull();
    for (const date of [promisedDate, deadline]) {
      if (date) expect(screen.queryByText(new RegExp(formatDueFull(date)))).toBeNull();
    }
  });
});

describe("job workspace with a rider collecting it", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  const riderOnTheWay = (partial: Partial<Order> = {}) =>
    job({
      state: "rider_assigned",
      riderId: "user_rider",
      pickup: { lat: 7.0731, lng: 125.6128, label: "Shop" },
      pickupChat: { status: "open", unread: 2, closesAt: null, riderFirstName: "Jun" },
      ...partial,
    });

  it("opens the Pickup row on the rider's way to the shop, with the conversation and its new messages", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay());
    await render(<JobWorkspaceScreen />);

    const pickup = await screen.findByTestId("job-brief-handoff");
    expect(await within(pickup).findByTestId("rider-approach")).toBeTruthy();
    expect(await within(pickup).findByText(/^Jun is about \d+ min away$/)).toBeTruthy();
    expect(within(pickup).getByText("Updated just now")).toBeTruthy();
    expect(within(pickup).getByText("Message Jun")).toBeTruthy();
    expect(within(pickup).getByText("2 new")).toBeTruthy();
    expect(getRiderApproach).toHaveBeenCalledWith("ord_1");

    await fireEvent.press(within(pickup).getByTestId("pickup-chat-row"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/messages", params: { id: "ord_1" } });
  });

  it("shows the saved arrival in both the counter panel and the pickup brief", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay({
      handoverFlow: "rider_packs",
      riderArrivedAtShopAt: "2026-12-20T08:00:00Z",
    }));
    await render(<JobWorkspaceScreen />);

    const counter = await screen.findByTestId("rider-packing");
    expect(within(counter).getByText("Rider has arrived")).toBeTruthy();
    const pickup = screen.getByTestId("job-brief-handoff");
    expect(within(pickup).getByText("Rider has arrived")).toBeTruthy();
    expect(within(pickup).getByText("Message Jun")).toBeTruthy();
    expect(within(pickup).queryByTestId("rider-approach")).toBeNull();
    expect(screen.queryByText(/on the way|min away/i)).toBeNull();
  });

  it("drops the map once the rider has it, and keeps the conversation", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay({ state: "picked_up" }));
    await render(<JobWorkspaceScreen />);

    const pickup = await screen.findByTestId("job-brief-handoff");
    expect(within(pickup).getByText("Message Jun")).toBeTruthy();
    expect(within(pickup).queryByTestId("rider-approach")).toBeNull();
    expect(getRiderApproach).not.toHaveBeenCalled();
  });

  it("keeps the delivered conversation reachable after the Pickup row is gone", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      riderOnTheWay({
        state: "delivered",
        pickupChat: { status: "read_only", unread: 0, closesAt: "2026-10-09T02:00:00.000Z", riderFirstName: "Jun" },
      }),
    );
    await render(<JobWorkspaceScreen />);

    expect(await screen.findByText("Messages with Jun")).toBeTruthy();
    expect(screen.queryByTestId("job-brief-handoff")).toBeNull();
    expect(screen.queryByTestId("rider-approach")).toBeNull();
  });

  it("offers a call to the rider beside the messages while they are on the way", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay());
    await render(<JobWorkspaceScreen />);

    const pickup = await screen.findByTestId("job-brief-handoff");
    expect(within(pickup).getByText("Call Jun")).toBeTruthy();
    // Jest has no WebRTC module, like Expo Go: the row says where the app that can call is.
    expect(within(pickup).getByText("Calls need the latest GRIDGO app from the download page")).toBeTruthy();
    expect(screen.queryByText(/(\+?63|0)9\d{2}/)).toBeNull();

    await fireEvent.press(within(pickup).getByTestId("pickup-call-row"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/call", params: { orderId: "ord_1", mode: "start", name: "Jun" } });
    expect(listCalls).toHaveBeenCalledWith("ord_1");
  });

  it("closes calling at pick-up while the messages stay", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay({ state: "picked_up" }));
    await render(<JobWorkspaceScreen />);

    const pickup = await screen.findByTestId("job-brief-handoff");
    expect(within(pickup).getByText("Message Jun")).toBeTruthy();
    expect(within(pickup).queryByTestId("pickup-call-row")).toBeNull();
    expect(listCalls).not.toHaveBeenCalled();
  });

  it("draws no call before a rider accepts the pickup", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay({ pickupChat: undefined }));
    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("rider-approach")).toBeTruthy();
    expect(screen.queryByTestId("pickup-call-row")).toBeNull();
  });

  it("says who called when a call was missed, and offers to call back", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay());
    (listCalls as jest.Mock).mockResolvedValue([
      {
        id: "e115b493-dee1-448f-b6ba-a9868f448df2",
        orderId: "ord_1",
        pair: "pickup",
        state: "missed",
        caller: { firstName: "Jun", role: "rider" },
        callee: { firstName: "Shop", role: "supplier" },
        mine: false,
        createdAt: new Date(Date.now() - 60_000).toISOString(),
        ringExpiresAt: new Date(Date.now() - 30_000).toISOString(),
        acceptedAt: null,
        endedAt: new Date(Date.now() - 30_000).toISOString(),
        leaseExpiresAt: null,
      },
    ]);
    await render(<JobWorkspaceScreen />);

    const notice = await screen.findByTestId("missed-call-notice");
    expect(within(notice).getByText("Missed call from Jun")).toBeTruthy();
    await fireEvent.press(within(notice).getByText("Call back"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/call", params: { orderId: "ord_1", mode: "start", name: "Jun" } });
  });

  it("shows no conversation when GRIDGO sends none", async () => {
    (getOrder as jest.Mock).mockResolvedValue(riderOnTheWay({ pickupChat: undefined }));
    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("rider-approach")).toBeTruthy();
    expect(screen.queryByTestId("pickup-chat-row")).toBeNull();
  });
});

// Report 6C695C15: a shop could not package a job and was never told why.
describe("job workspace before packaging", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  const PRODUCTION_PHOTO =
    "Attach at least one production progress photo before marking this job packed or ready for dispatch. A start-of-production photo counts.";
  const PACKING_PHOTO = "Add a photo of the finished prints packed and ready before marking Ready for dispatch.";
  const CLAIM =
    "This order cannot be packaged for pickup while a claim holds payouts. Operations must clear the claim first.";
  const readiness = (missing: { code: string; message: string }[]) => ({
    ready_for_dispatch: { allowed: missing.length === 0, missing, receiptScan: { required: false, attached: false } },
  });
  const filled = { material: "130gsm gloss", zone: "Nearby", promisedDate: "2026-08-12T02:00:00.000Z", missing: [] };

  it("lists what GRIDGO still needs, in its own words, before the step is pressed", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        payoutMilestones: escrow({ production_started: "released" }, { production_started: ["file_start"] }),
        payoutPlanVersion: 2,
        productionProgress: { status: "photos_available", photos: [{ fileId: "file_start", at: null }] },
        packingProgress: { status: "waiting_for_photo", photos: [] },
        transitionReadiness: readiness([{ code: "packing_photo_required", message: PACKING_PHOTO }]),
        jobDetails: filled,
      }),
    );

    await render(<JobWorkspaceScreen />);

    const list = await screen.findByTestId("packaging-checklist");
    expect(within(list).getByText("1 of 2 photos on the job.")).toBeTruthy();
    expect(within(list).getByLabelText(/^Production photo, Done/)).toBeTruthy();
    expect(within(list).getByLabelText(/^Packing photo, Needed/)).toBeTruthy();
    expect(within(list).getByText(PACKING_PHOTO)).toBeTruthy();
    // Optional, said as optional, never a thing that is missing.
    expect(within(list).getByText("Not needed. It never holds up packing.")).toBeTruthy();
    expect(within(screen.getByTestId("job-action-bar")).getByText("Add a packing photo")).toBeTruthy();
  });

  it("offers no packaging step while a claim holds the job, and says who clears it", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        payoutMilestones: escrow({ production_started: "released" }, { production_started: ["file_start"] }),
        payoutPlanVersion: 2,
        productionProgress: { status: "photos_available", photos: [{ fileId: "file_start", at: null }] },
        packingProgress: { status: "photos_available", photos: [{ fileId: "file_pack", at: null }] },
        transitionReadiness: readiness([{ code: "claim_hold_active", message: CLAIM }]),
      }),
    );

    await render(<JobWorkspaceScreen />);

    const list = await screen.findByTestId("packaging-checklist");
    expect(within(list).getByText("Both photos are on the job. Something else is holding it too.")).toBeTruthy();
    expect(within(list).getByLabelText(/^Client claim open, Waiting on Operations/)).toBeTruthy();
    expect(within(list).getByText(CLAIM)).toBeTruthy();
    expect(screen.queryByText("Package for pickup")).toBeNull();
    fireEvent.press(within(list).getByText("Message Operations"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/report",
      params: { orderId: "ord_1", title: "Barangay tarpaulin" },
    });
  });

  it("draws no checklist once GRIDGO would take the step", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        payoutMilestones: escrow({ production_started: "released" }, { production_started: ["file_start"] }),
        payoutPlanVersion: 2,
        productionProgress: { status: "photos_available", photos: [{ fileId: "file_start", at: null }] },
        packingProgress: { status: "photos_available", photos: [{ fileId: "file_pack", at: null }] },
        transitionReadiness: readiness([]),
      }),
    );

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByText("Package for pickup")).toBeTruthy();
    expect(screen.queryByTestId("packaging-checklist")).toBeNull();
  });

  it("shows the zone GRIDGO filled, and says Not specified for what it could not, the date included", async () => {
    (getOrder as jest.Mock).mockResolvedValue(
      job({
        readyBy: null,
        jobDetails: { material: "Not specified", zone: "Not specified", promisedDate: "2026-08-12T02:00:00.000Z", missing: ["material", "zone"] },
        productionItems: [
          {
            id: "line_1", itemName: "Brochures", quantity: 100, pricingUnit: null, packageQty: null, measurement: null,
            structuredSpec: { size: "A4" }, options: [], artworkFileId: null, mockupFileId: null,
          },
        ],
        timeline: [{ at: "2026-08-07T00:00:00.000Z", state: "production", note: "Proof filed for production_started" }],
      }),
    );

    await render(<JobWorkspaceScreen />);

    if (!screen.queryByTestId("job-brief-make")) {
      fireEvent.press(await screen.findByRole("button", { name: /^What to make/ }));
    }
    const make = await screen.findByTestId("job-brief-make");
    expect(within(make).getByText("Material")).toBeTruthy();
    expect(within(make).getByText("Not specified")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: /^Where and when/ }));
    const delivery = await screen.findByTestId("job-brief-delivery");
    expect(within(delivery).getByText("Zone")).toBeTruthy();
    // Without readyBy, GRIDGO's filled date is the client's deadline: the row says Not specified instead.
    expect(within(delivery).getAllByText("Not specified")).toHaveLength(2);
    expect(within(delivery).queryByText(new RegExp(formatDueFull("2026-08-12T02:00:00.000Z")))).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: /^What happened so far/ }));
    const history = await screen.findByTestId("job-brief-history");
    // No internal payout label, and an unnamed row is not attributed to GRIDGO.
    expect(within(history).getByText("Proof filed for Start of production")).toBeTruthy();
    expect(within(history).queryByText(/GRIDGO/)).toBeNull();
  });
});

describe("job workspace on an Express job", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("tags the job and says what Express promised", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({ state: "production", express: true }));

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByText("Express")).toBeTruthy();
    expect(
      screen.getByText("GRIDGO promised this order for the client's deadline under Express, even if that is today."),
    ).toBeTruthy();
  });

  it("says nothing about Express on an ordinary job", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({ state: "production" }));

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByTestId("job-brief")).toBeTruthy();
    expect(screen.queryByText("Express")).toBeNull();
  });
});

describe("Sample First on the job screen", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("shows a batch's approved sample as the standard to match, with the way to the sample job", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({
      orderTags: ["batch_from_sample"],
      sampleOrderId: "ord_sample",
      sampleDecision: {
        draftId: "sbd_1",
        decision: "approved",
        method: "tick",
        at: "2026-11-02T03:00:00.000Z",
        samplePhotoFileId: "file_sample_photo",
        note: "Match this red",
      },
    }));

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByText("Batch from sample")).toBeTruthy();
    expect(screen.getByText("THE STANDARD TO MATCH")).toBeTruthy();
    expect(screen.getByText("Sample approved")).toBeTruthy();
    expect(screen.getByText("“Match this red”")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByLabelText("The client's photo of the sample").props.source).toEqual({
        uri: "https://example.test/file_sample_photo.jpg",
      }),
    );

    fireEvent.press(screen.getByRole("button", { name: "Open the sample job" }));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]", params: { id: "ord_sample" } });
  });

  it("tags a sample and says why the client turned it down", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({
      state: "delivered",
      orderTags: ["sample"],
      sampleDecision: { draftId: "sbd_1", decision: "rejected", at: "2026-11-02T03:00:00.000Z", reason: "Too dark", next: "resample" },
    }));

    await render(<JobWorkspaceScreen />);

    expect(await screen.findByText("Sample")).toBeTruthy();
    expect(screen.getByText(/One piece at your sample price/)).toBeTruthy();
    expect(screen.getByText("Sample not approved")).toBeTruthy();
    expect(screen.getByText("Reason: “Too dark”")).toBeTruthy();
    expect(screen.getByText("The client may order another sample with changes.")).toBeTruthy();
  });

  it("draws no sample panel on an ordinary job", async () => {
    (getOrder as jest.Mock).mockResolvedValue(job());
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Barangay tarpaulin")).toBeTruthy();
    expect(screen.queryByTestId("sample-decision")).toBeNull();
    expect(screen.queryByText("Batch from sample")).toBeNull();
  });
});
