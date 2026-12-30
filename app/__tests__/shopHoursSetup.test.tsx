import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import ShopHours from "@/app/shop-hours";
import * as api from "@/lib/api";
import { setLiveOwner } from "@/lib/live";
import { askPick } from "@/store/sheets";
import { useShopHours } from "@/store/shopHours";
import { saveSchedule } from "@/store/shopSchedule";

let mockFocused = true;
jest.mock("expo-router", () => ({
  router: { back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ setup: "1", checklist: "1" }),
  useFocusEffect: (callback: () => void) => jest.requireActual<typeof import("react")>("react")
    .useEffect(() => mockFocused ? callback() : undefined, [callback, mockFocused]),
}));
jest.mock("@/hooks/useSetupShop", () => ({ useSetupShop: () => "shop" }));
jest.mock("@/store/shopSchedule", () => ({ saveSchedule: jest.fn() }));
jest.mock("@/store/sheets", () => ({ askPick: jest.fn() }));

beforeEach(() => {
  mockFocused = true;
  jest.clearAllMocks();
  useShopHours.getState().reset();
  jest.spyOn(api, "getSettings").mockResolvedValue({} as api.Settings);
  jest.spyOn(api, "getShopHours").mockResolvedValue({
    hours: {
      schedule: { utcOffsetMinutes: 480, week: [1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, opensMinute: 480, closesMinute: 1080 })), closures: [] },
      version: 3, temporarilyClosed: false, isOpenNow: true, calendarAvailable: true, nextOpeningAt: null, todayExtension: null,
    },
  });
});
afterEach(() => jest.restoreAllMocks());

it.each(["usual", "edited", "account changed"])("defers the %s hours save until refocus in the same session", async kind => {
  let finish!: () => void;
  jest.mocked(saveSchedule).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(null); }));
  const view = await render(<ShopHours />);
  await screen.findByText("Use these hours");
  if (kind === "edited") {
    jest.mocked(askPick).mockResolvedValueOnce("420");
    await fireEvent.press(screen.getByLabelText(/^Saturday, /));
    await fireEvent.press(screen.getByLabelText("Saturday opening time, 8:00 AM"));
    await fireEvent.press(screen.getByText("Save weekly hours"));
  } else await fireEvent.press(screen.getByText("Use these hours"));
  await waitFor(() => expect(saveSchedule).toHaveBeenCalled());
  mockFocused = false;
  await view.rerender(<ShopHours />);
  await act(async () => finish());
  expect(router.back).not.toHaveBeenCalled();
  if (kind === "account changed") await act(async () => setLiveOwner("another-shop"));
  mockFocused = true;
  await view.rerender(<ShopHours />);
  expect(router.back).toHaveBeenCalledTimes(kind === "account changed" ? 0 : 1);
});
