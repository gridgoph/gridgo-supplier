import { fireEvent, render, screen } from "@testing-library/react-native";

import ProgressScreen from "@/app/job/[id]/progress";
import { TrackerSteps } from "@/components/TrackerSteps";
import * as api from "@/lib/api";
import { router } from "expo-router";
import { trackerOf } from "@/lib/tracker";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_long" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  reportProductionProgress: jest.fn(),
}));

// Local wall-clock times: the screen reads the phone's own zone, and CI runs in UTC.
const at = (time: string) => new Date(`2026-11-27T${time}:00`).toISOString();
const tracker = {
  status: "printing",
  steps: [
    { key: "sent", status: "done", at: at("14:40") },
    { key: "accepted", status: "done", at: at("14:41"), byFirstName: "Tomas" },
    { key: "printing", status: "current", at: at("14:50"), byFirstName: "Rina", progress: { done: 60, total: 100, unit: "pages" } },
    { key: "ready", status: "upcoming", at: null, expectedAt: at("15:30") },
    { key: "picked_up", status: "upcoming", at: null },
  ],
};

const printing = {
  id: "ord_long", title: "Flyers", state: "production", timeline: [], orderType: "express", fulfillmentMode: "pickup",
  expressOrder: { status: "printing", printSettings: [] }, tracker,
} as unknown as api.Order;

beforeEach(() => {
  jest.clearAllMocks();
  (api.getOrder as jest.Mock).mockResolvedValue(printing);
});

describe("printing progress (report 83C6494A)", () => {
  it("starts from the last count and saves a new one", async () => {
    (api.reportProductionProgress as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<ProgressScreen />);
    const done = await screen.findByLabelText("Printed so far");
    expect(done.props.value).toBe("60");
    expect(screen.getByLabelText("Total").props.value).toBe("100");
    await fireEvent.changeText(done, "80");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 80, total: 100, unit: "pages" });
    expect(router.back).toHaveBeenCalled();
    await view.unmount();
  });

  it("names the fix instead of sending more printed than the total", async () => {
    const view = await render(<ProgressScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Printed so far"), "120");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).not.toHaveBeenCalled();
    expect(screen.getByText("Printed so far cannot be more than 100.")).toBeTruthy();
    await view.unmount();
  });

  it("offers no save once the job is off the press", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue({ ...printing, state: "ready_for_dispatch" });
    const view = await render(<ProgressScreen />);
    expect(await screen.findByText("Back to the job")).toBeTruthy();
    expect(screen.queryByText("Save progress")).toBeNull();
    await view.unmount();
  });
});

describe("TrackerSteps", () => {
  it("names who accepted and who is printing, with the count and a way to update it", async () => {
    const onUpdate = jest.fn();
    const view = await render(
      <TrackerSteps tracker={trackerOf({ tracker } as Partial<api.Order>)!} delivery={false} onUpdateProgress={onUpdate} />,
    );
    expect(screen.queryByTestId("tracker-step-sent")).toBeNull();
    expect(screen.getByTestId("tracker-detail-accepted").props.children).toMatch(/by Tomas$/);
    expect(screen.getByTestId("tracker-detail-printing").props.children).toMatch(/^Started 2:50\sPM · Rina$/);
    expect(screen.getByText("60 of 100 pages")).toBeTruthy();
    expect(screen.getByText("Ready for pickup")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("tracker-update-progress"));
    expect(onUpdate).toHaveBeenCalled();
    await view.unmount();
  });
});
