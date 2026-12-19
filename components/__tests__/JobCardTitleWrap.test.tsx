import { fireEvent, render, screen, within } from "@testing-library/react-native";

import { JobCard } from "@/components/JobCard";
import type { Order } from "@/lib/api";

jest.mock("@/hooks/useNow", () => ({
  useNow: () => new Date("2026-12-18T12:00:00+08:00"),
}));

const job = {
  id: "ord_b221f4541c63", clientId: "client", supplierId: "supplier", riderId: null,
  state: "payout_released", productId: "flyers", title: "Standard flyer", quantity: 1,
  size: "", material: "", deadline: null, address: "", zone: "",
  supplierPriceMinor: 1000, totalMinor: 10350, deliveryFeeMinor: 0,
  paymentMethod: "cod", paymentStatus: "paid", promisedDate: null, artworkName: null,
  createdAt: "2026-10-26T00:00:00Z", updatedAt: "2026-10-27T01:00:00Z",
  timeline: [{ state: "delivered", at: "2026-10-27T01:00:00Z" }],
} as unknown as Order;

const layout = (width: number) => ({ nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } } });

/** Lays the head out `head` wide with the chip `chip` wide, and "Standard" / "flyer" / the whole title at the given widths. */
async function lay(head: number, chip: number, [standard, flyer, whole]: [number, number, number]) {
  await fireEvent(screen.getByTestId("job-card-head"), "layout", layout(head));
  await fireEvent(screen.getByTestId("job-card-chip"), "layout", layout(chip));
  const hidden = { includeHiddenElements: true };
  await fireEvent(screen.getByTestId("job-card-title-measure-whole", hidden), "layout", layout(whole));
  await fireEvent(screen.getByTestId("job-card-title-measure-word-0", hidden), "layout", layout(standard));
  await fireEvent(screen.getByTestId("job-card-title-measure-word-1", hidden), "layout", layout(flyer));
}

const title = () => screen.getByText("Standard flyer");

// Astra, dev-finished-20261218 and its retest: at text 2.0 on 320, "Paid in full" split
// "Standard flyer" into "Stan / dard …". Measured, the chip goes under the title instead.
it("puts the chip under the title at text 2.0 on 320, where the title's words do not fit beside it", async () => {
  await render(<JobCard job={job} />);
  // 320 at 2.0: a 256 dp head, a 160 dp chip, leaving 84 for a 122 dp "Standard".
  await lay(256, 160, [122, 76, 210]);
  const head = screen.getByTestId("job-card-head");
  expect(head.props.className).not.toContain("flex-row");
  expect(title().props.className).not.toContain("flex-1");
  expect(within(head).getByText("Paid in full")).toBeTruthy();
});

it("keeps the chip beside the title at text 1.0, on 360 and on 320", async () => {
  await render(<JobCard job={job} />);
  // 360 at 1.0: a 296 dp head and an 80 dp chip; "Standard flyer" is 105 wide.
  await lay(296, 80, [61, 38, 105]);
  expect(screen.getByTestId("job-card-head").props.className).toContain("flex-row");
  expect(title().props.className).toContain("flex-1");
  await lay(256, 80, [61, 38, 105]);
  expect(screen.getByTestId("job-card-head").props.className).toContain("flex-row");
});

it("keeps the chip beside the title until it is measured", async () => {
  await render(<JobCard job={job} />);
  expect(screen.getByTestId("job-card-head").props.className).toContain("flex-row");
});
