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

/* What gridgo-api 34039d6 sends the Owner (`publicOrderFor`) for each kind of job. */
const OWNER: Record<string, Partial<api.Order>> = {
  cod: {
    paymentMethod: "cash", paymentStatus: "cash_due", fulfillmentMode: "delivery",
    payments: { initial: installment({ method: "cash" }) }, ...({ cash: { method: "cash", status: "due", version: 1 } } as object),
    clientPayment: { methods: ["cash_to_rider"], settlement: "staged" },
  },
  counterCash: {
    paymentMethod: "counter_cash", paymentStatus: "cash_due", fulfillmentMode: "pickup",
    payments: { initial: installment({ method: "cash" }) }, clientPayment: { methods: ["counter_cash"], settlement: "daily" },
  },
  qrPending: {
    paymentMethod: "qr_manual", paymentStatus: "pending_confirmation", fulfillmentMode: "delivery",
    payments: { initial: installment({ status: "pending_confirmation", submittedAt: "2026-12-18T00:05:00Z" }) },
  },
  qrConfirmed: {
    paymentMethod: "qr_manual", paymentStatus: "paid", fulfillmentMode: "delivery",
    payments: { initial: installment({ status: "confirmed", confirmationSource: "qr_review", confirmedAt: "2026-12-18T00:10:00Z" }) },
    heldPayment: { status: "held", releaseDueAt: null },
  },
};

/* The Staff/Manager projection (`staffOrderProjection`): no installments, the method, a hold only when held. */
const STAFF: Record<string, Partial<api.Order>> = {
  cod: { paymentMethod: "cash", fulfillmentMode: "delivery" },
  counterCash: { paymentMethod: "cash", fulfillmentMode: "pickup" },
  qrPending: { paymentMethod: "qr_manual", fulfillmentMode: "delivery" },
  qrConfirmed: { paymentMethod: "qr_manual", fulfillmentMode: "delivery", heldPayment: { status: "held" } },
};

const OWNER_PROMISE = "Accepting confirms your shop can run it by the date below.";
const STAFF_PROMISE = "Accepting confirms the shop can run it by the date below.";
const CHOSE = "The client chose this from your board, at your price.";

const CASES = [
  ["cod", "The client pays in cash when the rider delivers it."],
  ["counterCash", "The client pays in cash at pickup."],
  ["qrPending", "The client's payment is being checked."],
  ["qrConfirmed", "The client has paid."],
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

describe("Accept this job says paid only when GRIDGO has the money", () => {
  for (const [kind, line] of CASES) {
    it(`Owner, ${kind}`, async () => {
      staffAs("owner");
      const tree = await lede({ ...base, ...OWNER[kind] } as api.Order);
      expect(tree).toContain(`${CHOSE} ${line} ${OWNER_PROMISE}`);
      if (kind !== "qrConfirmed") expect(tree).not.toMatch(/has paid|already paid/);
    });
  }

  for (const role of ["staff", "manager"] as const) {
    for (const [kind, line] of CASES) {
      it(`${role}, ${kind}`, async () => {
        staffAs(role);
        const tree = await lede({ ...base, ...STAFF[kind] } as api.Order);
        if (kind === "qrPending") {
          // A Staff read carries no installment, so a payment GRIDGO does not hold claims nothing.
          expect(tree).toContain(`"${STAFF_PROMISE}"`);
        } else {
          expect(tree).toContain(`${line} ${STAFF_PROMISE}`);
        }
        if (kind !== "qrConfirmed") expect(tree).not.toMatch(/has paid|already paid/);
      });
    }
  }
});

describe("Express cash", () => {
  // Every Express job answers on its own short flow, which names no payment at all.
  for (const role of ["owner", "staff"] as const) {
    it(`${role}: claims no payment on an Express cash pickup`, async () => {
      staffAs(role);
      const order = {
        ...base,
        orderType: "express",
        ...(role === "owner" ? OWNER.counterCash : STAFF.counterCash),
      } as api.Order;
      (api.getOrder as jest.Mock).mockResolvedValue(order);
      const view = await render(<AcceptJobScreen />);
      await screen.findByText("New Express job");
      expect(JSON.stringify(view.toJSON())).not.toMatch(/has paid|already paid|paid in app/i);
      await view.unmount();
    });
  }
});
