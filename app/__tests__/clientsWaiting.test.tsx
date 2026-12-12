import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import ClientsWaitingScreen from "@/app/clients-waiting";
import * as api from "@/lib/api";
import { invalidate } from "@/lib/live";
import { normalizeShopStatus } from "@/lib/shopStatus";
import { useSession } from "@/store/session";
import { useShopStatus } from "@/store/shopStatus";
import { useToasts } from "@/store/toasts";

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockCanGoBack = true;

jest.mock("expo-router", () => ({
  router: {
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    dismissTo: (...args: unknown[]) => mockDismissTo(...args),
    canGoBack: () => mockCanGoBack,
  },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getClientsWaiting: jest.fn(),
  getShopStatus: jest.fn(),
  updateShopStatus: jest.fn(),
}));

const mockedApi = api as jest.Mocked<typeof api>;

const OWNER = {
  id: "user_owner",
  role: "supplier" as const,
  name: "Shop Owner",
  email: "owner@example.ph",
  verificationStatus: "approved" as const,
  shopRole: "owner" as const,
};

const STAFF = {
  ...OWNER,
  id: "user_staff",
  name: "Shop Staff",
  shopRole: "staff" as const,
};

const THREE_JOBS = {
  count: 3,
  closed: true,
  clients: [
    { productType: "documents", paper: "a4", quantity: 12, colour: "bw", distanceMeters: 400, needed: "now" },
    { productType: "plans", paper: "a1", quantity: 2, colour: "bw", planType: "whiteprint", distanceMeters: 600, needed: "now" },
    { productType: "documents", paper: "a4", quantity: 1, colour: "colour", distanceMeters: 1200, needed: "now" },
  ],
};

const ONE_JOB = {
  count: 1,
  closed: true,
  clients: [
    { productType: "plans", paper: "a1", quantity: 2, colour: "bw", planType: "whiteprint", distanceMeters: 600, needed: "now" },
  ],
};

const CLOSED_STATUS = normalizeShopStatus({
  version: 5,
  isOpenNow: false,
  expressEnabled: true,
  nightJobs: "off",
  printerDemandPings: true,
  openOptions: { minutes: [60, 180], midnight: true },
})!;

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = true;
  useSession.setState({ user: OWNER, loading: false, sessionWait: null });
  useShopStatus.setState({ status: CLOSED_STATUS, phase: "ready", error: null, saving: false });
  useToasts.getState().clear();
  mockedApi.getClientsWaiting.mockResolvedValue(THREE_JOBS);
  mockedApi.getShopStatus.mockResolvedValue({
    version: 5,
    isOpenNow: false,
    expressEnabled: true,
    nightJobs: "off",
    printerDemandPings: true,
    openOptions: { minutes: [60, 180], midnight: true },
  });
  mockedApi.updateShopStatus.mockResolvedValue({
    version: 6,
    isOpenNow: true,
    expressEnabled: true,
    nightJobs: "off",
    printerDemandPings: true,
    openOptions: { minutes: [60, 180], midnight: true },
  });
});

