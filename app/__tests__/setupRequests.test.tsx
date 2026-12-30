import { render, screen } from "@testing-library/react-native";
import { NewOrders } from "@/components/NewOrders";
import { PrintRequestsEntry } from "@/components/PrintRequestsEntry";
import { useRequestRead } from "@/hooks/usePrintRequests";

jest.mock("@/hooks/usePrintRequests", () => ({ useRequestRead: jest.fn() }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

const now = Date.now();
const active = {
  id: "job", summary: "Posters", mode: "now", status: "waiting", actionBy: "supplier",
  acceptStartsAt: new Date(now - 5000).toISOString(), expiresAt: new Date(now + 60000).toISOString(),
};

it.each([
  [true, {}],
  [true, { status: "discussing" }],
  [false, { status: "agreed" }],
  [false, { status: "expired" }],
  [false, { status: "discussing", actionBy: "client" }],
  [false, { actionBy: null }],
  [false, { actionBy: undefined, status: undefined }],
  [false, { expiresAt: new Date(now - 1).toISOString() }],
  [false, { acceptStartsAt: new Date(now + 30000).toISOString() }],
] as const)("both Jobs entries signal setup waiting=%s for %j", async (waiting, change) => {
  const orders = jest.fn();
  const requests = jest.fn();
  (useRequestRead as jest.Mock).mockReturnValue({ data: [{ ...active, ...change }] });
  await render(<><NewOrders onCheck={orders} /><PrintRequestsEntry onCheck={requests} /></>);
  expect(screen.getByText("New orders")).toBeTruthy();
  expect(orders).toHaveBeenLastCalledWith(waiting ? "waiting" : "clear");
  expect(requests).toHaveBeenLastCalledWith(waiting ? "waiting" : "clear");
});

it("keeps a failed read distinct from a confirmed empty queue", async () => {
  const waiting = jest.fn();
  (useRequestRead as jest.Mock).mockReturnValue({ data: null, error: "Offline" });
  await render(<><NewOrders onCheck={waiting} /><PrintRequestsEntry onCheck={waiting} /></>);
  expect(waiting.mock.calls).toEqual([["failed"], ["failed"]]);
});
