import { render } from "@testing-library/react-native";

jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn() }, useRootNavigationState: () => ({ key: "root" }) }));
jest.mock("expo-haptics", () => ({ notificationAsync: jest.fn(async () => undefined), NotificationFeedbackType: { Warning: "warning" } }));
jest.mock("@/lib/brandSound", () => ({ playAlertSting: jest.fn() }));

import { router } from "expo-router";

import { useExpressAlertScreen } from "@/hooks/useExpressAlertScreen";
import { useExpressAlert } from "@/store/expressAlert";
import { useSetupNudge } from "@/store/setupNudge";

const mockRouter = router as unknown as { push: jest.Mock; back: jest.Mock };

function Host() {
  useExpressAlertScreen(true);
  return null;
}

/** Ask price review S2: a new offer's minute must never run out behind the setup pop-up. */
it("closes the setup pop-up before putting a new Express offer up", async () => {
  useSetupNudge.setState({ sheetOpen: true });
  useExpressAlert.setState({ pending: "ord_ask", open: null });
  const view = await render(<Host />);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_ask" } });
  expect(mockRouter.back.mock.invocationCallOrder[0]).toBeLessThan(mockRouter.push.mock.invocationCallOrder[0]);
  await view.unmount();
});

it("leaves the stack alone when nothing covers Home", async () => {
  jest.clearAllMocks();
  useSetupNudge.setState({ sheetOpen: false });
  useExpressAlert.setState({ pending: "ord_two", open: null });
  const view = await render(<Host />);
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_two" } });
  await view.unmount();
});
