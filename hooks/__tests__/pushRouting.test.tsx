import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAlertsStore } from "@/store/alerts";
import {act,renderHook} from "@testing-library/react-native";
import {usePushNotifications} from "@/hooks/usePushNotifications";
import {useSession} from "@/store/session";
import { invalidate } from "@/lib/live";
import * as api from "@/lib/api";
import {
  CLIENTS_WAITING_NOT_TODAY_ACTION,
  CLIENTS_WAITING_OPEN_ACTION,
} from "@/lib/clientsWaiting";
import { normalizeShopStatus } from "@/lib/shopStatus";
import { useShopStatus } from "@/store/shopStatus";
let mockReady=false;
const mockPush=jest.fn();
const mockLast=jest.fn();
jest.mock("expo-router",()=>({useRouter:()=>({push:mockPush}),useRootNavigationState:()=>mockReady?{key:"root"}:undefined}));
jest.mock("expo-notifications",()=>({
  setNotificationHandler:jest.fn(),getLastNotificationResponseAsync:()=>mockLast(),clearLastNotificationResponseAsync:jest.fn(async()=>{}),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  addNotificationResponseReceivedListener:jest.fn(()=>({remove:jest.fn()})),addNotificationReceivedListener:jest.fn(()=>({remove:jest.fn()})),addPushTokenListener:jest.fn(()=>({remove:jest.fn()}))
}));
jest.mock("@/store/push",()=>({usePush:{getState:()=>({registerIfGranted:jest.fn(),adoptToken:jest.fn()})}}));
jest.mock("@/lib/api",()=>({...jest.requireActual("@/lib/api"),getSettings:jest.fn(),listNotifications:jest.fn(),getOrder:jest.fn(),markNotificationRead:jest.fn(async()=>undefined),getShopStatus:jest.fn(),updateShopStatus:jest.fn()}));
const user={id:"owner",role:"supplier" as const,name:"Owner",email:"owner@test",verificationStatus:"pending" as const};
const response={notification:{request:{identifier:"push_one",content:{data:{notificationId:"n",orderId:"o"}}}}};
beforeEach(()=>{
  jest.useFakeTimers();jest.clearAllMocks();mockReady=false;
  useSession.setState({user,loading:false,sessionWait:null});
  mockLast.mockResolvedValue(response);
  (api.listNotifications as jest.Mock).mockResolvedValue([{id:"n",userId:"owner",title:"Decision",orderId:"o"}]);
});
const realOS=Platform.OS;
afterEach(()=>{jest.useRealTimers();Object.defineProperty(Platform,"OS",{value:realOS,configurable:true});});
/** The release tests are about an Android install; the jest preset runs as iOS. */
const onAndroid=()=>Object.defineProperty(Platform,"OS",{value:"android",configurable:true});

it.each(["android", "ios"])("cleans up only the retired tester data on %s startup", async (os) => {
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });
  useSession.setState({ user: null, loading: true });
  mockLast.mockResolvedValue(null);
  const notifications = jest.requireMock("expo-notifications");
  notifications.getAllScheduledNotificationsAsync.mockResolvedValueOnce([
    { identifier: "gridgo-tester-evening-2026-12-02" },
    { identifier: "job-pickup" },
    { identifier: "gridgo-tester-morning-2026-12-03" },
  ]);
  const retiredKey = "gridgo.supplier.testerProgram.v1";
  const activeKey = "gridgo.supplier.theme";
  await AsyncStorage.setItem(retiredKey, "saved checker state");
  await AsyncStorage.setItem(activeKey, "dark");

  await renderHook(() => usePushNotifications());

  expect(notifications.cancelScheduledNotificationAsync.mock.calls).toEqual([
    ["gridgo-tester-evening-2026-12-02"],
    ["gridgo-tester-morning-2026-12-03"],
  ]);
  await expect(AsyncStorage.getItem(retiredKey)).resolves.toBeNull();
  await expect(AsyncStorage.getItem(activeKey)).resolves.toBe("dark");
  await AsyncStorage.removeItem(activeKey);
});