describe("Clients waiting screen", () => {
  it("shows loading skeletons while the first read is in flight", async () => {
    mockedApi.getClientsWaiting.mockReturnValue(new Promise(() => {}));
    await render(<ClientsWaitingScreen />);

    expect(screen.getByTestId("clients-waiting-loading")).toBeTruthy();
    expect(screen.getByLabelText("Loading clients waiting")).toBeTruthy();
  });

  it("renders 3 waiting jobs, the privacy note, duration chips, and opens for the selected choice", async () => {
    await render(<ClientsWaitingScreen />);

    expect(await screen.findByTestId("clients-waiting-summary")).toBeTruthy();
    expect(screen.getByTestId("clients-waiting-count").props.children).toBe("3");
    expect(screen.getByText("clients near you want to print")).toBeTruthy();
    expect(screen.getByText("You're closed. Open now and they can send to you.")).toBeTruthy();

    expect(screen.getAllByTestId("clients-waiting-row")).toHaveLength(3);
    expect(screen.getByText("12 pages · B&W · A4")).toBeTruthy();
    expect(screen.getByText("400 m")).toBeTruthy();
    expect(screen.getByText("2 sheets · A1 Whiteprint")).toBeTruthy();
    expect(screen.getByText("600 m")).toBeTruthy();
    expect(screen.getByText("1 page · colour · A4")).toBeTruthy();
    expect(screen.getByText("1.2 km")).toBeTruthy();
    expect(screen.getAllByText("Now")).toHaveLength(3);

    expect(
      screen.getByText("Client names stay hidden until they send you the job. Other open shops nearby can take these too."),
    ).toBeTruthy();

    // Default chip is 1 hour (60).
    expect(screen.getByTestId("clients-waiting-chip-60").props.accessibilityState).toMatchObject({ selected: true });

    // Switch to 3 hours (180), then Rest of day ("midnight"), then open.
    await fireEvent.press(screen.getByTestId("clients-waiting-chip-180"));
    expect(screen.getByTestId("clients-waiting-chip-180").props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByTestId("clients-waiting-chip-midnight"));
    expect(screen.getByTestId("clients-waiting-chip-midnight").props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByTestId("clients-waiting-open"));
    await waitFor(() => expect(mockedApi.updateShopStatus).toHaveBeenCalledWith(5, { openFor: "midnight" }));
    expect(mockDismissTo).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("opens for 1 hour (60) by default and 3 hours (180) when selected", async () => {
    const view = await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");

    await fireEvent.press(screen.getByTestId("clients-waiting-open"));
    await waitFor(() => expect(mockedApi.updateShopStatus).toHaveBeenCalledWith(5, { openFor: 60 }));
    await view.unmount();

    mockedApi.updateShopStatus.mockClear();
    useShopStatus.setState({ status: CLOSED_STATUS, phase: "ready", error: null, saving: false });

    await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");
    await fireEvent.press(screen.getByTestId("clients-waiting-chip-180"));
    await fireEvent.press(screen.getByTestId("clients-waiting-open"));
    await waitFor(() => expect(mockedApi.updateShopStatus).toHaveBeenCalledWith(5, { openFor: 180 }));
  });

  it("leaves without opening the shop when Not today is pressed", async () => {
    await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");

    await fireEvent.press(screen.getByTestId("clients-waiting-not-today"));
    expect(mockedApi.updateShopStatus).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("renders the singular 1 job state", async () => {
    mockedApi.getClientsWaiting.mockResolvedValue(ONE_JOB);
    await render(<ClientsWaitingScreen />);

    expect(await screen.findByText("client near you wants to print")).toBeTruthy();
    expect(screen.getByTestId("clients-waiting-count").props.children).toBe("1");
    expect(screen.getAllByTestId("clients-waiting-row")).toHaveLength(1);
    expect(screen.getByText("2 sheets · A1 Whiteprint")).toBeTruthy();
  });

  it("shows These clients found a shop when the list emptied since the push", async () => {
    mockedApi.getClientsWaiting.mockResolvedValue({ count: 0, closed: true, clients: [] });
    await render(<ClientsWaitingScreen />);

    expect(await screen.findByText("These clients found a shop")).toBeTruthy();
    expect(screen.queryByTestId("clients-waiting-open")).toBeNull();
    expect(screen.queryByTestId("clients-waiting-open-for")).toBeNull();

    await fireEvent.press(screen.getByText("Back to Jobs"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("filters Open for chips to status openOptions and keeps all three defaults while status loads", async () => {
    useShopStatus.setState({ status: null, phase: "loading", error: null, saving: false });
    mockedApi.getShopStatus.mockReturnValueOnce(new Promise(() => {}));

    const loadingView = await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");
    expect(screen.getByTestId("clients-waiting-chip-60")).toBeTruthy();
    expect(screen.getByTestId("clients-waiting-chip-180")).toBeTruthy();
    expect(screen.getByTestId("clients-waiting-chip-midnight")).toBeTruthy();
    await loadingView.unmount();

    useShopStatus.setState({
      status: normalizeShopStatus({
        version: 5,
        isOpenNow: false,
        expressEnabled: true,
        nightJobs: "off",
        printerDemandPings: true,
        openOptions: { minutes: [60], midnight: true },
      })!,
      phase: "ready",
      error: null,
      saving: false,
    });

    await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");
    expect(screen.getByTestId("clients-waiting-chip-60")).toBeTruthy();
    expect(screen.queryByTestId("clients-waiting-chip-180")).toBeNull();
    expect(screen.getByTestId("clients-waiting-chip-midnight")).toBeTruthy();
  });

  it("lets a staff member read the list without chips or a yellow button, showing only the owner note", async () => {
    useSession.setState({ user: STAFF, loading: false, sessionWait: null });
    await render(<ClientsWaitingScreen />);

    await screen.findByTestId("clients-waiting-summary");
    expect(screen.getByTestId("clients-waiting-staff-note")).toBeTruthy();
    expect(screen.getByText("Only the owner can open the shop")).toBeTruthy();
    expect(screen.queryByTestId("clients-waiting-open")).toBeNull();
    expect(screen.queryByTestId("clients-waiting-open-for")).toBeNull();

    await fireEvent.press(screen.getByTestId("clients-waiting-not-today"));
    expect(mockedApi.updateShopStatus).not.toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("shows a compact save error without covering chips and succeeds when retrying via the main button", async () => {
    mockedApi.updateShopStatus
      .mockRejectedValueOnce(new api.ApiError(500, { error: "server_error", message: "Could not save." }))
      .mockResolvedValueOnce({
        version: 6,
        isOpenNow: true,
        expressEnabled: true,
        nightJobs: "off",
        printerDemandPings: true,
        openOptions: { minutes: [60, 180], midnight: true },
      });

    await render(<ClientsWaitingScreen />);
    await screen.findByTestId("clients-waiting-summary");

    await fireEvent.press(screen.getByTestId("clients-waiting-open"));
    expect(await screen.findByTestId("clients-waiting-save-error")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    expect(mockDismissTo).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("clients-waiting-open"));
    await waitFor(() => expect(mockedApi.updateShopStatus).toHaveBeenCalledTimes(2));
    expect(mockDismissTo).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("shows the offline state on network failure and recovers on Try again", async () => {
    mockedApi.getClientsWaiting
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce(ONE_JOB);

    await render(<ClientsWaitingScreen />);

    expect(await screen.findByTestId("clients-waiting-error")).toBeTruthy();
    expect(screen.getByText("Could not load clients waiting")).toBeTruthy();
    expect(screen.getByText(/Cannot reach GRIDGO/i)).toBeTruthy();

    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("client near you wants to print")).toBeTruthy();
  });

  it("leaves immediately when the server answers 404 (switch off or older server)", async () => {
    mockedApi.getClientsWaiting.mockRejectedValue(new api.ApiError(404, { error: "not_found" }));
    await render(<ClientsWaitingScreen />);

    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });

  it("refreshes on notifications stream invalidation without polling", async () => {
    mockedApi.getClientsWaiting.mockResolvedValueOnce(THREE_JOBS).mockResolvedValueOnce(ONE_JOB);
    await render(<ClientsWaitingScreen />);

    expect(await screen.findByText("clients near you want to print")).toBeTruthy();
    expect(mockedApi.getClientsWaiting).toHaveBeenCalledTimes(1);

    await act(async () => {
      invalidate("notifications");
    });

    expect(await screen.findByText("client near you wants to print")).toBeTruthy();
    expect(mockedApi.getClientsWaiting).toHaveBeenCalledTimes(2);
  });
});
