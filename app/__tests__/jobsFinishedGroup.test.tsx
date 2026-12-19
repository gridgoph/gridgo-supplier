import { render, screen, within } from "@testing-library/react-native";
import * as api from "@/lib/api";
import JobsScreen from "@/app/(tabs)/jobs";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), listJobs: jest.fn() }));
jest.mock("@/components/JobCard", () => ({
  JobCard: ({ job }: { job: { title: string } }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text>{job.title}</Text>;
  },
}));
jest.mock("@/components/JobDocketRail", () => ({ JobDocketRail: () => null }));

const job = (id: string, title: string, state: string, extra: object = {}) => ({
  id,
  title,
  state,
  timeline: [],
  createdAt: "2026-12-17T00:00:00.000Z",
  readyBy: "2026-12-19T08:00:00.000Z",
  ...extra,
});

it("puts a paid-out, completed or cancelled job under Finished, never In flight (Astra 885C-48C8-B10B)", async () => {
  (api.listJobs as jest.Mock).mockResolvedValue([
    job("ord_live", "Live rider job", "rider_assigned"),
    job("ord_paid", "Paid-out flyers", "payout_released", { issueWindowOpenedAt: "2026-12-18T06:36:00.000Z" }),
    job("ord_done", "Completed stickers", "completed", { issueWindowOpenedAt: "2026-12-17T06:00:00.000Z" }),
    job("ord_cancel", "Cancelled banner", "cancelled"),
    job("ord_window", "Delivered menu", "issue_window_open"),
  ]);
  const view = await render(<JobsScreen />);
  const finished = await screen.findByTestId("jobs-finished");
  expect(within(finished).getByText("FINISHED")).toBeTruthy();
  const titles = ["Paid-out flyers", "Completed stickers", "Cancelled banner"];
  for (const title of titles) expect(within(finished).getByText(title)).toBeTruthy();
  // The client can still report on a delivered job: GRIDGO has not closed it.
  expect(within(finished).queryByText("Delivered menu")).toBeNull();
  expect(within(finished).queryByText("Live rider job")).toBeNull();
  expect(screen.getByText("IN FLIGHT")).toBeTruthy();
  // Newest finish first under the default sort.
  const order = within(finished)
    .getAllByText(/flyers|stickers|banner/)
    .map((node) => node.props.children);
  expect(order).toEqual(titles);
  await view.unmount();
});

it("does not say every job is waiting on someone when all of them are finished", async () => {
  (api.listJobs as jest.Mock).mockResolvedValue([job("ord_paid", "Paid-out flyers", "payout_released")]);
  const view = await render(<JobsScreen />);
  expect(await screen.findByText("FINISHED")).toBeTruthy();
  expect(screen.queryByText("IN FLIGHT")).toBeNull();
  expect(screen.queryByText(/Every job here is waiting/)).toBeNull();
  await view.unmount();
});
