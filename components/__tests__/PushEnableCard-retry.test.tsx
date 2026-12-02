import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";

import { PushEnableCard } from "@/components/PushEnableCard";
import { usePush } from "@/store/push";
import { useSession } from "@/store/session";

let originalPlatform: typeof Platform.OS;

beforeEach(() => {
  originalPlatform = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
  useSession.setState({
    user: { id: "supplier", email: "supplier@example.test", name: "Shop Owner", role: "supplier" },
  });
  usePush.setState({ supported: true, permission: "granted", channel: "unknown", busy: false, error: null });
});

afterEach(() => {
  Object.defineProperty(Platform, "OS", { value: originalPlatform, configurable: true });
  jest.restoreAllMocks();
});

it("renders nothing while the first registration is pending", async () => {
  usePush.setState({ busy: true });

  await render(<PushEnableCard />);

  expect(screen.toJSON()).toBeNull();
});

it("keeps the permission offer when the app has not been allowed to send notifications", async () => {
  usePush.setState({ permission: "undetermined", error: "Permission request failed" });

  await render(<PushEnableCard />);

  expect(screen.getByRole("button", { name: "Turn on notifications" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("keeps the card visible and disables retry while registration runs", async () => {
  usePush.setState({ busy: true, error: "Registration failed" });

  await render(<PushEnableCard />);

  expect(screen.getByText("Finish setting up notifications")).toBeTruthy();
  expect(screen.getByText(/alerts still arrive in the app/i)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Trying again…", disabled: true })).toBeTruthy();
});

it("retries registration without asking for permission again", async () => {
  usePush.setState({ error: "Registration failed" });
  const registerIfGranted = jest.spyOn(usePush.getState(), "registerIfGranted").mockResolvedValue(undefined);
  const enable = jest.spyOn(usePush.getState(), "enable").mockResolvedValue(true);
  await render(<PushEnableCard />);

  await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

  expect(registerIfGranted).toHaveBeenCalledTimes(1);
  expect(enable).not.toHaveBeenCalled();
});