it("still clears the retired tester state when the scheduler cannot be read", async () => {
  const notifications = jest.requireMock("expo-notifications");
  notifications.getAllScheduledNotificationsAsync.mockRejectedValueOnce(new Error("Native scheduler unavailable"));
  const retiredKey = "gridgo.supplier.testerProgram.v1";
  await AsyncStorage.setItem(retiredKey, "saved checker state");
  mockLast.mockResolvedValue(null);

  await renderHook(() => usePushNotifications());

  await expect(AsyncStorage.getItem(retiredKey)).resolves.toBeNull();
});

it("consumes a tap on a retired reminder without navigating", async () => {
  mockReady = true;
  mockLast.mockResolvedValue({ notification: { request: {
    identifier: "gridgo-tester-evening-2026-12-02",
    content: { data: { type: "tester_reminder" } },
  } } });

  await renderHook(() => usePushNotifications());
  await act(async () => { jest.advanceTimersByTime(100); });

  expect(mockPush).not.toHaveBeenCalled();
  expect(jest.requireMock("expo-notifications").clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
});

it("waits for a real navigator then opens a pending applicant's authorized decision once",async()=>{
  const view=await renderHook(()=>usePushNotifications());
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).not.toHaveBeenCalled();
  mockReady=true;await view.rerender(undefined);
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith("/alerts");
});
it("retains an offline tap and retries after reconnect",async()=>{
  mockReady=true;
  (api.listNotifications as jest.Mock).mockRejectedValueOnce(new Error("offline"));
  await renderHook(()=>usePushNotifications());
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).not.toHaveBeenCalled();
  await act(async()=>{invalidate("*");});
  expect(mockPush).toHaveBeenCalledTimes(1);
});
it("routes an older notification absent from the inbox page to the authorized inbox",async()=>{
  mockReady=true;(api.listNotifications as jest.Mock).mockResolvedValue([]);
  await renderHook(()=>usePushNotifications());
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).toHaveBeenCalledWith("/alerts");
});

it("waits for session hydration to finish after the navigator is ready",async()=>{
  mockReady=true;useSession.setState({loading:true});
  await renderHook(()=>usePushNotifications());
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).not.toHaveBeenCalled();
  await act(async()=>{useSession.setState({loading:false});});
  await act(async()=>{jest.advanceTimersByTime(100);});
  expect(mockPush).toHaveBeenCalledTimes(1);
});

it("keeps a newer screen reconciliation when an older foreground push read returns", async () => {
  mockLast.mockResolvedValue(null);
  useAlertsStore.setState({ unreadCount: 0, dismissed: [], deleted: [] });
  let receive!: (items: api.Notification[]) => void;
  (api.listNotifications as jest.Mock)
    .mockReturnValueOnce(new Promise((resolve) => { receive = resolve; }))
    .mockResolvedValue([{ id: "one", read: false }, { id: "two", read: false }]);
  await renderHook(() => usePushNotifications());
  const notifications = jest.requireMock("expo-notifications");
  const onPush = notifications.addNotificationReceivedListener.mock.calls.at(-1)[0] as () => void;
  await act(async () => { onPush(); });
  await act(async () => { await useAlertsStore.getState().refresh(); });
  expect(useAlertsStore.getState().unreadCount).toBe(2);
  await act(async () => { receive([{ id: "one", read: false } as api.Notification]); });
  expect(useAlertsStore.getState().unreadCount).toBe(2);
});


