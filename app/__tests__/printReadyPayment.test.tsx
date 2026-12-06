import { act, fireEvent, render, screen } from "@testing-library/react-native";

import PrintScreen from "@/app/job/[id]/print";
import { ExpressJobCard } from "@/components/express/ExpressJobCard";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import { setLiveOwner } from "@/lib/live";
import { READY_WAITS_ON_PAYMENT, readyWaitsOnPayment } from "@/lib/payment";
import owner from "@/lib/__tests__/fixtures/expressProductionOwner.json";

/**
 * "It's ready" on an accept-first Express delivery whose payment GRIDGO has
 * not confirmed (e2e dev run 6 Dec, shots 035–037): GRIDGO answers
 * `409 payment_required`, and the tap used to do nothing on screen because the
 * reload that followed blanked the screen and dropped the refusal with it.
 */
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_pay" }),
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  scopedArtworkUrl: jest.fn(async () => "https://storage.example/page-1.png"),
  getOrder: jest.fn(),
  transitionOrder: jest.fn(),
  listNotifications: jest.fn(async () => []),
}));

function job(status: string, extra: Record<string, unknown> = {}): api.Order {
  return {
    ...owner,
    id: "ord_pay",
    state: "production",
    fulfillmentMode: "delivery",
    payments: { ...owner.payments, initial: { ...owner.payments.initial, status } },
    shopAcceptance: { ...owner.shopAcceptance, deadlineAt: new Date(Date.now() + 60_000).toISOString() },
    expressOrder: { ...owner.expressOrder, status: "printing", acceptFlow: 2, ...extra },
  } as unknown as api.Order;
}

beforeEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
  setLiveOwner(null);
  setLiveOwner("supplier");
});

describe("readyWaitsOnPayment", () => {
  it("holds an accept-first delivery until GRIDGO confirms the payment", () => {
    expect(readyWaitsOnPayment(job("pending_confirmation"))).toBe(true);
    expect(readyWaitsOnPayment(job("not_submitted"))).toBe(true);
    expect(readyWaitsOnPayment(job("confirmed"))).toBe(false);
  });

  it("says nothing for a pickup, an older Express order, or a read without payments", () => {
    expect(readyWaitsOnPayment({ ...job("pending_confirmation"), fulfillmentMode: "pickup" } as api.Order)).toBe(false);
    const older = job("pending_confirmation");
    expect(readyWaitsOnPayment({ ...older, expressOrder: { ...(older.expressOrder as object), acceptFlow: undefined } } as unknown as api.Order)).toBe(false);
    expect(readyWaitsOnPayment({ ...older, payments: undefined } as unknown as api.Order)).toBe(false);
  });
});

describe("It's ready on the Print screen", () => {
  it("says the job waits on GRIDGO's payment check before the shop taps", async () => {
    jest.mocked(api.getOrder).mockResolvedValue(job("pending_confirmation"));
    await render(<PrintScreen />);
    expect(await screen.findByText(READY_WAITS_ON_PAYMENT)).toBeTruthy();
  });

  it("keeps GRIDGO's payment refusal on screen after the job is read again", async () => {
    // GRIDGO's own record may not say so yet: the refusal alone is enough.
    jest.mocked(api.getOrder).mockResolvedValue(job("confirmed"));
    jest.mocked(api.transitionOrder).mockRejectedValue(new ApiError(409, { error: "payment_required" }));
    await render(<PrintScreen />);
    const ready = await screen.findByTestId("print-ready");
    expect(screen.queryByText(READY_WAITS_ON_PAYMENT)).toBeNull();

    await act(async () => {
      fireEvent.press(ready);
    });

    expect(api.transitionOrder).toHaveBeenCalledWith("ord_pay", "ready_for_dispatch", expect.anything());
    expect(await screen.findByText(READY_WAITS_ON_PAYMENT)).toBeTruthy();
    expect(screen.getByTestId("print-ready")).toBeTruthy();
  });

  it("keeps any other refusal on screen too", async () => {
    jest.mocked(api.getOrder).mockResolvedValue(job("confirmed"));
    jest.mocked(api.transitionOrder).mockRejectedValue(new TypeError("Network request failed"));
    await render(<PrintScreen />);
    const ready = await screen.findByTestId("print-ready");

    await act(async () => {
      fireEvent.press(ready);
    });

    expect(await screen.findByText(/mark this job ready/)).toBeTruthy();
    expect(screen.getByTestId("print-ready")).toBeTruthy();
  });

  it("reads the job again while it waits, and the notice goes once the payment is confirmed", async () => {
    jest.useFakeTimers();
    jest.mocked(api.getOrder).mockResolvedValue(job("pending_confirmation"));
    await render(<PrintScreen />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(READY_WAITS_ON_PAYMENT)).toBeTruthy();
    const reads = jest.mocked(api.getOrder).mock.calls.length;

    jest.mocked(api.getOrder).mockResolvedValue(job("confirmed"));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000);
    });

    expect(jest.mocked(api.getOrder).mock.calls.length).toBeGreaterThan(reads);
    expect(screen.queryByText(READY_WAITS_ON_PAYMENT)).toBeNull();
    expect(screen.getByTestId("print-ready")).toBeTruthy();
  });
});

describe("It's ready on the Home card", () => {
  it("says the job waits on GRIDGO's payment check, and keeps a payment refusal in those words", async () => {
    await render(<ExpressJobCard job={job("pending_confirmation")} reload={jest.fn(async () => undefined)} staff={false} />);
    expect(screen.getByText(READY_WAITS_ON_PAYMENT)).toBeTruthy();
  });

  it("turns GRIDGO's payment refusal into the same notice, not a red line", async () => {
    jest.mocked(api.transitionOrder).mockRejectedValue(new ApiError(409, { error: "payment_required" }));
    await render(<ExpressJobCard job={job("confirmed")} reload={jest.fn(async () => undefined)} staff={false} />);
    expect(screen.queryByText(READY_WAITS_ON_PAYMENT)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByTestId("express-card-ready"));
    });
    expect(screen.getByText(READY_WAITS_ON_PAYMENT)).toBeTruthy();
  });
});
