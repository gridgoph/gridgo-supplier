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

describe("printing progress total from the stored selection", () => {
  type Selection = Partial<api.ProductSelection>;
  const line = (id: string, quantity: number, productSelection?: unknown) => ({
    id, itemName: "Prints", quantity, pricingUnit: "whole_job", packageQty: null, measurement: null,
    structuredSpec: {}, options: [], artworkFileId: null, mockupFileId: null,
    ...(productSelection === undefined ? {} : { productSelection }),
  });
  const pick = (id: string, quantity: number, selection: Selection) =>
    line(id, quantity, { name: "Prints", choices: [], ...selection });
  /** A regular job on the press with nothing reported yet. */
  const job = (productionItems: unknown[], extra: object = {}) => ({
    id: "ord_long", title: "Prints", state: "production", quantity: 1, timeline: [], productionItems, ...extra,
  }) as unknown as api.Order;
  const show = async (order: api.Order) => {
    (api.getOrder as jest.Mock).mockResolvedValue(order);
    (api.reportProductionProgress as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<ProgressScreen />);
    await screen.findByLabelText("Total");
    return view;
  };
  const total = () => screen.getByLabelText("Total").props.value;

  it.each<[string, unknown[], number]>([
    ["3 packs of 50", [pick("a", 3, { mode: "pack", quantity: 3, packQty: 50 })], 150],
    ["1 pack of 25", [pick("a", 1, { mode: "pack", quantity: 1, packQty: 25 })], 25],
    ["37 priced each", [pick("a", 37, { mode: "each", quantity: 37 })], 37],
    ["a quote for 45 stored as one whole job", [pick("a", 1, { mode: "ask", quantity: 45 })], 45],
    ["2 banners, whatever their area", [pick("a", 1, { mode: "area", quantity: 2, widthMilli: 3000, heightMilli: 6000, unit: "foot" })], 2],
    ["4 lengths, whatever their length", [pick("a", 1, { mode: "length", quantity: 4, lengthMilli: 1500, unit: "metre" })], 4],
    ["2 bound copies, whatever their pages", [{ ...pick("a", 1, { mode: "each", quantity: 2 }), measurement: { pages: 30 } }], 2],
    ["packs beside single pieces", [pick("a", 1, { mode: "pack", quantity: 3, packQty: 50 }), pick("b", 1, { mode: "each", quantity: 12 })], 162],
  ])("starts from and saves the physical count: %s", async (_name, items, expected) => {
    const view = await show(job(items));
    expect(total()).toBe(String(expected));
    expect(screen.getByLabelText("Printed so far").props.value).toBe("");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "1");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 1, total: expected, unit: "pieces" });
    await view.unmount();
  });

  it.each<[string, unknown[]]>([
    ["no quantity", [pick("a", 1, { mode: "each" })]],
    ["a zero quantity", [pick("a", 1, { mode: "each", quantity: 0 })]],
    ["a fractional quantity", [pick("a", 1, { mode: "each", quantity: 1.5 })]],
    ["a quantity sent as text", [pick("a", 1, { mode: "each", quantity: "45" as unknown as number })]],
    ["packs with no pack size", [pick("a", 3, { mode: "pack", quantity: 3 })]],
    ["packs too many to count", [pick("a", 1, { mode: "pack", quantity: Number.MAX_SAFE_INTEGER, packQty: 50 })]],
    ["an empty selection", [line("a", 1, {})]],
    ["one unreadable line of two", [pick("a", 1, { mode: "each", quantity: 12 }), pick("b", 1, { mode: "each" })]],
    ["a line with no selection beside one with", [pick("a", 1, { mode: "each", quantity: 12 }), line("b", 1)]],
    ["sets beside pieces", [pick("a", 1, { mode: "unit", unit: "set", quantity: 8 }), pick("b", 1, { mode: "each", quantity: 12 })]],
  ])("asks for the total instead of guessing 1: %s", async (_name, items) => {
    const view = await show(job(items));
    expect(total()).toBe("");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "1");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).not.toHaveBeenCalled();
    expect(screen.getByText("Type how many there are in total.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Total"), "45");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 1, total: 45, unit: "pieces" });
    await view.unmount();
  });

  const packs = [pick("a", 3, { mode: "pack", quantity: 3, packQty: 50 })];

  it("keeps the last saved count over the stored selection", async () => {
    const saved = { status: "printing", steps: [{ key: "printing", status: "current", progress: { done: 2, total: 9, unit: "copies" } }] };
    const view = await show(job(packs, { tracker: saved }));
    expect(total()).toBe("9");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "4");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 4, total: 9, unit: "copies" });
    await view.unmount();
  });

  it("keeps a total the shop typed or cleared", async () => {
    const view = await show(job(packs));
    await fireEvent.changeText(screen.getByLabelText("Total"), "");
    expect(total()).toBe("");
    await fireEvent.changeText(screen.getByLabelText("Total"), "160");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "10");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 10, total: 160, unit: "pieces" });
    await view.unmount();
  });

  it("keeps Express pages first", async () => {
    const view = await show(job(packs, {
      orderType: "express", fulfillmentMode: "pickup",
      expressOrder: { status: "printing", printSettings: [{ fileId: "f1", pages: { printed: 5, total: 5 }, copies: 4 }] },
    }));
    expect(total()).toBe("20");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "5");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 5, total: 20, unit: "pages" });
    await view.unmount();
  });

  // Orders placed from client apps without stored selections, and from an older GRIDGO with no lines at all.
  it.each<[string, unknown[] | undefined, string]>([
    ["an ordinary order", [{ ...line("a", 500), pricingUnit: null }], "500"],
    ["an ordinary order of several lines", [{ ...line("a", 500), pricingUnit: null }, line("b", 20)], "500"],
    ["an ordinary pack line", [{ ...line("a", 3), pricingUnit: "per_package", packageQty: 50 }], "3"],
    ["an older whole job", [line("a", 1)], "1"],
    ["a line whose selection is null", [line("a", 8, null)], "8"],
    ["an older job with no lines", undefined, ""],
  ])("leaves orders with no stored selection as they were: %s", async (_name, items, expected) => {
    const view = await show(job(items as unknown[]));
    expect(total()).toBe(expected);
    if (!expected) await fireEvent.changeText(screen.getByLabelText("Total"), "7");
    await fireEvent.changeText(screen.getByLabelText("Printed so far"), "1");
    await fireEvent.press(screen.getByText("Save progress"));
    expect(api.reportProductionProgress).toHaveBeenCalledWith("ord_long", { done: 1, total: Number(expected || 7), unit: "pieces" });
    await view.unmount();
  });

  it.each(["supplier_self_qc", "ready_for_dispatch", "completed", "cancelled"])("stays closed off the press: %s", async (state) => {
    (api.getOrder as jest.Mock).mockResolvedValue({ ...job(packs), state });
    const view = await render(<ProgressScreen />);
    expect(await screen.findByText("Back to the job")).toBeTruthy();
    expect(screen.queryByLabelText("Total")).toBeNull();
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
