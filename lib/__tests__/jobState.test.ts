import {
  actionsForJob,
  findAction,
  isAwaitingDecision,
  isInProductionPipeline,
  JOB_JOURNEY,
  journeyIndex,
  needsSupplierAction,
  needsYouTag,
  presentJobStatus,
  presentOrderState,
  presentTimelineActor,
  presentTimelineNote,
  primaryAction,
  routeForAction,
  waitingOn,
  waitingOnJob,
  presentTimelineState,
  journeyLabel,
} from "@/lib/jobState";
import type { Installment, MilestoneCode, Order, PayoutMilestone } from "@/lib/api";

const SHARES: Record<MilestoneCode, number> = {
  printing: 50,
  packaging_qc: 15,
  delivered: 25,
  retention: 10,
};

/** Milestones as the platform creates them: split the shop's own price. */
function milestones(
  overrides: Partial<Record<MilestoneCode, PayoutMilestone["status"]>> = {},
  supplierPriceMinor = 100000,
): PayoutMilestone[] {
  return (Object.keys(SHARES) as MilestoneCode[]).map((code) => ({
    code,
    sharePercent: SHARES[code],
    amountMinor: Math.round((supplierPriceMinor * SHARES[code]) / 100),
    status: overrides[code] ?? "pending_pof",
    pofFileIds: overrides[code] && overrides[code] !== "pending_pof" ? ["file_1"] : [],
    releasedAt: null,
  }));
}

