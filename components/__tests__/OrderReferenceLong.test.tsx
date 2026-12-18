import { render, screen } from "@testing-library/react-native";
import { Dimensions, StyleSheet } from "react-native";

import { JobCard } from "@/components/JobCard";
import { OrderReference } from "@/components/OrderReference";
import type { Order } from "@/lib/api";

jest.mock("@/hooks/useNow", () => ({
  useNow: () => new Date("2026-12-19T12:00:00+08:00"),
}));

const classes = (node: { props: { className?: string } } | null | undefined) => (node?.props.className ?? "").split(" ");

const UUID = "3f2c1a9e-1b2c-4d5e-8f90-123456789abc";

/** A finished Express job, the way All jobs > Finished lists it. */
const finished: Order = {
  id: UUID, clientId: "client", supplierId: "supplier", riderId: null,
  state: "completed", productId: "flyers", title: "Standard flyer", quantity: 10,
  size: "", material: "", deadline: null, address: "", zone: "",
  supplierPriceMinor: 3600, totalMinor: 3850, deliveryFeeMinor: 0,
  paymentMethod: "cash", paymentStatus: "paid", promisedDate: null, artworkName: null,
  orderType: "express", fulfillmentMode: "pickup",
  createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T01:00:00Z", timeline: [],
} as unknown as Order;

beforeEach(() => {
  // Astra's view: text 2.0 on a 320dp page.
  Dimensions.set({ window: { width: 320, height: 800, scale: 2, fontScale: 2 } });
});

/*
  Astra, dev-layout-20261219: on a Finished card, a full UUID reference was cut to one line
  and its ellipsis ran past the rounded chip at text 2.0 on 320dp. Jest cannot measure the
  line, so this pins what keeps it inside: the chip is no wider than its row and the
  reference wraps (at its hyphens) instead of being cut short.
*/
it("keeps a full UUID reference inside its chip on a Finished job card", async () => {
  await render(<JobCard job={finished} />);
  const text = screen.getByText("3F2C1A9E-1B2C-4D5E-8F90-123456789ABC");
  expect(text.props.numberOfLines).toBeUndefined();
  expect(classes(text)).toEqual(expect.arrayContaining(["min-w-0", "shrink"]));
  const chip = screen.getByTestId("order-reference");
  expect(classes(chip)).toEqual(expect.arrayContaining(["max-w-full", "rounded-md"]));
  expect(chip.props.accessibilityLabel).toBe("Order reference 3F2C1A9E 1B2C 4D5E 8F90 123456789ABC");
  // The hash keeps its size beside the wrapped reference.
  const hash = chip.children[0] as { props: { style?: unknown } };
  expect(StyleSheet.flatten(hash.props.style as never)).toMatchObject({ flexShrink: 0 });
});

it("leaves a grouped delivery reference the pill it was, on one line", async () => {
  await render(<OrderReference id="ord_7d519e652b99" />);
  const text = screen.getByText("7D51-9E65-2B99");
  expect(text.props.numberOfLines).toBe(1);
  expect(classes(text)).not.toContain("shrink");
  expect(classes(screen.getByTestId("order-reference"))).toContain("rounded-pill");
});
