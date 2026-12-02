import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";

import { HomePlayOptInCard } from "@/components/HomePlayOptInCard";
import { reportPlayOptInEvent } from "@/lib/api";
import { usePlayOptIn } from "@/store/playOptIn";
import { useSession } from "@/store/session";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  reportPlayOptInEvent: jest.fn(async () => {}),
}));

const platform = Platform.OS;
afterEach(() => {
  jest.clearAllMocks();
  usePlayOptIn.getState().reset();
  useSession.setState({ user: null });
  Object.defineProperty(Platform, "OS", { value: platform, configurable: true });
  delete process.env.EXPO_PUBLIC_APP_DISTRIBUTION;
});

describe("Play opt-in card", () => {
  const optIn = (overrides: object = {}) => ({
    app: "supplier",
    show: true,
    step: "confirm_gmail" as const,
    gmailSuggestion: null,
    groupMode: "link" as const,
    campaignEnabled: true,
    optInUrl: "https://play.google.com/apps/testing/ph.gridgo.supplier",
    groupJoinUrl: "https://groups.google.com/g/example-testers",
    target: 12,
    optedIn: false,
    dismissCount: 0,
    playStoreUrl: "https://play.google.com/store/apps/details?id=ph.gridgo.supplier",
    ...overrides,
  });

  function offered(os: string, overrides: object = {}) {
    Object.defineProperty(Platform, "OS", { value: os, configurable: true });
    useSession.setState({ user: { id: "u1", name: "Owner", email: "", role: "supplier" } });
    usePlayOptIn.setState({ owner: "u1", state: optIn(overrides), closed: false, shownSent: false });
  }

  it("asks an Android APK shop and reports it shown once drawn", async () => {
    offered("android");
    await render(<HomePlayOptInCard />);
    expect(screen.getByText("Help us launch GRIDGO on Play")).toBeTruthy();
    expect(screen.getByText("Become a tester")).toBeTruthy();
    expect(reportPlayOptInEvent).toHaveBeenCalledWith({ platform: "android", channel: "sideload" }, "shown");
    await fireEvent.press(screen.getByRole("button", { name: "Help us launch GRIDGO on Play, become a tester." }));
    expect(mockPush).toHaveBeenCalledWith("/play-optin?from=card");
  });

  it("draws nothing on iOS, even when GRIDGO says show", async () => {
    offered("ios");
    await render(<HomePlayOptInCard />);
    expect(screen.toJSON()).toBeNull();
  });

  it("draws nothing on the Play build", async () => {
    process.env.EXPO_PUBLIC_APP_DISTRIBUTION = "play";
    offered("android");
    await render(<HomePlayOptInCard />);
    expect(screen.toJSON()).toBeNull();
  });

  it.each([
    ["when GRIDGO stops showing it", { show: false }],
    ["after three closes", { dismissCount: 3 }],
  ])("draws nothing %s", async (_when, state) => {
    offered("android", state);
    await render(<HomePlayOptInCard />);
    expect(screen.toJSON()).toBeNull();
  });

  it("closes with the cross and reports the close once", async () => {
    offered("android", { dismissCount: 2 });
    await render(<HomePlayOptInCard />);
    await fireEvent.press(screen.getByRole("button", { name: "Not now" }));
    expect(reportPlayOptInEvent).toHaveBeenCalledWith({ platform: "android", channel: "sideload" }, "dismissed");
    expect(screen.toJSON()).toBeNull();
  });

  it("draws no invitation from another shop's response", async () => {
    offered("android");
    usePlayOptIn.setState({ owner: "different-shop" });
    await render(<HomePlayOptInCard />);
    expect(screen.toJSON()).toBeNull();
  });
});