function job(partial: Partial<Order> & Pick<Order, "id" | "state">): Order {
  return {
    clientId: "user_client",
    supplierId: "user_supplier",
    riderId: null,
    productId: "prod_tarpaulin",
    title: "Test job",
    quantity: 1,
    size: "A4",
    material: "matte",
    deadline: "2026-08-12T10:00:00+08:00",
    address: "Davao",
    zone: "davao_central",
    supplierPriceMinor: 100000,
    subtotalMinor: 110000,
    totalMinor: 112500,
    deliveryFeeMinor: 2500,
    downpaymentMinor: 84375,
    balanceMinor: 28125,
    paymentMethod: "qr_manual",
    paymentStatus: "unpaid",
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

/** Plan 2, the escrow split, as gridgo-api serves it. */
function escrow(
  overrides: Partial<Record<MilestoneCode, PayoutMilestone["status"]>> = {},
): PayoutMilestone[] {
  const stages = [
    { code: "production_started", label: "Start of production", sharePercent: 40, releaseRequires: "shop_proof" },
    { code: "delivered", label: "Delivered", sharePercent: 35, releaseRequires: "delivery_proof" },
    { code: "issue_window", label: "Issue window closed", sharePercent: 25, releaseRequires: "issue_window_closed" },
  ] as const;
  return stages.map((stage) => ({
    ...stage,
    amountMinor: stage.sharePercent * 1000,
    status: overrides[stage.code] ?? "pending_pof",
    pofFileIds: overrides[stage.code] && overrides[stage.code] !== "pending_pof" ? ["file_1"] : [],
    releasedAt: null,
  }));
}

/** A job whose evidence is all filed, so only the forward step is offered. */
function filed(partial: Partial<Order> & Pick<Order, "id" | "state">): Order {
  return job({
    ...partial,
    payoutMilestones: milestones({ printing: "pof_attached", packaging_qc: "pof_attached" }),
  });
}

describe("presentOrderState", () => {
  it("maps supplier states to plain labels without snake_case", () => {
    expect(presentOrderState("supplier_assigned").label).toBe("Needs decision");
    expect(presentOrderState("supplier_accepted").label).toBe("Accepted");
    expect(presentOrderState("awaiting_checkout")).toMatchObject({ label: "Waiting for payment", tone: "warning" });
    expect(presentOrderState("awaiting_initial_payment")).toMatchObject({ label: "Waiting for payment", tone: "warning" });
    expect(presentOrderState("initial_payment_review")).toMatchObject({ label: "Checking payment", tone: "info" });
    expect(presentOrderState("awaiting_downpayment").label).toBe("Awaiting downpayment");
    expect(presentOrderState("ready_for_dispatch").label).toBe("Ready for pickup");
    expect(presentOrderState("supplier_assigned").label).not.toMatch(/_/);
  });

  it("always pairs tone with an icon name", () => {
    const p = presentOrderState("production");
    expect(p.tone).toBeTruthy();
    expect(p.icon).toBeTruthy();
  });

  it("has plain language for every v2 state a shop can reach", () => {
    const states = [
      "supplier_assigned",
      "awaiting_downpayment",
      "downpayment_review",
      "payment_authorized",
      "production",
      "supplier_self_qc",
      "ready_for_dispatch",
      "rider_assigned",
      "picked_up",
      "out_for_delivery",
      "delivered",
      "issue_window_open",
      "completed",
      "payout_released",
    ];
    for (const state of states) {
      expect(presentOrderState(state).label).not.toMatch(/_/);
    }
  });
});

describe("payment on an accepted job", () => {
  const installment = (status: Installment["status"], amountMinor: number): Installment => ({
    amountMinor,
    method: status === "not_required" ? null : "qr_manual",
    status,
    submittedAt: null,
    confirmedAt: null,
    confirmationSource: null,
  });

  it("says the client paid in full when the order was paid 100% up front", () => {
    const fullUpfront = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      downpaymentMinor: 112500,
      balanceMinor: 0,
      payments: { initial: installment("confirmed", 112500), final_online: installment("not_required", 0) },
    });
    expect(presentJobStatus(fullUpfront)).toMatchObject({ label: "Client paid in full", tone: "success" });
    expect(presentOrderState("payment_authorized", fullUpfront).label).toBe("Client paid in full");
  });

  it("reads any one paid-in-full signal, as the client app does", () => {
    const initial = installment("confirmed", 112500);
    const partial = { id: "o1", state: "payment_authorized", payments: { initial } } as const;
    expect(presentJobStatus(job({ ...partial, downpaymentPercent: 100 })).label).toBe("Client paid in full");
    expect(presentJobStatus(job({ ...partial, balanceMinor: 0 })).label).toBe("Client paid in full");
    expect(
      presentJobStatus(job({ ...partial, payments: { initial, balance: installment("not_required", 0) } })).label,
    ).toBe("Client paid in full");
  });

  it("says the payment was sent, not paid in full, until GRIDGO confirms it (gridgo-supplier#350)", () => {
    // An Express QR receipt under the review limit releases the shop before
    // Operations checks it: the order is payment_authorized, the money is not.
    const sent = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      balanceMinor: 0,
      payments: { initial: installment("pending_confirmation", 14650) },
    });
    expect(presentJobStatus(sent)).toMatchObject({ label: "Payment sent, awaiting confirmation", tone: "info" });
    expect(presentJobStatus(sent).label).not.toMatch(/paid in full/i);
    const confirmed = job({ ...sent, payments: { initial: installment("confirmed", 14650) } });
    expect(presentJobStatus(confirmed).label).toBe("Client paid in full");
  });

  it("never says paid while the in-app payment has not arrived, a receipt was rejected included", () => {
    // Operations rejected an early-release receipt: the installment goes back
    // to not_submitted and the order stays payment_authorized.
    const rejected = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      balanceMinor: 0,
      paymentMethod: "qr_manual",
      payments: { initial: installment("not_submitted", 14650) },
    });
    expect(presentJobStatus(rejected)).toMatchObject({ label: "Payment not received yet", tone: "warning" });
    const split = job({ ...rejected, downpaymentPercent: 75, balanceMinor: 3000 });
    expect(presentJobStatus(split).label).toBe("Payment not received yet");
  });

  it("reads the legacy downpayment alias the same way as initial", () => {
    const legacy = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      payments: { downpayment: installment("pending_confirmation", 14650) },
    });
    expect(presentJobStatus(legacy).label).toBe("Payment sent, awaiting confirmation");
    const confirmed = job({ ...legacy, payments: { downpayment: installment("confirmed", 14650) } });
    expect(presentJobStatus(confirmed).label).toBe("Client paid in full");
  });

  it("says cash is to collect at pickup, never paid, until the cash is taken", () => {
    const cash = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      balanceMinor: 0,
      paymentMethod: "counter_cash",
      payments: { initial: { ...installment("not_submitted", 14650), method: "cash" } },
    });
    expect(presentJobStatus(cash)).toMatchObject({ label: "Cash to collect at pickup" });
  });

  it("never claims payment when the payload carries no payment status (Staff reads, older payloads)", () => {
    const bare = job({ id: "o1", state: "payment_authorized", downpaymentPercent: 100, balanceMinor: 0 });
    expect(presentJobStatus(bare)).toMatchObject({ label: "Ready to start", tone: "info" });
    expect(presentJobStatus(job({ ...bare, downpaymentPercent: 75 })).label).toBe("Ready to start");
    expect(presentOrderState("payment_authorized").label).toBe("Ready to start");
  });

  it("never reads an initial installment marked not_required as paid", () => {
    const odd = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 100,
      payments: { initial: installment("not_required", 0) },
    });
    expect(presentJobStatus(odd).label).toBe("Ready to start");
    const legacy = job({ ...odd, payments: { initial: installment("legacy_confirmed", 14650) } });
    expect(presentJobStatus(legacy).label).toBe("Client paid in full");
  });

  it("says cash to the rider, never pickup, on a cash-on-delivery order not yet paid", () => {
    const cod = job({
      id: "o1",
      state: "payment_authorized",
      fulfillmentMode: "delivery",
      paymentMethod: "cash",
      payments: { initial: { ...installment("not_submitted", 14650), method: "cash" } },
    });
    expect(presentJobStatus(cod).label).toBe("Cash to the rider");
  });

  it("keeps \"Downpayment in\" for a real 75% downpayment", () => {
    const split = job({
      id: "o1",
      state: "payment_authorized",
      downpaymentPercent: 75,
      payments: { initial: installment("confirmed", 84375), final_online: installment("not_submitted", 28125) },
    });
    expect(presentJobStatus(split).label).toBe("Downpayment in");
  });

  it("never puts an amount in the label", () => {
    const fullUpfront = job({ id: "o1", state: "payment_authorized", downpaymentPercent: 100 });
    expect(presentJobStatus(fullUpfront).label).not.toMatch(/\d|₱|PHP/);
  });
});

