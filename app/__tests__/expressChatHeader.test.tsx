import { render, screen } from "@testing-library/react-native";

import ClientChatScreen from "@/app/job/[id]/client-messages";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";

/** The Express chat's header during a price discussion (report 14BC3220, P1-R2). */

jest.mock("expo-router", () => {
  const { View } = jest.requireActual("react-native");
  return {
    Stack: {
      Screen: ({ options }: { options?: { headerTitle?: () => unknown; headerRight?: () => unknown } }) => (
        <View>
          {options?.headerTitle ? (options.headerTitle() as never) : null}
          {options?.headerRight ? (options.headerRight() as never) : null}
        </View>
      ),
    },
    useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
    useLocalSearchParams: () => ({ id: "ord_x" }),
    useFocusEffect: () => undefined,
  };
});
jest.mock("@/components/ExpressChatConversation", () => ({ ExpressChatConversation: () => null }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getFile: jest.fn(),
  getPriceDiscussion: jest.fn(),
}));

const order = (discussion: Record<string, unknown> | null) =>
  ({
    id: "ord_x", title: "Express print", state: "supplier_assigned", orderType: "express", fulfillmentMode: "pickup",
    supplierPriceMinor: 3600, timeline: [], productionItems: [],
    shopAcceptance: { status: discussion ? "discussing" : "pending", deadlineAt: null },
    expressOrder: {
      acceptFlow: 2,
      product: { unit: "page", unitCount: 12 },
      ...(discussion ? { priceDiscussion: discussion } : {}),
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 1, colour: "colour", paper: "a4", sides: "one" }],
    },
  }) as unknown as api.Order;

const talking = {
  status: "discussing",
  deadlineAt: new Date(Date.now() + 240_000).toISOString(),
  listedPrintingMinor: 3600,
  product: { unit: "page", unitCount: 12 },
  offer: null,
  destination: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.getFile as jest.Mock).mockResolvedValue({ originalFilename: "Thesis_Ch3_Results.pdf" });
  (api.getPriceDiscussion as jest.Mock).mockResolvedValue(null);
  useSession.setState({ user: { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User });
});

it("says Client · Express order over the file and its page count, without the status chip", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(order(talking));
  const view = await render(<ClientChatScreen />);
  expect(await screen.findByText("Client · Express order")).toBeTruthy();
  expect(await screen.findByText("Thesis_Ch3_Results.pdf · 12 pages")).toBeTruthy();
  expect(screen.queryByTestId("express-chat-status")).toBeNull();
  await view.unmount();
});

it("keeps the team chat's header when no price is being discussed", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(order(null));
  const view = await render(<ClientChatScreen />);
  expect(await screen.findByTestId("express-chat-status")).toBeTruthy();
  expect(screen.queryByText("Client · Express order")).toBeNull();
  await view.unmount();
});