it.each(["cold start", "background"])("opens release download while signed out from %s", async mode => {
  onAndroid();
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  useSession.setState({ user: null });
  const release = { notification: { request: { identifier: "release-tap", content: {
    title: "GRIDGO Supplier 1.0.123 is ready", data: { type: "announcement" },
  } } } };
  mockLast.mockResolvedValue(mode === "cold start" ? release : null);
  const view = await renderHook(() => usePushNotifications());
  if (mode === "background") {
    const onTap = jest.requireMock("expo-notifications").addNotificationResponseReceivedListener.mock.calls.at(-1)[0];
    await act(async () => { onTap(release); onTap(release); });
  }
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(open).toHaveBeenCalledWith("https://gridgo.talasora.com/downloads/gridgo-supplier.apk");
  expect(open).toHaveBeenCalledTimes(1);
  expect(jest.requireMock("expo-notifications").clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  expect(mockPush).not.toHaveBeenCalled();
  await view.unmount();
  open.mockRestore();
});

it("opens Google Play, never the APK download, from a Play notice on a Play build", async () => {
  onAndroid();
  process.env.EXPO_PUBLIC_APP_DISTRIBUTION = "play";
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  useSession.setState({ user: null });
  mockLast.mockResolvedValue({ notification: { request: { identifier: "play-tap", content: {
    title: "GRIDGO Supplier 1.0.123 is on the Play Store",
    data: { type: "announcement", releaseChannel: "play", storeTarget: "play_store" },
  } } } });
  const view = await renderHook(() => usePushNotifications());
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith("market://details?id=ph.gridgo.supplier");
  expect(mockPush).not.toHaveBeenCalled();
  await view.unmount();
  open.mockRestore();
  delete process.env.EXPO_PUBLIC_APP_DISTRIBUTION;
});

it("opens TestFlight from a TestFlight notice on an iPhone, and ignores the APK notice there", async () => {
  Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  useSession.setState({ user: null });
  mockLast.mockResolvedValue(null);
  const view = await renderHook(() => usePushNotifications());
  const onTap = jest.requireMock("expo-notifications").addNotificationResponseReceivedListener.mock.calls.at(-1)[0];
  await act(async () => {
    onTap({ notification: { request: { identifier: "apk-tap", content: {
      title: "GRIDGO Supplier 1.0.123 is ready", data: { type: "announcement", releaseChannel: "apk", storeTarget: "apk_download" },
    } } } });
    onTap({ notification: { request: { identifier: "ios-tap", content: {
      title: "GRIDGO Supplier 1.0.123 is in TestFlight", data: { type: "announcement", releaseChannel: "ios", storeTarget: "testflight" },
    } } } });
  });
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(open.mock.calls).toEqual([["itms-beta://"]]);
  await view.unmount();
  open.mockRestore();
});

describe("play_optin", () => {
  const optInTap = { notification: { request: { identifier: "push_optin", content: { data: { notificationId: "p", type: "play_optin" } } } } };
  beforeEach(() => {
    mockLast.mockResolvedValue(optInTap);
    (api.listNotifications as jest.Mock).mockResolvedValue([{ id: "p", userId: "owner", title: "Help us launch", type: "play_optin", orderId: null }]);
  });

  it("opens the tester steps for an Owner, approved or still waiting", async () => {
    mockReady = true;
    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/play-optin?from=push");
  });

  it("sends a Staff login to Alerts, since the steps are the Owner's", async () => {
    mockReady = true;
    useSession.setState({ user: { ...user, shopRole: "staff" } as never });
    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/alerts");
  });
});

describe("printer_demand v3 (Clients waiting) vs older pushes", () => {
  const approvedOwner = { ...user, verificationStatus: "approved" as const, shopRole: "owner" as const };
  const approvedStaff = { ...approvedOwner, id: "staff", shopRole: "staff" as const };
  const closedStatus = normalizeShopStatus({
    version: 3,
    isOpenNow: false,
    expressEnabled: true,
    nightJobs: "off",
    printerDemandPings: true,
    openOptions: { minutes: [60, 180], midnight: true },
  })!;

  beforeEach(() => {
    mockReady = true;
    useSession.setState({ user: approvedOwner, loading: false, sessionWait: null });
    useShopStatus.setState({ status: closedStatus, phase: "ready", error: null, saving: false });
    (api.getShopStatus as jest.Mock).mockReset().mockResolvedValue({
      version: 3,
      isOpenNow: false,
      expressEnabled: true,
      nightJobs: "off",
      printerDemandPings: true,
      openOptions: { minutes: [60, 180], midnight: true },
    });
    (api.updateShopStatus as jest.Mock).mockReset().mockResolvedValue({
      version: 4,
      isOpenNow: true,
      expressEnabled: true,
      nightJobs: "off",
      printerDemandPings: true,
      openOptions: { minutes: [60, 180], midnight: true },
    });
  });

  it("routes a real v3 inbox row with no demandVersion to Clients waiting", async () => {
    mockLast.mockResolvedValue({
      notification: {
        request: {
          identifier: "push_cw_no_version",
          content: {
            title: "3 clients near you want to print now",
            body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
            data: { notificationId: "ntf_cw_no_version", type: "printer_demand" },
          },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_cw_no_version",
        userId: "owner",
        type: "printer_demand",
        title: "3 clients near you want to print now",
        body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
      },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
  });

  it("routes a printer_demand v3 push to Clients waiting for Owner and Staff", async () => {
    const v3Tap = {
      notification: {
        request: {
          identifier: "push_cw_owner",
          content: {
            title: "3 clients near you want to print now",
            body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
            data: { notificationId: "ntf_cw", type: "printer_demand" },
          },
        },
      },
    };
    mockLast.mockResolvedValue(v3Tap);
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_cw",
        userId: "owner",
        type: "printer_demand",
        demandVersion: 3,
        title: "3 clients near you want to print now",
        body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
      },
    ]);

    const ownerView = await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
    await ownerView.unmount();

    mockPush.mockClear();
    useSession.setState({ user: approvedStaff, loading: false, sessionWait: null });
    mockLast.mockResolvedValue({
      notification: {
        request: {
          identifier: "push_cw_staff",
          content: {
            title: "A client needs plans now",
            body: "2 sheets A1 Whiteprint, 600 m from your shop. Open now and the job can be yours.",
            data: { notificationId: "ntf_cw_staff", type: "printer_demand" },
          },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_cw_staff",
        userId: "staff",
        type: "printer_demand",
        title: "A client needs plans now",
        body: "2 sheets A1 Whiteprint, 600 m from your shop. Open now and the job can be yours.",
      },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
  });

  it("keeps older printer_demand pushes on Open for a while? for Owner and Alerts for Staff", async () => {
    const legacyTap = {
      notification: {
        request: {
          identifier: "push_legacy",
          content: {
            title: "Jobs waiting while you are closed",
            body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
            data: { notificationId: "ntf_legacy", type: "printer_demand" },
          },
        },
      },
    };
    mockLast.mockResolvedValue(legacyTap);
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_legacy",
        userId: "owner",
        type: "printer_demand",
        demandVersion: 2,
        title: "Jobs waiting while you are closed",
        body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
      },
    ]);

    const ownerView = await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/open-for-a-while");
    await ownerView.unmount();

    mockPush.mockClear();
    useSession.setState({ user: approvedStaff, loading: false, sessionWait: null });
    mockLast.mockResolvedValue({
      notification: {
        request: {
          identifier: "push_legacy_staff",
          content: { data: { notificationId: "ntf_legacy_staff", type: "printer_demand" } },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_legacy_staff",
        userId: "staff",
        type: "printer_demand",
        demandVersion: 2,
        title: "Jobs waiting while you are closed",
        body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
      },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/alerts");
  });

  it("handles the Open for 1 hour push button for Owner and sends Staff to Clients waiting", async () => {
    mockLast.mockResolvedValue({
      actionIdentifier: CLIENTS_WAITING_OPEN_ACTION,
      notification: {
        request: {
          identifier: "push_open_1h",
          content: { data: { notificationId: "ntf_cw_1h", type: "printer_demand" } },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      { id: "ntf_cw_1h", userId: "owner", type: "printer_demand", demandVersion: 3, title: "3 clients near you want to print now", body: "You're closed. Nearest is 400 m away." },
    ]);

    const ownerView = await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(api.updateShopStatus).toHaveBeenCalledWith(3, { openFor: 60 });
    expect(mockPush).toHaveBeenCalledWith("/(tabs)/home");
    await ownerView.unmount();

    mockPush.mockClear();
    (api.updateShopStatus as jest.Mock).mockClear();
    useSession.setState({ user: approvedStaff, loading: false, sessionWait: null });
    mockLast.mockResolvedValue({
      actionIdentifier: CLIENTS_WAITING_OPEN_ACTION,
      notification: {
        request: {
          identifier: "push_open_1h_staff",
          content: { data: { notificationId: "ntf_cw_1h_staff", type: "printer_demand" } },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      { id: "ntf_cw_1h_staff", userId: "staff", type: "printer_demand", demandVersion: 3, title: "3 clients near you want to print now", body: "You're closed. Nearest is 400 m away." },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(api.updateShopStatus).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
  });

  it("skips saving openFor: 60 when the shop is already open so an older push never shortens hours", async () => {
    (api.getShopStatus as jest.Mock).mockResolvedValueOnce({
      version: 7,
      isOpenNow: true,
      expressEnabled: true,
      nightJobs: "off",
      printerDemandPings: true,
      openOptions: { minutes: [60, 180], midnight: true },
    });
    mockLast.mockResolvedValue({
      actionIdentifier: CLIENTS_WAITING_OPEN_ACTION,
      notification: {
        request: {
          identifier: "push_already_open",
          content: { data: { notificationId: "ntf_cw_open", type: "printer_demand" } },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_cw_open",
        userId: "owner",
        type: "printer_demand",
        title: "3 clients near you want to print now",
        body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
      },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(api.getShopStatus).toHaveBeenCalledTimes(1);
    expect(api.updateShopStatus).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("handles the Not today push button without navigating or opening the shop", async () => {
    mockLast.mockResolvedValue({
      actionIdentifier: CLIENTS_WAITING_NOT_TODAY_ACTION,
      notification: {
        request: {
          identifier: "push_not_today",
          content: { data: { notificationId: "ntf_cw_no", type: "printer_demand" } },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      { id: "ntf_cw_no", userId: "owner", type: "printer_demand", demandVersion: 3, title: "3 clients near you want to print now", body: "You're closed. Nearest is 400 m away." },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(api.updateShopStatus).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(api.markNotificationRead).toHaveBeenCalledWith("ntf_cw_no");
    expect(jest.requireMock("expo-notifications").clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  });

  it("routes a clients_waiting_recap push tap to /clients-waiting for Owner and Staff", async () => {
    mockLast.mockResolvedValue({
      notification: {
        request: {
          identifier: "push_recap_owner",
          content: {
            title: "You missed 5 clients yesterday",
            body: "They looked for prints near you while you were closed. Turn on Open for a while next time.",
            data: { notificationId: "ntf_recap_1", type: "clients_waiting_recap" },
          },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_recap_1",
        userId: "owner",
        type: "clients_waiting_recap",
        title: "You missed 5 clients yesterday",
        body: "They looked for prints near you while you were closed. Turn on Open for a while next time.",
      },
    ]);

    const ownerView = await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
    await ownerView.unmount();

    mockPush.mockClear();
    useSession.setState({ user: approvedStaff, loading: false, sessionWait: null });
    mockLast.mockResolvedValue({
      notification: {
        request: {
          identifier: "push_recap_staff",
          content: {
            title: "You missed 5 clients yesterday",
            body: "They looked for prints near you while you were closed. Turn on Open for a while next time.",
            data: { notificationId: "ntf_recap_2", type: "clients_waiting_recap" },
          },
        },
      },
    });
    (api.listNotifications as jest.Mock).mockResolvedValue([
      {
        id: "ntf_recap_2",
        userId: "staff",
        type: "clients_waiting_recap",
        title: "You missed 5 clients yesterday",
        body: "They looked for prints near you while you were closed. Turn on Open for a while next time.",
      },
    ]);

    await renderHook(() => usePushNotifications());
    await act(async () => { jest.advanceTimersByTime(100); });
    expect(mockPush).toHaveBeenCalledWith("/clients-waiting");
  });
});

it("discards an offline tap when the same login opens another shop", async () => {
  mockReady = true;
  (api.listNotifications as jest.Mock).mockRejectedValueOnce(new Error("offline"));
  await renderHook(() => usePushNotifications());
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(mockPush).not.toHaveBeenCalled();
  await act(async () => { useSession.setState({ user: { ...user, shopId: "other-shop" } }); });
  await act(async () => { invalidate("*"); jest.advanceTimersByTime(100); });
  expect(mockPush).not.toHaveBeenCalled();
});

it.each([true, false])("checks the owned new-order notice and switch (%s) before opening", async (enabled) => {
  mockReady = true;
  useSession.setState({ user: { ...user, verificationStatus: "approved" } });
  (api.getSettings as jest.Mock).mockResolvedValue({ oneOrderFlow: { enabled } });
  (api.listNotifications as jest.Mock).mockResolvedValue([
    { id: "n", type: "order_flow_update", oneOrderFlow: true, orderFlowRequestId: "owned" },
  ]);
  await renderHook(() => usePushNotifications());
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(mockPush).toHaveBeenCalledWith(enabled ? { pathname: "/new-order/[id]", params: { id: "owned" } } : "/alerts");
});