describe("actionsForJob", () => {
  it("offers accept and decline only when assigned", () => {
    const actions = actionsForJob(job({ id: "a", state: "supplier_assigned" }));
    expect(actions.map((a) => a.kind)).toEqual(["accept", "decline"]);
    expect(actions.filter((a) => a.primary)).toHaveLength(1);
    expect(actions.find((a) => a.kind === "decline")?.destructive).toBe(true);
  });

  it("has nothing for the shop to do while the client pays", () => {
    expect(primaryAction(job({ id: "b", state: "awaiting_downpayment" }))).toBeNull();
    expect(primaryAction(job({ id: "c", state: "downpayment_review" }))).toBeNull();
  });

  it("starts production once the downpayment is confirmed", () => {
    expect(primaryAction(job({ id: "d", state: "payment_authorized" }))?.label).toBe(
      "Start production",
    );
  });

  /**
   * The whole point of the v2 model: half the job's money waits on a photo, so
   * that photo outranks walking the job forward without it.
   */
  it("puts an owed proof ahead of the forward step, and keeps both", () => {
    const actions = actionsForJob(job({ id: "e", state: "production" }));
    expect(actions.map((a) => a.kind)).toEqual(["add_proof", "ready_for_pickup"]);
    expect(actions[0].primary).toBe(true);
    expect(actions[0].milestoneCode).toBe("printing");
    // Filing a proof is not a transition — it moves money, not state.
    expect(actions[0].targetState).toBeNull();
    // Exactly one primary, so the screen keeps one yellow control.
    expect(actions.filter((a) => a.primary)).toHaveLength(1);
  });

  it("asks a plan-2 job for its start-of-production proof, and nothing about printing", () => {
    const actions = actionsForJob(
      job({ id: "e2", state: "production", payoutPlanVersion: 2, payoutMilestones: escrow() }),
    );
    expect(actions.map((a) => a.kind)).toEqual(["add_proof", "ready_for_pickup"]);
    expect(actions[0].label).toBe("Add start-of-production proof");
    expect(actions[0].milestoneCode).toBe("production_started");
    expect(actions[0].consequence).toMatch(/^GRIDGO releases 40% of your earnings/);
  });

  it("owes a plan-2 job no packing proof once the start is filed", () => {
    const actions = actionsForJob(
      job({
        id: "f2",
        state: "production",
        payoutPlanVersion: 2,
        payoutMilestones: escrow({ production_started: "pof_attached" }),
      }),
    );
    expect(actions.map((a) => a.kind)).toEqual(["ready_for_pickup"]);
    expect(actionsForJob(job({ id: "f3", state: "ready_for_dispatch", payoutPlanVersion: 2, payoutMilestones: escrow({ production_started: "pof_attached" }) }))).toEqual([]);
  });

  it("keeps the legacy proof labels", () => {
    expect(primaryAction(job({ id: "e3", state: "production" }))?.label).toBe("Add printing proof");
  });

  it("asks for the packing proof once printing is filed", () => {
    const actions = actionsForJob(
      job({ id: "f", state: "supplier_self_qc", payoutMilestones: milestones({ printing: "pof_attached" }) }),
    );
    expect(actions[0].kind).toBe("add_proof");
    expect(actions[0].milestoneCode).toBe("packaging_qc");
  });

  it("moves production directly to rider pickup once evidence is filed", () => {
    expect(primaryAction(filed({ id: "g", state: "production" }))?.targetState).toBe(
      "ready_for_dispatch",
    );
    expect(primaryAction(filed({ id: "h", state: "supplier_self_qc" }))?.targetState).toBe(
      "ready_for_dispatch",
    );
  });

  it("still offers an unfiled proof after the job has left the floor", () => {
    const actions = actionsForJob(job({ id: "i", state: "rider_assigned" }));
    expect(actions.map((a) => a.kind)).toEqual(["add_proof"]);
  });

  it("offers nothing once every proof is filed and the job has moved on", () => {
    expect(actionsForJob(filed({ id: "j", state: "ready_for_dispatch" }))).toEqual([]);
    expect(actionsForJob(filed({ id: "k", state: "completed" }))).toEqual([]);
  });

  /** A claim freezes the payout; filing more evidence would change nothing. */
  it("stops asking for evidence while a claim holds the payout", () => {
    expect(actionsForJob(job({ id: "l", state: "production", payoutHold: true }))).toEqual([
      expect.objectContaining({ kind: "ready_for_pickup", primary: true }),
    ]);
  });

  it("never offers the retired proof loop or a payment request", () => {
    const kinds = new Set(
      [
        "supplier_assigned",
        "awaiting_downpayment",
        "payment_authorized",
        "production",
        "supplier_self_qc",
        "ready_for_dispatch",
      ].flatMap((state) => actionsForJob(job({ id: state, state })).map((a) => a.kind)),
    );
    expect(kinds.has("send_proof" as never)).toBe(false);
    expect(kinds.has("request_payment" as never)).toBe(false);
  });
});

