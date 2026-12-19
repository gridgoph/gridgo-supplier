import { render, screen } from "@testing-library/react-native";
import AcceptJobScreen from "@/app/job/[id]/accept";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";

jest.mock("expo-router", () => ({
  router: { back: jest.fn() },
  Redirect: () => null,
  useLocalSearchParams: () => ({ id: "ord_1" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), getOrder: jest.fn() }));

const base: api.Order = {
  id: "ord_1", title: "Standard flyers", state: "supplier_assigned", timeline: [],
  clientId: "client_1", supplierId: "shop", riderId: null, productId: "product_1",
  quantity: 100, size: "A5", material: "Gloss", deadline: null,
  address: "Davao City", zone: "Davao", totalMinor: 10350, deliveryFeeMinor: 0,
  paymentMethod: null, paymentStatus: "unpaid", promisedDate: null, artworkName: null,
  createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z",
  supplierPriceMinor: 8000, payoutMilestones: [],
};

const installment = (partial: Partial<api.Installment>): api.Installment => ({
  amountMinor: 10350, method: "qr_manual", status: "not_submitted", submittedAt: null, confirmedAt: null,
  confirmationSource: null, ...partial,
});

/*
 * What gridgo-api 34039d6 sends the Owner (`publicOrderFor`). A regular checkout
 * sets no order-level `paymentMethod`; the installment carries the method.
 */
const OWNER: Record<string, Partial<api.Order>> = {
  cod: {
    paymentMethod: null, paymentStatus: "cash_due", fulfillmentMode: "delivery", payoutPlanVersion: 3 as never,
    payments: { initial: installment({ method: "cash" }) }, cash: { method: "cash", status: "due", version: 1 },
    clientPayment: { methods: ["cash_to_rider"], settlement: "staged" },
  },
  counterCash: {
    paymentMethod: "counter_cash", paymentStatus: "cash_due", fulfillmentMode: "pickup",
    payments: { initial: installment({ method: "cash" }) }, clientPayment: { methods: ["counter_cash"], settlement: "daily" },
  },
  qrPending: {
    paymentMethod: null, paymentStatus: "initial_payment_pending", fulfillmentMode: "delivery",
    payments: { initial: installment({ status: "pending_confirmation", submittedAt: "2026-12-18T00:05:00Z" }) },
  },
  qrNotSubmitted: {
    paymentMethod: null, paymentStatus: "unpaid", fulfillmentMode: "delivery", payments: { initial: installment({}) },
  },
  qrConfirmed: {
    paymentMethod: null, paymentStatus: "paid", fulfillmentMode: "delivery",
    payments: { initial: installment({ status: "confirmed", confirmationSource: "qr_review", confirmedAt: "2026-12-18T00:10:00Z" }) },
    heldPayment: { status: "held", releaseDueAt: null },
  },
  voucher: {
    paymentMethod: null, paymentStatus: "paid", fulfillmentMode: "delivery",
    payments: { initial: installment({ method: "gridgo_voucher", status: "confirmed", confirmationSource: "gridgo_voucher" }) },
  },
};

/* The Staff/Manager projection (`staffOrderProjection`): no installments, the method, a hold only when held. */
const STAFF: Record<string, Partial<api.Order>> = {
  cod: { paymentMethod: "cash", fulfillmentMode: "delivery" },
  counterCash: { paymentMethod: "cash", fulfillmentMode: "pickup" },
  qrPending: { paymentMethod: "qr_manual", fulfillmentMode: "delivery" },
  qrNotSubmitted: { paymentMethod: "qr_manual", fulfillmentMode: "delivery" },
  qrConfirmed: { paymentMethod: "qr_manual", fulfillmentMode: "delivery", heldPayment: { status: "held" } },
  voucher: { paymentMethod: "gridgo_voucher", fulfillmentMode: "delivery", heldPayment: { status: "held" } },
};

const OWNER_PROMISE = "Accepting confirms your shop can run it by the date below.";
const STAFF_PROMISE = "Accepting confirms the shop can run it by the date below.";
const CHOSE = "The client chose this from your board, at your price.";
const HELD = "GRIDGO is holding the client's payment.";
const STAFF_DELIVERY = "The rider pays your shop in cash when they collect the job. The client pays in cash when the rider delivers it.";
const PAID = "The client has paid.";

/* [kind, Owner line, Staff line (null: the read cannot tell, so no claim)] */
const CASES = [
  ["cod", "The client pays in cash when the rider delivers it.", STAFF_DELIVERY],
  ["counterCash", "The client pays in cash at pickup.", "The client pays in cash at pickup."],
  ["qrPending", "The client's payment is being checked.", null],
  ["qrNotSubmitted", "GRIDGO is waiting for the client's payment.", null],
  ["qrConfirmed", HELD, HELD],
  ["voucher", PAID, HELD],
] as const;

async function lede(order: api.Order, ready = "WHAT YOU ARE AGREEING TO") {
  (api.getOrder as jest.Mock).mockResolvedValue(order);
  const view = await render(<AcceptJobScreen />);
  await screen.findByText(ready);
  const tree = JSON.stringify(view.toJSON());
  await view.unmount();
  return tree;
}

function staffAs(role: "owner" | "staff" | "manager") {
  useSession.setState({ user: { id: "u_1", role: "supplier", shopRole: role } } as never);
}

afterEach(() => useSession.setState({ user: null }));

describe("Accept this job separates payment confirmation, holds and cash collection", () => {
  for (const [kind, line] of CASES) {
    it(`Owner, ${kind}`, async () => {
      staffAs("owner");
      const tree = await lede({ ...base, ...OWNER[kind] } as api.Order);
      expect(tree).toContain(`${CHOSE} ${line} ${OWNER_PROMISE}`);
      if (line !== PAID) expect(tree).not.toMatch(/has paid|already paid/);
    });
  }

  for (const role of ["staff", "manager"] as const) {
    for (const [kind, , line] of CASES) {
      it(`${role}, ${kind}`, async () => {
        staffAs(role);
        const tree = await lede({ ...base, ...STAFF[kind] } as api.Order);
        expect(tree).toContain(line ? `${line} ${STAFF_PROMISE}` : `"${STAFF_PROMISE}"`);
        expect(tree).not.toMatch(/has paid|already paid|YOUR SHOP PRICE|You earn|₱80/);
      });
    }
  }

  it("Owner: a confirmed QR without a hold still says paid", async () => {
    staffAs("owner");
    const tree = await lede({ ...base, ...OWNER.qrConfirmed, heldPayment: undefined });
    expect(tree).toContain(`${CHOSE} ${PAID} ${OWNER_PROMISE}`);
  });

  it.each(["final_online", "balance"])("names only the held downpayment with an outstanding %s", async (key) => {
    staffAs("owner");
    const tree = await lede({
      ...base, ...OWNER.qrConfirmed,
      paymentStatus: "partial",
      payments: {
        initial: installment({ amountMinor: 8000, status: "confirmed" }),
        [key]: installment({ amountMinor: 2350, status: "not_submitted" }),
      },
    });
    expect(tree).toContain("GRIDGO is holding the client's downpayment. A balance is still due.");
    expect(tree).not.toContain(PAID);
  });

  it("a pending receipt cannot establish a hold", async () => {
    staffAs("owner");
    const tree = await lede({ ...base, ...OWNER.qrPending, heldPayment: { status: "held" } });
    expect(tree).toContain("The client's payment is being checked.");
    expect(tree).not.toContain(HELD);
  });

  it("Staff: a confirmed QR job without a hold claims nothing", async () => {
    staffAs("staff");
    const tree = await lede({ ...base, paymentMethod: "qr_manual", fulfillmentMode: "delivery" } as api.Order);
    expect(tree).toContain(`"${STAFF_PROMISE}"`);
    expect(tree).not.toMatch(/has paid/);
  });

  it("a hold never turns a cash job, or an unreadable installment, into paid", async () => {
    staffAs("staff");
    for (const [method, mode, line] of [
      ["cash", "delivery", STAFF_DELIVERY],
      ["counter_cash", "pickup", "The client pays in cash at pickup."],
    ] as const) {
      const tree = await lede({ ...base, paymentMethod: method, fulfillmentMode: mode, heldPayment: { status: "held" } } as api.Order);
      expect(tree).toContain(`${line} ${STAFF_PROMISE}`);
      expect(tree).not.toMatch(/has paid/);
    }
    staffAs("owner");
    const odd = await lede({
      ...base, payments: { initial: installment({ status: "not_required" }) }, heldPayment: { status: "held" },
    } as api.Order);
    expect(odd).toContain(`${CHOSE} ${OWNER_PROMISE}`);
    expect(odd).not.toMatch(/has paid/);
  });
});

describe("How it reaches you", () => {
  it("on a cash delivery, says the rider pays the shop in cash, not GRIDGO in parts", async () => {
    staffAs("owner");
    const tree = await lede({ ...base, ...OWNER.cod } as api.Order);
    expect(tree).toContain("YOUR SHOP PRICE");
    expect(tree).not.toContain("YOU ARE PAID");
    expect(tree).toContain("The rider pays your shop in cash when they collect the job. GRIDGO sends no payout for it.");
    expect(tree).not.toMatch(/three parts|Operations releases each part/);
  });

  it("on counter cash, says the shop takes the client's cash", async () => {
    staffAs("owner");
    const tree = await lede({ ...base, ...OWNER.counterCash } as api.Order);
    expect(tree).toContain("Your shop takes the client's cash when they collect the job. GRIDGO sends no payout for it.");
    expect(tree).not.toMatch(/three parts/);
  });

  it("on an online job, keeps the plan's parts", async () => {
    staffAs("owner");
    const tree = await lede({ ...base, ...OWNER.qrConfirmed } as api.Order);
    expect(tree).toMatch(/In three parts as the job moves/);
    expect(tree).toContain("You will see what each is worth as soon as you accept.");
  });
});

describe("Express acceptance", () => {
  for (const role of ["owner", "staff"] as const) {
    const projection = role === "owner" ? OWNER : STAFF;
    it(`${role}: explains counter cash collection without claiming payment`, async () => {
      staffAs(role);
      const tree = await lede({ ...base, ...projection.counterCash, orderType: "express" }, "New Express job");
      expect(tree).toContain("Collect cash from the client at pickup.");
      expect(tree).not.toMatch(/has paid|already paid|paid in app/i);
      if (role === "staff") expect(tree).not.toMatch(/You earn|₱80|express-earn/);
    });

    it(`${role}: pending QR does not prompt a cash collection`, async () => {
      staffAs(role);
      const tree = await lede({
        ...base, ...projection.qrPending, orderType: "express", fulfillmentMode: "pickup",
      }, "New Express job");
      expect(tree).not.toMatch(/cash|has paid|already paid|paid in app/i);
    });
  }
});
