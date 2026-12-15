import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { useSession } from "@/store/session";
import AlertsScreen from "@/app/alerts";
import * as api from "@/lib/api";
import { invalidate } from "@/lib/live";
import { useAlertsStore } from "@/store/alerts";

const mockMount = jest.fn();
const mockUnmount = jest.fn();
const mockNavigation = { setOptions: jest.fn() };
jest.mock("expo-router", () => ({
  router: { push: jest.fn() }, useNavigation: () => mockNavigation,
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/components/PushEnableCard", () => ({ PushEnableCard: () => null }));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), listNotifications: jest.fn(), getSettings: jest.fn(), listJobs: jest.fn(async () => []) }));
jest.mock("@/lib/alertsApi", () => ({ ...jest.requireActual("@/lib/alertsApi"), markRead: jest.fn(async () => ({ status: "saved" })) }));
jest.mock("@/components/AlertCard", () => ({
  AlertCard: ({ alert, unread, onMarkRead, onOpen }: { onOpen?: () => void; alert: { id: string; title: string }; unread: boolean; onMarkRead: () => void }) => {
    const { useEffect } = jest.requireActual("react");
    const { Pressable, Text } = jest.requireActual("react-native");
    useEffect(() => { mockMount(alert.id); return () => mockUnmount(alert.id); }, [alert.id]);
    return <Pressable accessibilityLabel={alert.title} accessibilityState={{ selected: unread }} onPress={onOpen ?? onMarkRead}><Text>{alert.title}</Text></Pressable>;
  },
}));

it("keeps a marked card mounted in its section through silent refresh", async () => {
  const first = { id: "first", title: "First alert", read: false } as api.Notification;
  const second = { id: "second", title: "Second alert", read: false } as api.Notification;
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0 });
  (api.listNotifications as jest.Mock).mockResolvedValue([first, second]);
  const view = await render(<AlertsScreen />);
  await fireEvent.press(await screen.findByLabelText("First alert"));
  await waitFor(() => expect(screen.getByLabelText("First alert").props.accessibilityState.selected).toBe(false));
  (api.listNotifications as jest.Mock).mockResolvedValue([{ ...first, read: true }, second, { id: "third", title: "Third alert", read: false }]);
  await act(async () => { invalidate("notifications"); });
  await screen.findByText("Third alert");
  expect(mockMount.mock.calls.filter(([id]) => id === "first")).toHaveLength(1);
  expect(mockUnmount).not.toHaveBeenCalled();
  expect(screen.queryByText("EARLIER")).toBeNull();
  await view.unmount();
});

it.each([true, false])("opens an owner request update only with a live switch (enabled %s)", async (enabled) => {
  jest.clearAllMocks();
  useSession.setState({ user: { id: "shop", role: "supplier", verificationStatus: "approved" } as api.User });
  useAlertsStore.setState({ inbox: null, dismissed: [], deleted: [], unreadCount: 0 });
  (api.getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled } });
  (api.listNotifications as jest.Mock).mockResolvedValue([
    { id: "update", title: "Print request updated", read: false, type: "order_flow_update", orderFlowRequestId: "current" },
  ]);
  const view = await render(<AlertsScreen />);
  await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
  await fireEvent.press(await screen.findByLabelText("Print request updated"));
  if (enabled) expect(router.push).toHaveBeenCalledWith({ pathname: "/print-request/[id]", params: { id: "current" } });
  else expect(router.push).not.toHaveBeenCalled();
  await view.unmount();
  useSession.setState({ user: null });
});