describe("job urgency helpers", () => {
  it("flags awaiting decision and production pipeline", () => {
    expect(isAwaitingDecision(job({ id: "a", state: "supplier_assigned" }))).toBe(true);
    expect(isInProductionPipeline(job({ id: "b", state: "production" }))).toBe(true);
    expect(isInProductionPipeline(job({ id: "c", state: "awaiting_downpayment" }))).toBe(false);
  });

  /** Ranking moved to `lib/homeBoard` — one ordering, tested there. */
  it("knows when nothing needs supplier action", () => {
    expect(needsSupplierAction(filed({ id: "x", state: "ready_for_dispatch" }))).toBe(false);
    expect(needsSupplierAction(job({ id: "y", state: "awaiting_downpayment" }))).toBe(false);
  });
});

describe("what a job under Needs you is tagged with (UX review S-05)", () => {
  it("names the thing the shop has to do, never the job's state", () => {
    // A completed job that still owes its start-of-production photo.
    expect(needsYouTag(job({ id: "c", state: "completed", payoutPlanVersion: 2, payoutMilestones: escrow() }))).toBe(
      "Photo needed",
    );
    expect(needsYouTag(job({ id: "a", state: "supplier_assigned" }))).toBe("Accept or decline");
  });

  it("has no tag when nothing needs the shop", () => {
    expect(needsYouTag(filed({ id: "x", state: "ready_for_dispatch" }))).toBeNull();
  });
});

