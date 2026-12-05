import { render, screen } from "@testing-library/react-native";

import JobWorkspaceScreen from "@/app/job/[id]/index";
import type { Order } from "@/lib/api";
import { getOrder } from "@/lib/api";

import owner from "@/lib/__tests__/fixtures/expressProductionOwner.json";

/**
 * An owner's job workspace while a paid file replacement is under review or
 * the client is topping up (gridgo-api#532, #559). The job stays readable —
 * details, chat and Report a problem — but GRIDGO refuses a change request,
 * a colour correction, a new deadline or a cancellation on a held order, so
 * none of those is offered.
 */
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_held" }),
  useNavigation: () => ({ setOptions: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(async () => true) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  scopedArtworkUrl: jest.fn(async () => "https://storage.example/page-1.png"),
  getMyProductionLapses: jest.fn(async () => ({ lapses: [] })),
  listNotifications: jest.fn(async () => []),
}));

const soon = () => new Date(Date.now() + 60_000).toISOString();

function job(fileReplacement?: object): Order {
  const base = structuredClone(owner) as unknown as Order & { expressOrder: Record<string, unknown> };
  return {
    ...base, id: "ord_held", state: "payment_authorized", timeline: base.timeline.slice(0, 1),
    expressOrder: { ...base.expressOrder, status: "accepted", ...(fileReplacement ? { fileReplacement } : {}) },
  } as Order;
}

const review = { changesLeft: 1, locked: false, latest: null, pending: { id: "replacement_1", answerBy: soon(),
  oldUnitCount: 2, newUnitCount: 3, product: { unit: "page" }, printSettings: null } };
const hold = { changesLeft: 1, locked: false, latest: null, pending: null,
  workHold: { reason: "awaiting_client_top_up", deadlineAt: soon() } };

const WORK_CONTROLS = ["Request a change", "Correct the colour price", "Request a new deadline", "Cancel this job"];

beforeEach(() => jest.clearAllMocks());

it("offers cancelling an ordinary paid job, so the held cases below are real", async () => {
  jest.mocked(getOrder).mockResolvedValue(job());
  await render(<JobWorkspaceScreen />);
  expect(await screen.findByText("Cancel this job")).toBeTruthy();
});

describe.each([
  ["a replacement under review", review],
  ["a client's top-up hold", hold],
])("an owner's job during %s", (_what, replacement) => {
  it("keeps the details and Report a problem, and offers no change or cancellation", async () => {
    jest.mocked(getOrder).mockResolvedValue(job(replacement));
    await render(<JobWorkspaceScreen />);
    expect(await screen.findByText("Report a problem with this job")).toBeTruthy();
    expect(screen.getByText(owner.title)).toBeTruthy();
    for (const label of WORK_CONTROLS) expect(screen.queryByText(label)).toBeNull();
  });
});
