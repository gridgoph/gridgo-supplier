import { fireEvent, render, screen } from "@testing-library/react-native";

import { TodoRow } from "@/components/TodoRow";
import type { Obligation } from "@/lib/homeBoard";

/**
 * An approved job lower on the floor (an Express card or another job on top)
 * is a compact row. Its next step is Ready, but the proof it still owes must
 * stay on the row with its own Photos action, as it did before Ready led.
 */
const approved: Obligation = {
  id: "ord_booklets:produce",
  orderId: "ord_booklets",
  kind: "produce",
  title: "Booklets",
  detail: "Due in 42 hours",
  actionLabel: "Ready for rider pickup",
  route: "/job/[id]/handoff",
  actionKind: "ready_for_pickup",
  status: { label: "Approved", tone: "success", icon: "circle-check" },
  urgency: "ok",
  alsoOwed: { label: "Add start-of-production proof", actionKind: "add_proof", route: "/job/[id]/fulfilment", amountMinor: 16000 },
} as Obligation;

const ready = { label: "Ready", route: "/job/[id]/handoff", kind: "ready_for_pickup" } as const;

it("keeps Ready as the row's step and the owed proof, with its amount and Photos action, under it", async () => {
  const onQuick = jest.fn();
  const onAlsoOwed = jest.fn();
  await render(
    <TodoRow obligation={approved} quick={ready} onOpen={jest.fn()} onQuick={onQuick} onAlsoOwed={onAlsoOwed} />,
  );
  expect(screen.getByTestId("todo-quick-ready")).toBeTruthy();
  expect(screen.getByText("₱160.00 waits on a photo from you")).toBeTruthy();
  fireEvent.press(screen.getByTestId("todo-also-owed"));
  expect(onAlsoOwed).toHaveBeenCalledTimes(1);
  expect(onQuick).not.toHaveBeenCalled();
});

it("names the owed photo without its amount for Staff", async () => {
  await render(
    <TodoRow obligation={approved} quick={ready} hideMoney onOpen={jest.fn()} onQuick={jest.fn()} onAlsoOwed={jest.fn()} />,
  );
  expect(screen.getByText("A photo from you is still owed")).toBeTruthy();
  expect(screen.queryByText(/₱/)).toBeNull();
  expect(screen.getByTestId("todo-also-owed")).toBeTruthy();
});