describe("timeline presentation", () => {
  it.each([undefined, null, 42, true, {}, [], "", "   "])(
    "uses a neutral label when the actor is missing or malformed: %p",
    (by) => {
      expect(presentTimelineActor(by)).toBe("GRIDGO");
    },
  );

  it("names known actors without exposing raw ids as the only label", () => {
    expect(presentTimelineActor("user_supplier")).toBe("You");
    expect(presentTimelineActor("system")).toBe("GRIDGO");
    expect(presentTimelineActor("user_client")).toBe("Client");
  });

  /**
   * Seen on a real job: the platform composes a failed-pickup note from the
   * rider's check codes, so "Pickup blocked and escalated: visible_defects"
   * put a snake_case identifier on a shop's timeline.
   */
  it("translates the platform's pickup check codes out of a note", () => {
    const note = presentTimelineNote(
      "Pickup blocked and escalated: visible_defects, packaging_integrity",
    );
    expect(note).not.toMatch(/_/);
    expect(note).toContain("visible defects");
    expect(note).toContain("the packing");
  });

  it("leaves a note a person wrote alone", () => {
    const written = "Colours matched the proof; packed flat in two tubes.";
    expect(presentTimelineNote(written)).toBe(written);
  });

  it("covers every one of the rider's six checks", () => {
    const codes = [
      "quantity_match",
      "specification_match",
      "visible_defects",
      "packaging_integrity",
      "documentation",
      "supplier_sign_off",
    ];
    expect(presentTimelineNote(`Pickup blocked and escalated: ${codes.join(", ")}`)).not.toMatch(
      /_/,
    );
  });
});

describe("action copy", () => {
  it("gives every action a consequence and a matching result label", () => {
    for (const state of [
      "supplier_assigned",
      "payment_authorized",
      "production",
      "supplier_self_qc",
    ]) {
      for (const action of actionsForJob(job({ id: state, state }))) {
        expect(action.consequence.length).toBeGreaterThan(0);
        expect(action.label).not.toMatch(/_/);
        expect(action.resultLabel).not.toMatch(/_/);
      }
    }
  });
});

describe("routeForAction", () => {
  it("sends every action to its own flow screen", () => {
    expect(routeForAction("accept")).toBe("/job/[id]/accept");
    expect(routeForAction("decline")).toBe("/job/[id]/decline");
    expect(routeForAction("add_proof")).toBe("/job/[id]/fulfilment");
    expect(routeForAction("ready_for_pickup")).toBe("/job/[id]/handoff");
  });

  it("sends plain stage moves to the shared update screen", () => {
    expect(routeForAction("start_production")).toBe("/job/[id]/advance");
  });
});

describe("findAction", () => {
  it("only finds an action that is valid in the job's current state", () => {
    // Accepting moves the job straight to production being payable. There is
    // no quote step: the client bought this shop's listing at its own price
    // and was given a date before the job ever arrived here.
    expect(findAction(job({ id: "a", state: "supplier_assigned" }), "accept")?.targetState).toBe(
      "payment_authorized",
    );
    expect(findAction(job({ id: "b", state: "production" }), "accept")).toBeNull();
  });
});

