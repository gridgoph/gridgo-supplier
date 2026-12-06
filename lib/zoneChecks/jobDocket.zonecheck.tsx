import { render, screen } from "@testing-library/react-native";

import JobWorkspaceScreen from "@/app/job/[id]/index";
import { getOrder, type Order } from "@/lib/api";

/**
 * The job screen says one promise once: the docket's "Ready by" and the
 * tracker's estimate beside it are both Manila time, on a phone set to any
 * zone. Run by `lib/__tests__/shopTimesInOtherZones.test.ts` under other zones.
 */
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_1" }),
  useNavigation: () => ({ setOptions: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getMyProductionLapses: jest.fn(async () => ({ lapses: [] })),
  listCalls: jest.fn(async () => []),
}));

const NOW = new Date("2026-12-06T23:50:00+08:00");
const DUE = "2026-12-07T00:10:00+08:00";

function job(): Order {
  return {
    id: "ord_1",
    clientId: "user_client",
    supplierId: "user_supplier",
    riderId: null,
    state: "production",
    productId: "prod_flyers",
    title: "Flyers",
    quantity: 100,
    size: "A5",
    material: "Gloss",
    deadline: DUE,
    readyBy: DUE,
    address: "Davao",
    zone: "davao_central",
    supplierPriceMinor: 100000,
    totalMinor: 112500,
    deliveryFeeMinor: 2500,
    paymentMethod: "qr_manual",
    paymentStatus: "paid",
    payoutMilestones: [],
    payoutHold: false,
    promisedDate: null,
    artworkName: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
    timeline: [],
    // No pace estimate: GRIDGO sends the shop's own readyBy as the ready step's time.
    tracker: {
      version: 1,
      status: "printing",
      readyBy: DUE,
      steps: [
        { key: "sent", status: "done", at: "2026-12-06T20:00:00+08:00" },
        { key: "accepted", status: "done", at: "2026-12-06T20:01:00+08:00" },
        { key: "printing", status: "current", at: "2026-12-06T20:10:00+08:00" },
        { key: "ready", status: "upcoming", at: null, expectedAt: DUE },
        { key: "picked_up", status: "upcoming", at: null },
      ],
    },
  } as unknown as Order;
}

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
  jest.setSystemTime(NOW);
});

it("gives the docket heading and the tracker the same Manila time for one promise", async () => {
  (getOrder as jest.Mock).mockResolvedValue(job());
  await render(<JobWorkspaceScreen />);
  expect((await screen.findAllByText(/^Ready by /)).length).toBeGreaterThan(0);
  const said = (node: { props: Record<string, unknown> }) => [node.props.children].flat().join("");
  // Every "Ready by" on the screen names Manila's 12:10 AM on 7 Dec, and so does the tracker.
  for (const heading of screen.getAllByText(/^Ready by /)) expect(said(heading)).toMatch(/12:10\sAM/);
  expect(screen.getAllByText(/^Ready by /).map(said)).toContainEqual(expect.stringMatching(/^Ready by Mon, Dec 7, 12:10\sAM$/));
  expect(said(screen.getByText(/^about /))).toMatch(/^about 12:10\sAM tomorrow$/);
});
