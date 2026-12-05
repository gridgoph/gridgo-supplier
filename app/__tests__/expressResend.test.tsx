import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import DeclineJobScreen from "@/app/job/[id]/decline";
import * as api from "@/lib/api";
import { unpaidReplacementOutcome } from "@/lib/expressOrder";
import { invalidate, setLiveOwner } from "@/lib/live";
import { resetServerClock } from "@/lib/serverClock";
import { askConfirm } from "@/store/sheets";

import resendOwner from "@/lib/__tests__/fixtures/expressResendOwner.json";
import resendStaff from "@/lib/__tests__/fixtures/expressResendStaff.json";
import refundSuccessor from "@/lib/__tests__/fixtures/expressRefundSuccessorOwner.json";

/**
 * An unpaid same-shop resend against the shop's own projection
 * (gridgo-api#559 projects `fileReplacementResend`). Refusing it, or letting it
 * expire, hands the client their choices; the read that follows is a 403, and
 * the screen keeps only the outcome — no artwork, no controls. A successor
 * after a paid refund also carries `fileReplacement` but is an ordinary offer.
 */
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_resend" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  declineExpress: jest.fn(),
  scopedArtworkUrl: jest.fn(),
  listNotifications: jest.fn(async () => []),
}));
jest.mock("@/store/sheets", () => ({ ...jest.requireActual("@/store/sheets"), askConfirm: jest.fn() }));

const forbidden = new api.ApiError(403, { error: "forbidden" });

function offer(fixture: unknown, deadlineAt: string): api.Order {
  const order = structuredClone(fixture) as api.Order & { expressOrder: Record<string, unknown> };
  order.shopAcceptance = { ...order.shopAcceptance, deadlineAt } as api.Order["shopAcceptance"];
  order.expressOrder.acceptBy = deadlineAt;
  return order;
}
const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();

beforeEach(() => {
  jest.clearAllMocks();
  setLiveOwner(null);
  setLiveOwner("supplier");
  resetServerClock();
  jest.mocked(askConfirm).mockResolvedValue(true);
  jest.mocked(api.scopedArtworkUrl).mockResolvedValue("https://storage.example/current.png");
});

it("reads the resend marker from the shop's real projection, and not from a paid-refund successor", () => {
  expect(unpaidReplacementOutcome(offer(resendOwner, inMinutes(1)))).toMatch(/choose another printer or cancel/);
  expect(unpaidReplacementOutcome(offer(resendStaff, inMinutes(1)))).toMatch(/choose another printer or cancel/);
  expect(unpaidReplacementOutcome(offer(refundSuccessor, inMinutes(1)))).toBeNull();
});

describe.each([
  ["Owner", resendOwner],
  ["Staff", resendStaff],
])("an unpaid resend, as %s", (_who, fixture) => {
  it("keeps only the client's choices after refusing, when the next read is a 403", async () => {
    jest.mocked(api.getOrder).mockResolvedValueOnce(offer(fixture, inMinutes(1))).mockRejectedValue(forbidden);
    jest.mocked(api.declineExpress).mockResolvedValue({} as Awaited<ReturnType<typeof api.declineExpress>>);
    const view = await render(<DeclineJobScreen />);
    await fireEvent.press(await screen.findByText("Printer is down"));
    await fireEvent.press(screen.getByText("Refuse offer"));
    await act(async () => { invalidate("orders"); });
    await waitFor(() => expect(api.getOrder).toHaveBeenCalledTimes(2));

    expect(await screen.findByText("Offer refused")).toBeTruthy();
    expect(screen.getByText(/client can choose another printer or cancel/)).toBeTruthy();
    // Opened later from Alerts, the outcome still says which job it was.
    expect(screen.getByText((fixture as { title: string }).title)).toBeTruthy();
    expect(screen.queryByText("Refuse offer")).toBeNull();
    expect(screen.queryByText("Sent to another shop")).toBeNull();
    expect(screen.queryByLabelText(/page 1/)).toBeNull();
    await view.unmount();
  });

  it("says the offer closed when GRIDGO withdraws the live read after the deadline", async () => {
    jest.mocked(api.getOrder).mockResolvedValueOnce(offer(fixture, new Date(Date.now() + 150).toISOString()))
      .mockRejectedValue(forbidden);
    const view = await render(<DeclineJobScreen />);
    await screen.findByText("Printer is down");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    // No tap and no screen clock: the next live read is what ends it.
    await act(async () => { invalidate("orders"); });
    await waitFor(() => expect(api.getOrder).toHaveBeenCalledTimes(2));

    expect(await screen.findByText("Offer closed")).toBeTruthy();
    expect(screen.getByText(/client can choose another printer or cancel/)).toBeTruthy();
    expect(screen.queryByText("Refuse offer")).toBeNull();
    expect(screen.queryByText("Printer is down")).toBeNull();
    await view.unmount();
  });
});

it("treats a paid-refund successor as an ordinary offer: no client-choices promise", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(offer(refundSuccessor, inMinutes(1)));
  const view = await render(<DeclineJobScreen />);
  await fireEvent.press(await screen.findByText("Printer is down"));
  expect(screen.queryByText(/client can choose another printer or cancel/)).toBeNull();
  expect(screen.queryByText("Refuse offer")).toBeNull();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
  await view.unmount();
});