describe("journeyIndex", () => {
  it("moves forward through the shop's sequence", () => {
    const order = [
      "supplier_assigned",
      "awaiting_downpayment",
      "payment_authorized",
      "supplier_self_qc",
      "ready_for_dispatch",
      "delivered",
      "completed",
    ];
    expect(order.map(journeyIndex)).toEqual([0, 1, 2, 2, 3, 4, 5]);
  });

  it("keeps the payment round trip on one step rather than going backwards", () => {
    expect(journeyIndex("downpayment_review")).toBe(journeyIndex("awaiting_downpayment"));
    expect(journeyIndex("awaiting_initial_payment")).toBe(journeyIndex("awaiting_downpayment"));
    expect(journeyIndex("initial_payment_review")).toBe(journeyIndex("awaiting_downpayment"));
    expect(journeyIndex("awaiting_checkout")).toBe(journeyIndex("awaiting_downpayment"));
    expect(journeyIndex("production")).toBe(journeyIndex("payment_authorized"));
  });

  it("covers every step so the track never has a gap", () => {
    expect(JOB_JOURNEY).toHaveLength(6);
    expect(journeyIndex("approved_for_matching")).toBe(-1);
  });

  it("has no step for the retired proof round trip", () => {
    expect(journeyIndex("supplier_proof_review")).toBe(-1);
    expect(journeyIndex("awaiting_payment")).toBe(-1);
  });
});

describe("waitingOn", () => {
  it("names whose move it is when the shop has nothing to do", () => {
    expect(waitingOn("awaiting_downpayment").title).toContain("client");
    expect(waitingOn("awaiting_initial_payment").title).toContain("client");
    expect(waitingOn("awaiting_initial_payment").body).toMatch(/do not start printing/i);
    expect(waitingOn("initial_payment_review").title).toContain("GRIDGO");
    expect(waitingOn("downpayment_review").title).toContain("GRIDGO");
    expect(waitingOn("ready_for_dispatch").title).toContain("rider");
  });

  it("speaks of retention only on a legacy job", () => {
    expect(waitingOn("issue_window_open", 1).body).toMatch(/Retention releases/);
    expect(waitingOn("issue_window_open", 2).body).not.toMatch(/retention/i);
    expect(waitingOn("delivered").body).toMatch(/last part of your earnings/);
  });

  it("never leaks a state string into the copy", () => {
    for (const state of [
      "supplier_accepted",
      "awaiting_downpayment",
      "downpayment_review",
      "ready_for_dispatch",
      "picked_up",
      "completed",
      "something_unmapped",
    ]) {
      const result = waitingOn(state);
      expect(result.title).not.toMatch(/_/);
      expect(result.body).not.toMatch(/_/);
    }
  });
});

