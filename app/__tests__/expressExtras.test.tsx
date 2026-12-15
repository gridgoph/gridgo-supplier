import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import AddExtraSheet from "@/app/express-extra";
import ExpressOfferScreen from "@/app/express-offer";
import * as api from "@/lib/api";
import { useExtraAgreements } from "@/store/expressExtras";
import { useSession } from "@/store/session";

/**
 * "+ Add extra" on the new-job alert (report 2F969819 screen 2.0.3): extras
 * the client agreed in chat, what the shop gets for accepting with them, and
 * the panel that adds one against the client's own message.
 */

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => ({ orderId: "ord_x", id: "ord_x" }),
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));
jest.mock("react-native-keyboard-controller", () => {
  const { View } = require("react-native");
  return { KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} /> };
});
jest.mock("@/hooks/useLiveRefresh", () => ({ useLiveRefresh: jest.fn() }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getFile: jest.fn(),
  getClientChat: jest.fn(),
  setExpressExtras: jest.fn(),
  acceptExpress: jest.fn(),
}));

const extras = {
  version: 1, applied: false, printingMinor: 10800, extrasMinor: 300, totalMinor: 13350,
  items: [{ label: "Staple by set", quantity: 3, unitPriceMinor: 100, amountMinor: 300, addedBy: "shop", marker: "added by shop" }],
};

const offer = (shopExtras: unknown = extras) => {
  const now = Date.now();
  return {
    id: "ord_x", title: "Express print", state: "supplier_assigned", timeline: [],
    createdAt: "2026-11-30T02:00:00Z", updatedAt: "2026-11-30T02:00:00Z",
    supplierPriceMinor: 10800, orderType: "express", fulfillmentMode: "pickup",
    shopAcceptance: {
      assignedAt: new Date(now - 30_000).toISOString(),
      deadlineAt: new Date(now + 30_000).toISOString(),
      windowSeconds: 60, status: "pending",
    },
    productionItems: [],
    expressOrder: {
      status: "sending", acceptFlow: 2, acceptWindowSeconds: 60, request: { attempt: 1 },
      ...(shopExtras ? { shopExtras } : {}),
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 3, colour: "bw", paper: "a4", sides: "one", layout: "fit_to_paper", note: "" }],
    },
  } as unknown as api.Order;
};

const clientMessage = {
  id: "11111111-2222-4333-8444-555555555555", senderLabel: "Client" as const, senderFirstName: null, systemEvent: null,
  hiddenAttachments: 0, body: "Pwede ba i-staple by set?", mine: false, createdAt: "2026-11-30T02:00:10Z", attachments: [],
};
const owner = { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User;

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner });
  useExtraAgreements.setState({ byOrder: {}, edits: {} });
  jest.mocked(api.getFile).mockResolvedValue({ originalFilename: "Sample-Quotation.pdf" } as never);
  jest.mocked(api.getClientChat).mockResolvedValue({
    chat: null,
    messages: [clientMessage],
    nextAfter: null,
  });
});

it("shows the extras agreed in chat and accepts for the printing plus extras", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("EXTRAS AGREED IN CHAT")).toBeTruthy();
  expect(screen.getByText("Staple by set")).toBeTruthy();
  expect(screen.getByText("3 × ₱1")).toBeTruthy();
  expect(screen.getByText("₱3")).toBeTruthy();
  expect(screen.getByText("+ Add extra (staple, binding, lamination…)")).toBeTruthy();
  expect(screen.getByText("The client sees the new total before paying. Only add what you agreed in chat.")).toBeTruthy();
  expect(await screen.findByText("Chat with the client · “Pwede ba i-staple by set?”")).toBeTruthy();
  expect(screen.getByText("Accept · ₱111.00")).toBeTruthy();
  expect(screen.getByTestId("express-alert-discuss")).toBeTruthy();
  await view.unmount();
});

it("removes an extra by sending the list without it", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(offer());
  jest.mocked(api.setExpressExtras).mockResolvedValue(null);
  const view = await render(<ExpressOfferScreen />);
  await screen.findByText("Chat with the client · “Pwede ba i-staple by set?”");
  await fireEvent.press(screen.getByTestId("express-alert-extra-remove"));
  await waitFor(() => expect(api.setExpressExtras).toHaveBeenCalledWith("ord_x", 1, []));
  await view.unmount();
});

it("keeps the shop's money off a staff member's screen", async () => {
  useSession.setState({ user: { ...owner, name: "Jo", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
  jest.mocked(api.getOrder).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Staple by set")).toBeTruthy();
  expect(screen.getByText("Accept")).toBeTruthy();
  expect(screen.queryByText("₱3")).toBeNull();
  expect(screen.queryByText("₱108")).toBeNull();
  await view.unmount();
});

it("keeps a fixed offer at its listed amount and blocks the extra sheet even with stale extras", async () => {
  const job = offer();
  job.expressOrder = { ...job.expressOrder as object, priceMode: "fixed" };
  jest.mocked(api.getOrder).mockResolvedValue(job);
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Accept · ₱108")).toBeTruthy();
  expect(screen.queryByTestId("express-alert-add-extra")).toBeNull();
  await view.unmount();
  await render(<AddExtraSheet />);
  expect(await screen.findByText(/can't add extras/)).toBeTruthy();
  expect(screen.queryByText("Staple by set")).toBeNull();
  expect(screen.queryByTestId("express-extra-add")).toBeNull();
});

it("adds an extra against the client's message", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(offer(null));
  jest.mocked(api.setExpressExtras).mockResolvedValue(null);
  const view = await render(<AddExtraSheet />);
  expect(await screen.findByText("“Pwede ba i-staple by set?”")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Increase How many"));
  await fireEvent.press(screen.getByLabelText("Increase How many"));
  await fireEvent.changeText(screen.getByLabelText("Price each"), "1");
  await fireEvent.press(await screen.findByText("Add extra · ₱3"));
  await waitFor(() =>
    expect(api.setExpressExtras).toHaveBeenCalledWith("ord_x", 0, [
      { label: "Staple by set", quantity: 3, unitPriceMinor: 100, agreedMessageId: clientMessage.id },
    ]),
  );
  expect(router.back).toHaveBeenCalled();
  await view.unmount();
});

it("reads the job again when an extra is added in the panel over the card", async () => {
  jest.mocked(api.getOrder).mockResolvedValueOnce(offer(null)).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Accept · ₱108.00")).toBeTruthy();
  await act(async () => {
    useExtraAgreements.getState().remember("ord_x", "Staple by set|1|100", clientMessage.id);
  });
  expect(await screen.findByText("Accept · ₱111.00")).toBeTruthy();
  await view.unmount();
});

it("says an extra needs the client's message first", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(offer(null));
  jest.mocked(api.getClientChat).mockResolvedValue({ chat: null, messages: [], nextAfter: null });
  const view = await render(<AddExtraSheet />);
  expect(await screen.findByTestId("express-extra-no-message")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Price each"), "1");
  expect(screen.queryByTestId("express-extra-add")).toBeNull();
  await view.unmount();
});
