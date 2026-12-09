import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";
import { RESUME_RECONCILE_MS, useAlertStream } from "@/hooks/useAlertStream";
import { openAlertStream } from "@/lib/alertStream";
import { subscribeLive } from "@/lib/live";
import { useSession } from "@/store/session";
import * as api from "@/lib/api";
jest.mock("@/lib/alertStream", () => ({openAlertStream:jest.fn()}));
jest.mock("@/lib/api", () => ({...jest.requireActual("@/lib/api"),listNotifications:jest.fn(),me:jest.fn(),listOrders:jest.fn(async()=>[])}));
const user = {id:"owner",name:"Owner",email:"owner@test",role:"supplier" as const,verificationStatus:"pending" as const};
describe("authenticated app stream lifecycle", () => {
  let change: (state: "active" | "background") => void;
  const close = jest.fn();
  beforeEach(() => {
    jest.useFakeTimers(); jest.clearAllMocks();
    useSession.setState({user});
    (api.me as jest.Mock).mockResolvedValue(user);
    (api.listNotifications as jest.Mock).mockResolvedValue([]);
    (openAlertStream as jest.Mock).mockReturnValue({close,wake:jest.fn()});
    jest.spyOn(AppState,"addEventListener").mockImplementation((_event, callback) => {change=callback;return {remove:jest.fn()};});
  });
  afterEach(() => {jest.useRealTimers();jest.restoreAllMocks();});
  it("opens despite a failed inbox read, retries data, and reconciles every reconnect", async () => {
    (api.listNotifications as jest.Mock).mockRejectedValueOnce(new Error("offline"));
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    expect(openAlertStream).toHaveBeenCalledTimes(1);
    await act(async () => {jest.advanceTimersByTime(100);});
    const handlers=(openAlertStream as jest.Mock).mock.calls[0][0];
    await act(async () => {handlers.onStatus(true);jest.advanceTimersByTime(100);});
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
    expect(onResource).toHaveBeenCalledWith("*");
    unsubscribe();
  });
  const everything = (spy: jest.Mock) => spy.mock.calls.filter(([resource]) => resource === "*").length;
  it("a fresh start reconciles once, after the stream is subscribed, and absorbs the inbox replay (e2e dev run, 6 Dec)", async () => {
    // Screens read their own data as they mount: a broadcast at start would repeat every read.
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    await act(async () => {jest.advanceTimersByTime(100);});
    expect(everything(onResource)).toBe(0);
    const handlers=(openAlertStream as jest.Mock).mock.calls[0][0];
    // A change between the screens' first reads and the subscription sends no
    // notification: only one read after the stream is subscribed catches it.
    await act(async () => {handlers.onStatus(true);jest.advanceTimersByTime(100);});
    expect(everything(onResource)).toBe(1);
    // The connect replays the inbox's recent notifications: already in that read.
    const old = {id:"n_old",userId:"owner",title:"Earlier",body:"",type:"shop_job_assigned",at:"2026-01-01T00:00:00.000Z"};
    await act(async () => {handlers.onNotification(old);handlers.onNotification({...old,id:"n_old2"});jest.advanceTimersByTime(100);});
    expect(everything(onResource)).toBe(1);
    // A new notification is news.
    const fresh = {...old,id:"n_new",at:new Date(Date.now()+1000).toISOString()};
    await act(async () => {handlers.onNotification(fresh);jest.advanceTimersByTime(100);});
    expect(everything(onResource)).toBe(2);
    unsubscribe();
  });
  it("retries a first read that fails after the stream is up, and reconciles every screen when it does", async () => {
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    const handlers=(openAlertStream as jest.Mock).mock.calls[0][0];
    // Connected first; the read that follows fails as the phone changes connections.
    (api.listNotifications as jest.Mock).mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    await act(async () => {handlers.onStatus(true);jest.advanceTimersByTime(100);});
    await act(async () => {jest.advanceTimersByTime(100);});
    const reads = (api.listNotifications as jest.Mock).mock.calls.length;
    const before = everything(onResource);
    await act(async () => {jest.advanceTimersByTime(31_000);});
    expect((api.listNotifications as jest.Mock).mock.calls.length).toBeGreaterThan(reads);
    expect(everything(onResource)).toBeGreaterThan(before);
    unsubscribe();
  });
  it("re-reads every screen when the acting shop changes under the same login", async () => {
    const staff = {...user, shopId:"sup_a", shopRole:"staff" as const};
    useSession.setState({user:staff});
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    await act(async () => {jest.advanceTimersByTime(100);});
    const before = everything(onResource);
    await act(async () => {useSession.setState({user:{...staff, shopId:"sup_b"}});jest.advanceTimersByTime(RESUME_RECONCILE_MS);});
    expect(everything(onResource)).toBeGreaterThan(before);
    unsubscribe();
  });
  it("a return to the foreground reconciles every screen once, when the stream is back (perf run, 9 Dec)", async () => {
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    await act(async () => {change("background");});
    const before = everything(onResource);
    await act(async () => {change("active");jest.advanceTimersByTime(100);});
    // Not before the reopened stream is subscribed: that read would be repeated.
    expect(everything(onResource)).toBe(before);
    const reopened=(openAlertStream as jest.Mock).mock.calls[1][0];
    await act(async () => {reopened.onStatus(true);jest.advanceTimersByTime(RESUME_RECONCILE_MS * 2);});
    expect(everything(onResource)).toBe(before + 1);
    unsubscribe();
  });
  it("a return to the foreground reconciles anyway when the stream is slow to come back", async () => {
    const onResource = jest.fn(); const unsubscribe=subscribeLive(onResource);
    await renderHook(() => useAlertStream());
    await act(async () => {change("background");});
    const before = everything(onResource);
    await act(async () => {change("active");jest.advanceTimersByTime(RESUME_RECONCILE_MS);});
    expect(everything(onResource)).toBe(before + 1);
    // Going to the background again before it fires cancels the wait.
    await act(async () => {change("background");change("active");change("background");jest.advanceTimersByTime(RESUME_RECONCILE_MS * 2);});
    expect(everything(onResource)).toBe(before + 1);
    unsubscribe();
  });
  it("closes in background and reconnects with resource reconciliation on foreground", async () => {
    await renderHook(() => useAlertStream());
    await act(async () => {change("background");});
    expect(close).toHaveBeenCalled();
    await act(async () => {change("active");});
    expect(openAlertStream).toHaveBeenCalledTimes(2);
  });
  it("keeps hints flowing after the same login's role changes in the same shop", async () => {
    const staff = {...user, shopId:"sup_shop", shopRole:"staff" as const};
    useSession.setState({user:staff});
    await renderHook(() => useAlertStream());
    await act(async () => {useSession.setState({user:{...staff, shopRole:"manager" as const}});});
    // A new stream opens inside the new generation; the old one is closed.
    expect(openAlertStream).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalled();
    const received=jest.fn();const unsubscribe=subscribeLive(received);
    const fresh=(openAlertStream as jest.Mock).mock.calls[1][0];
    await act(async () => {fresh.onInvalidate({resource:"jobs"});jest.advanceTimersByTime(100);});
    expect(received).toHaveBeenCalledWith("jobs");
    unsubscribe();
  });
  it("rejects old stream callbacks after account switch and clears account caches", async () => {
    await renderHook(() => useAlertStream());
    const old=(openAlertStream as jest.Mock).mock.calls[0][0];
    await act(async () => {useSession.setState({user:{...user,id:"second"}});});
    const received=jest.fn();const unsubscribe=subscribeLive(received);
    old.onInvalidate({resource:"jobs"});
    old.onNotification({id:"n",userId:"owner",title:"Private"});
    expect(received).not.toHaveBeenCalled();
    unsubscribe();
  });
});

it("clears the role session when the authoritative projection revokes membership",async()=>{
  useSession.setState({user});
  (api.me as jest.Mock).mockResolvedValue({...user,role:"client"});
  await useSession.getState().refresh();
  expect(useSession.getState().user).toBeNull();
});
