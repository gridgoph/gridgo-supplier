import { fireEvent, render, screen } from "@testing-library/react-native";

import { JobRow } from "@/components/JobRow";
import type { Order } from "@/lib/api";
import { primaryAction } from "@/lib/jobState";

const job = {
  id: "ord_7d519e652b99", clientId: "client", supplierId: "supplier", riderId: null,
  state: "production", productId: "flyers", title: "Standard flyer", quantity: 10,
  size: "", material: "", deadline: null, address: "", zone: "",
  supplierPriceMinor: 3600, totalMinor: 3850, deliveryFeeMinor: 0,
  paymentMethod: "cash", paymentStatus: "paid", promisedDate: null, artworkName: null,
  orderType: "express", fulfillmentMode: "pickup",
  createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T01:00:00Z", timeline: [],
} as unknown as Order;

const layout = (width: number) => ({ nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } } });
const hidden = { includeHiddenElements: true };

/**
 * Lays the job column out `column` wide, with "Standard" / "flyer" / the whole title at the given
 * widths, and the reference, status and Express chips at their natural widths.
 */
async function lay(column: number, [standard, flyer, whole]: [number, number, number], chips: [number, number, number]) {
  await fireEvent(screen.getByTestId("job-row-job"), "layout", layout(column));
  for (const [index, width] of chips.entries()) {
    await fireEvent(screen.getByTestId(`job-row-chip-measure-${index}`, hidden), "layout", layout(width));
  }
  await fireEvent(screen.getByTestId("job-row-title-measure-whole", hidden), "layout", layout(whole));
  await fireEvent(screen.getByTestId("job-row-title-measure-word-0", hidden), "layout", layout(standard));
  await fireEvent(screen.getByTestId("job-row-title-measure-word-1", hidden), "layout", layout(flyer));
}

const classes = (testID: string) => String(screen.getByTestId(testID).props.className).split(" ");
const title = () => screen.getByText("Standard flyer");

/*
  Astra's Finished-card check on dev-layout-20261219 also showed Schedule's job row at text
  2.0 on 320: the title cut to "Stan…" beside the 64 dp time column and the Express chip
  running past the row. Measured, the time goes above the job instead, which then has the
  row's full width: the title wraps between words and the chips have room.
*/
it("puts the time above the job at text 2.0 on 320, where the title does not fit beside it", async () => {
  await render(<JobRow job={job} onPress={() => {}} />);
  // 320 at 2.0: a 186 dp job column beside the time (262 inside the row); "Standard flyer" is 220.
  await lay(186, [128, 82, 220], [228, 196, 150]);
  expect(classes("job-row")).not.toContain("flex-row");
  expect(classes("job-row-job")).not.toContain("flex-1");
  expect(title().props.numberOfLines).toBeUndefined();
  // Once stacked, the column is the row's whole width, and it stays stacked.
  await fireEvent(screen.getByTestId("job-row-job"), "layout", layout(262));
  expect(classes("job-row")).not.toContain("flex-row");
  expect(screen.getByText("No time").props.className).not.toContain("w-16");
});

it("puts the time above the job when a chip is wider than the space beside it, even under a short title", async () => {
  await render(<JobRow job={job} onPress={() => {}} />);
  // 360 at 2.0: the 220 dp title fits the 226 dp column, but the 228 dp reference chip does not.
  await lay(226, [128, 82, 220], [228, 196, 150]);
  expect(classes("job-row")).not.toContain("flex-row");
});

it("keeps the time beside the job at 1.0, on 360 and on 320", async () => {
  await render(<JobRow job={job} onPress={() => {}} />);
  // 1.0: "Standard flyer" is 105 wide and the widest chip 120, in 226 (360) and 186 (320).
  await lay(226, [61, 38, 105], [120, 98, 75]);
  expect(classes("job-row")).toContain("flex-row");
  expect(title().props.numberOfLines).toBe(1);
  await lay(186, [61, 38, 105], [120, 98, 75]);
  expect(classes("job-row")).toContain("flex-row");
  expect(classes("job-row-job")).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
  expect(screen.getByText("No time").props.className).toContain("w-16");
});

it("lays the row out as before until it is measured", async () => {
  await render(<JobRow job={job} onPress={() => {}} />);
  expect(classes("job-row")).toContain("flex-row");
  expect(title().props.numberOfLines).toBe(1);
});

it("shows the stored preview selection quantity and choices instead of 1 × size not set", async () => {
  const preview = {
    ...job,
    title: "Shirts",
    quantity: 1,
    size: "",
    orderType: undefined,
    productionItems: [{
      id: "oli_1",
      itemName: "Shirts",
      quantity: 1,
      pricingUnit: "whole_job",
      packageQty: null,
      measurement: null,
      structuredSpec: {},
      options: [],
      productSelection: {
        name: "Shirts",
        mode: "each",
        quantity: 12,
        choices: [
          { id: "size_2xl", group: "Size", name: "2XL" },
          { id: "color_white", group: "Color", name: "White" },
          { id: "print_back", group: "Finishing", name: "Back print" },
        ],
      },
      artworkFileId: null,
      mockupFileId: null,
    }],
  } as unknown as Order;
  await render(<JobRow job={preview} onPress={() => {}} />);
  expect(screen.getByText(/12 × 2XL · White · Back print/)).toBeTruthy();
  expect(screen.queryByText(/size not set/i)).toBeNull();
});

it("keeps the next step on its own uncut line under a long spec, and opens the job from the whole row", async () => {
  const onPress = jest.fn();
  const long = {
    ...job, title: "Stickers", orderType: undefined, state: "supplier_assigned",
    productionItems: [{
      id: "oli_1", itemName: "Stickers", quantity: 3, pricingUnit: "whole_job", packageQty: 50, measurement: null,
      structuredSpec: {}, options: [], artworkFileId: null, mockupFileId: null,
      productSelection: {
        name: "Stickers", mode: "pack", quantity: 3, packQty: 50,
        choices: [{ group: "Cut", name: "Round corners with a white border" }, { group: "Finish", name: "Waterproof matte laminate" }],
      },
    }],
  } as unknown as Order;
  await render(<JobRow job={long} onPress={onPress} />);
  const spec = screen.getByText("3 packs × 50 per pack · Round corners with a white border · Waterproof matte laminate");
  expect(spec.props.numberOfLines).toBe(1);
  const action = screen.getByText("Accept job");
  expect(action.props.numberOfLines).toBeUndefined();
  expect(screen.getByLabelText(/, next: Accept job$/)).toBeTruthy();
  expect(classes("job-row")).toContain("gg-touch");
  await fireEvent.press(action);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it.each([
  ["regular", undefined, "supplier_assigned", "Accept job"],
  ["Express", "express", "supplier_assigned", null],
])("keeps the next step after the spec on a %s row, with the same spoken label", async (_name, orderType, state, label) => {
  const ordinary = { ...job, orderType, state } as unknown as Order;
  const next = label ?? primaryAction(ordinary)?.label;
  expect(next).toBeTruthy();
  await render(<JobRow job={ordinary} onPress={() => {}} />);
  const spec = screen.getByText(`10 × size not set · ${next}`);
  expect(spec.props.numberOfLines).toBe(1);
  expect(screen.queryByText(next!)).toBeNull();
  expect(screen.queryByLabelText(/next:/)).toBeNull();
});

it("adds no next step line when the shop has nothing to do", async () => {
  await render(<JobRow job={{ ...job, state: "cancelled" } as Order} onPress={() => {}} />);
  expect(screen.queryByLabelText(/next:/)).toBeNull();
  expect(screen.getByText("10 × size not set")).toBeTruthy();
});