describe("jobs the shop let go or that wait on a deadline answer", () => {
  const window = {
    assignedAt: "2026-10-05T06:00:00.000Z",
    deadlineAt: "2026-10-05T07:00:00.000Z",
    workingMinutes: 60,
    status: "pending" as const,
  };

  it("keeps Accept and Decline while the hour to answer runs", () => {
    const order = job({ id: "o1", state: "supplier_assigned", shopAcceptance: window });
    expect(actionsForJob(order, new Date("2026-10-05T06:30:00.000Z")).map((a) => a.kind)).toEqual([
      "accept",
      "decline",
    ]);
  });

  it("offers nothing once the hour has run out", () => {
    const order = job({ id: "o1", state: "supplier_assigned", shopAcceptance: window });
    expect(actionsForJob(order, new Date("2026-10-05T07:00:01.000Z"))).toEqual([]);
  });

  it("offers nothing on a job the shop let go, whatever its old state", () => {
    const order = job({
      id: "o1",
      state: "production",
      shopAcceptance: { ...window, status: "cancelled" },
      shopRecovery: { id: "shop_event_1", status: "awaiting_client" },
      payoutMilestones: milestones(),
    });
    expect(actionsForJob(order)).toEqual([]);
    expect(presentJobStatus(order)).toMatchObject({ label: "Cancelled by you", icon: "circle-x" });
  });

  it("treats a job the client moved to this shop as this shop's own", () => {
    const order = job({
      id: "o1",
      state: "supplier_assigned",
      shopAcceptance: { ...window, deadlineAt: "2099-01-01T00:00:00.000Z" },
      shopRecovery: { id: "shop_event_1", status: "accepted" },
    });
    expect(actionsForJob(order).map((a) => a.kind)).toEqual(["accept", "decline"]);
  });

  it("pauses the job while a declined deadline request is being sorted out", () => {
    const order = job({
      id: "o1",
      state: "production",
      rescheduleRequest: {
        id: "resched_1",
        orderId: "o1",
        reason: "Laminator",
        status: "declined",
        requestedAt: "2026-10-05T06:00:00.000Z",
        expiresAt: "2026-10-06T06:00:00.000Z",
        answeredAt: "2026-10-05T08:00:00.000Z",
        resolution: "rematch_offered",
        workHeld: true,
        originalReadyBy: "2026-10-07T09:00:00.000Z",
        proposedReadyBy: "2026-10-09T09:00:00.000Z",
      },
    });
    expect(actionsForJob(order)).toEqual([]);
    expect(presentJobStatus(order).label).toBe("Paused");
  });

  it("declines through its own route, with a reason, not a transition", () => {
    const order = job({ id: "o1", state: "supplier_assigned" });
    expect(findAction(order, "decline")?.targetState).toBeNull();
  });

  it("lets a refund speak over a recovery, with or without a readiness list", () => {
    const readiness = {
      transitionReadiness: { ready_for_dispatch: { allowed: true, missing: [] } },
    } as const;
    for (const extra of [{}, readiness]) {
      const paused = job({
        id: "o1",
        state: "production",
        refundHold: true,
        shopRecovery: { id: "e1", status: "awaiting_client" },
        shopAcceptance: { ...window, status: "cancelled" },
        ...extra,
      });
      expect(actionsForJob(paused)).toEqual([]);
      expect(presentJobStatus(paused).label).toBe("Paused for refund");
    }
  });

  it("lets a held deadline speak over a failed counter check", () => {
    const order = job({
      id: "o1",
      state: "rider_assigned",
      pickupChecklist: {
        status: "failed_escalated",
        checks: [],
        evidenceFileIds: [],
        failureNote: null,
        completedAt: null,
        completedBy: null,
        escalationId: "esc",
      },
      rescheduleRequest: {
        id: "resched_1",
        orderId: "o1",
        reason: "Laminator",
        status: "declined",
        requestedAt: "2026-10-05T06:00:00.000Z",
        expiresAt: "2026-10-06T06:00:00.000Z",
        answeredAt: "2026-10-05T08:00:00.000Z",
        resolution: null,
        workHeld: true,
        originalReadyBy: "2026-10-07T09:00:00.000Z",
        proposedReadyBy: "2026-10-09T09:00:00.000Z",
      },
    });
    expect(actionsForJob(order)).toEqual([]);
    expect(presentJobStatus(order).label).toBe("Paused");
  });
});

