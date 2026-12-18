import { render, screen, within } from "@testing-library/react-native";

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

// Astra, dev-finished-20261218: at text 2.0 on 320, "Paid in full" squeezed "Standard flyer" into
// two fragments and an ellipsis. The chip may drop under the title instead.
it("lets the status chip move under the title when both do not fit", async () => {
  await render(<JobCard job={job} />);
  const head = screen.getByTestId("job-card-head");
  expect(head.props.className).toContain("flex-wrap");
  expect(within(head).getByText("Paid in full")).toBeTruthy();
  const title = within(head).getByText("Standard flyer");
  // Half the row at least, so the chip wraps before the title breaks; then the whole row.
  expect(title.props.className).toEqual(expect.stringContaining("basis-1/2"));
  expect(title.props.className).toEqual(expect.stringContaining("grow"));
  expect(title.props.className).not.toContain("flex-1");
});
