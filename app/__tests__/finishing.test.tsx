import { act, fireEvent, render, screen } from "@testing-library/react-native";
import FinishingScreen from "@/app/shop/[id]/finishing";
import * as api from "@/lib/api";
import { rushTimeProblem, supportsFinishing } from "@/lib/finishing";
import { normalizeListing } from "@/lib/listings";
import { sameDay, workingDays } from "@/lib/productionDays";
import { useSession } from "@/store/session";

jest.mock("expo-router", () => ({
  Redirect: () => null, useLocalSearchParams: () => ({ id: "one" }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(), getCatalogItem: jest.fn(), createCatalogOptionGroup: jest.fn(),
  createCatalogOption: jest.fn(), updateCatalogOption: jest.fn(), updateCatalogItem: jest.fn(),
}));

const owner = { id: "owner", role: "supplier" } as api.User;
const item = {
  id: "one", name: "Cards", version: 7, turnaroundDays: 3, minimumTurnaroundDays: 2,
  template: { addProductsServiceId: "cards", groupId: "grid" },
  optionGroups: [
    { id: "grid", name: "Sizes", kind: "spec", options: [] },
    { id: "fold", version: 4, name: "Fold", kind: "addon", sortOrder: 1,
      options: [{ id: "half", label: "Half fold", priceModifierMinor: 500, sortOrder: 0 }] },
  ],
  speedTiers: [{ id: "old", label: "Next day", turnaroundDays: 1, priceMinor: 1000, surchargeMinor: null }],
};
beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner });
  (api.getSettings as jest.Mock).mockResolvedValue({ oneOrderFlow: { enabled: true } });
  jest.mocked(api.getCatalogItem).mockResolvedValue({ item });
  jest.mocked(api.updateCatalogItem).mockResolvedValue({ item });
});
afterEach(() => { useSession.setState({ user: null }); });

it.each([{}, { oneOrderFlow: { enabled: false } }])("does not read the listing when unavailable", async config => {
  (api.getSettings as jest.Mock).mockResolvedValue(config);
  await render(<FinishingScreen />);
  expect(api.getCatalogItem).not.toHaveBeenCalled();
  expect(screen.queryByText("Rush")).toBeNull();
});

it("keeps direct links owner-only and excludes Express and non-faster speeds", async () => {
  useSession.setState({ user: { ...owner, shopRole: "manager" } });
  await render(<FinishingScreen />);
  expect(api.getCatalogItem).not.toHaveBeenCalled();
  expect(supportsFinishing(normalizeListing({ ...item, template: { ...item.template, addProductsExpress: "plans" } })!)).toBe(false);
  const listing = normalizeListing(item)!;
  expect(rushTimeProblem(listing, workingDays(2))).toMatch(/faster/);
  expect(rushTimeProblem(listing, workingDays(1))).toMatch(/already/);
  expect(rushTimeProblem(listing, sameDay(60))).toBeNull();
});

it("adds an optional finish once with a version and retains edits while offline", async () => {
  await render(<FinishingScreen />);
  expect(screen.queryByText("Sizes")).toBeNull();
  await fireEvent.changeText(screen.getByLabelText("Finish name"), "Corners");
  await fireEvent.changeText(screen.getByLabelText("Choice"), "Rounded");
  await fireEvent.changeText(screen.getByLabelText("Finishing price"), "2.50");
  jest.mocked(api.createCatalogOptionGroup).mockRejectedValueOnce(new Error("offline"));
  await fireEvent.press(screen.getByText("Save finish"));
  expect(screen.getByDisplayValue("Rounded")).toBeTruthy();
  expect(screen.getByText("Refresh product")).toBeTruthy();
  let finish!: () => void;
  jest.mocked(api.createCatalogOptionGroup).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  await fireEvent.press(screen.getByText("Save finish"));
  await fireEvent.press(screen.getByText("Saving…"));
  expect(api.createCatalogOptionGroup).toHaveBeenCalledTimes(2);
  expect(api.createCatalogOptionGroup).toHaveBeenCalledWith("one", 7, expect.objectContaining({
    name: "Corners", kind: "addon", required: false, options: [{ label: "Rounded", priceModifierMinor: 250, sortOrder: 0 }],
  }));
  await act(async () => { finish(); });
  expect(screen.getByText(/Saved\./)).toBeTruthy();
});

it("uses the group revision for each new choice and price edit", async () => {
  await render(<FinishingScreen />);
  await fireEvent.press(screen.getByText("Add choice to Fold"));
  await fireEvent.changeText(screen.getByLabelText("Choice"), "Tri-fold");
  await fireEvent.changeText(screen.getByLabelText("Finishing price"), "0");
  await fireEvent.press(screen.getByText("Save finish"));
  expect(api.createCatalogOption).toHaveBeenCalledWith("fold", 4, { label: "Tri-fold", priceModifierMinor: 0, sortOrder: 1 });
  await fireEvent.press(screen.getByLabelText("Edit Half fold price"));
  await fireEvent.changeText(screen.getByLabelText("Finishing price"), "5.75");
  await fireEvent.press(screen.getByText("Save finish"));
  expect(api.updateCatalogOption).toHaveBeenCalledWith("fold", "half", 4, { label: "Half fold", priceModifierMinor: 575 });
});

it.each([true, false])("saves only speed tiers with flat charge (%s) and preserves other rates", async flat => {
  await render(<FinishingScreen />);
  await fireEvent.press(screen.getByText("Rush"));
  expect(screen.getByText(/Without a rush price/)).toBeTruthy();
  if (!flat) await fireEvent.press(screen.getByText("New rate"));
  await fireEvent.changeText(screen.getByLabelText("Rush price"), "75");
  await fireEvent.press(screen.getByText(flat ? "New rate" : "Extra charge"));
  expect(screen.queryByDisplayValue("75")).toBeNull();
  await fireEvent.press(screen.getByText(flat ? "Extra charge" : "New rate"));
  await fireEvent.press(screen.getByText("Finishing"));
  await fireEvent.press(screen.getByText("Rush"));
  expect(screen.getByDisplayValue("75")).toBeTruthy();
  await fireEvent.press(screen.getByText("Save rush price"));
  expect(api.updateCatalogItem).toHaveBeenCalledWith("one", 7, {
    speedTiers: [expect.objectContaining(item.speedTiers[0]), expect.objectContaining({
      turnaroundMinutes: 60, priceMinor: flat ? null : 7500, surchargeMinor: flat ? 7500 : null,
    })],
  });
});

it("rechecks the rollout before writing to existing routes", async () => {
  await render(<FinishingScreen />);
  await fireEvent.press(screen.getByText("Rush"));
  await fireEvent.changeText(screen.getByLabelText("Rush price"), "75");
  (api.getSettings as jest.Mock).mockResolvedValue({});
  await fireEvent.press(screen.getByText("Save rush price"));
  expect(api.updateCatalogItem).not.toHaveBeenCalled();
});