describe("the newer handover (rider packs, docs/SHOP_HANDOVER_API.md)", () => {
  const SENT = { at: "2026-10-15T02:00:00.000Z", supplierId: "user_supplier", photoFileIds: ["f1"] };
  const v2 = (partial: Partial<Order> & Pick<Order, "id" | "state">) =>
    job({ handoverFlow: "rider_packs", payoutMilestones: escrow({ production_started: "released" }), ...partial });

  it("asks for finished photos in production, never a packing photo or a packing step", () => {
    const order = v2({
      id: "o1",
      state: "production",
      productionProgress: { status: "waiting_for_photo", photos: [] },
      packingProgress: { status: "waiting_for_photo", photos: [] },
    });
    const actions = actionsForJob(order);
    expect(actions.map((a) => a.kind)).toEqual(["send_finished_photos"]);
    expect(actions[0]).toMatchObject({ label: "Send finished photos", primary: true, targetState: null });
    expect(routeForAction("send_finished_photos")).toBe("/job/[id]/finished");
  });

  it("puts an owed proof first and the finished photos second", () => {
    const order = v2({ id: "o1", state: "production", payoutMilestones: escrow() });
    expect(actionsForJob(order).map((a) => [a.kind, a.primary])).toEqual([
      ["add_proof", true],
      ["send_finished_photos", false],
    ]);
  });

  it("offers nothing forward while GRIDGO reviews, and says the clock is paused", () => {
    const order = v2({ id: "o1", state: "supplier_self_qc", shopHandover: { finished: SENT, review: null } });
    expect(actionsForJob(order)).toEqual([]);
    expect(presentJobStatus(order).label).toBe("GRIDGO reviewing");
    expect(waitingOn("supplier_self_qc", 2, "rider_packs").body).toMatch(/production time is paused/);
  });

  it("offers Ready for rider pickup once approved, and tells the shop not to pack", () => {
    const order = v2({
      id: "o1",
      state: "supplier_self_qc",
      shopHandover: { finished: SENT, review: { at: "2026-10-15T03:00:00.000Z", decision: "approved", note: "" } },
    });
    const [step] = actionsForJob(order);
    expect(step).toMatchObject({ kind: "ready_for_pickup", label: "Ready for rider pickup", targetState: "ready_for_dispatch" });
    expect(step.consequence).toContain("Prepare packing materials. Do not pack yet; the rider checks the unpacked items first.");
    expect(presentJobStatus(order).label).toBe("Approved");
  });

  it("leads with Ready for rider pickup once approved, with an owed proof second (e2e dev run, 6 Dec)", () => {
    const order = v2({
      id: "o1",
      state: "supplier_self_qc",
      payoutMilestones: escrow(),
      shopHandover: { finished: SENT, review: { at: "2026-10-15T03:00:00.000Z", decision: "approved", note: "" } },
    });
    expect(actionsForJob(order).map((a) => [a.kind, a.primary])).toEqual([
      ["ready_for_pickup", true],
      ["add_proof", false],
    ]);
    expect(primaryAction(order)?.label).toBe("Ready for rider pickup");
  });

  it("asks for new photos after a review sent back", () => {
    const rejected = { at: "2026-10-15T03:00:00.000Z", decision: "rejected", note: "Reprint two copies" };
    const order = v2({
      id: "o1",
      state: "production",
      shopHandover: { finished: null, review: rejected, attempts: [{ finished: SENT, review: rejected }] },
    });
    expect(primaryAction(order)?.label).toBe("Send new finished photos");
    expect(presentJobStatus(order)).toMatchObject({ label: "Needs a fix", tone: "warning" });
  });

  it("follows the counter: the rider checks, the shop packs, the shop signs", () => {
    const base = { id: "o1", state: "rider_assigned", riderId: "user_rider" } as const;
    expect(presentJobStatus(v2(base)).label).toBe("Rider assigned");
    const inspected = { status: "inspected", inspectionId: "i1", completedAt: "2026-10-15T05:00:00.000Z" };
    const packing = v2({ ...base, pickupChecklist: inspected });
    expect(presentJobStatus(packing).label).toBe("Pack it now");
    expect(waitingOnJob(packing).title).toBe("Pack it now, in front of the rider");
    const signing = v2({
      ...base,
      pickupChecklist: inspected,
      shopHandover: { packingPhotos: [{ at: "2026-10-15T05:10:00.000Z", fileId: "p", inspectionId: "i1" }] },
    });
    expect(presentJobStatus(signing).label).toBe("Sign to hand over");
    expect(waitingOnJob(signing).title).toBe("Sign on the rider's phone");
  });

  it("leaves a legacy job on the packing photo and Package for pickup", () => {
    const legacy = filed({
      id: "o1",
      state: "production",
      handoverFlow: "legacy",
      productionProgress: { status: "photos_available", photos: [{ fileId: "f", at: null }] },
      packingProgress: { status: "photos_available", photos: [{ fileId: "p", at: null }] },
    });
    expect(primaryAction(legacy)?.label).toBe("Package for pickup");
    expect(presentTimelineState("supplier_self_qc")).toBe("Packaging");
    expect(presentTimelineState("supplier_self_qc", "rider_packs")).toBe("Finished, with GRIDGO");
    expect(journeyLabel("production")).toBe("Production & packing");
    expect(journeyLabel("pickup", "rider_packs")).toBe("Pickup & packing");
  });
});

it.each([
  [true, "GRIDGO refunds the client in full."],
  [false, "It goes to the next nearest shop."],
] as const)("describes the Express decline outcome (held %s)", (held, expected) => {
  const order = job({
    id: "express",
    state: "supplier_assigned",
    orderType: "express",
    heldPayment: held ? { status: "held" } : undefined,
  });
  expect(actionsForJob(order).find((action) => action.kind === "decline")?.consequence).toBe(expected);
});
