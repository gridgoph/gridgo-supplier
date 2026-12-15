import { act, renderHook } from "@testing-library/react-native";

import { useLegalGate } from "@/hooks/useLegalGate";
import { useSupportChatUnread } from "@/hooks/useSupportChatUnread";
import * as api from "@/lib/api";
import * as support from "@/lib/supportChatStream";
import { useAccreditationDocs } from "@/store/accreditationDocs";
import { useJobDraft, useJobDrafts } from "@/store/jobDrafts";
import { useExtraAgreements } from "@/store/expressExtras";
import { usePriceLock } from "@/store/priceLock";
import { useListingWizard } from "@/store/listingWizard";
import { useSetupNudge } from "@/store/setupNudge";
import { useLegalConsent } from "@/store/legalConsent";
import { useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";
import { useSupportChatStore } from "@/store/supportChat";

const owner = { id: "A", name: "Jo", role: "supplier" as const, email: "", verificationStatus: "approved" as const };
const second = { ...owner, shopId: "B", shopRole: "owner" as const };

beforeEach(() => {
  useSession.getState().adoptClerkUser(owner);
});

afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearClerkIdentity();
});

it("reopens the Operations stream for the same owner and drops the previous badge even offline", async () => {
  const close = jest.fn();
  const open = jest.spyOn(support, "openSupportChatStream").mockReturnValue({ close });
  const read = jest.spyOn(api, "getSupportChatMe")
    .mockResolvedValueOnce({ unreadCount: 7, thread: null, messages: [] })
    .mockRejectedValueOnce(new Error("offline"));
  const view = await renderHook(() => useSupportChatUnread());
  expect(useSupportChatStore.getState().unreadCount).toBe(7);
  await act(async () => { useSession.getState().adoptClerkUser(second); });
  expect(close).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(2);
  expect(useSupportChatStore.getState().unreadCount).toBe(0);
  await view.unmount();
});

it("clears Messages before the new shop’s first read", () => {
  useShopInboxStore.getState().setUnreadCount(5);
  useSession.getState().adoptClerkUser(second);
  expect(useShopInboxStore.getState().unreadCount).toBe(0);
});

it("checks each owner shop, skips Staff and starts fresh when returning from Staff", async () => {
  const clear = { blocking: false, pending: [], notices: [] };
  const read = jest.spyOn(api, "getLegalPending")
    .mockResolvedValueOnce(clear)
    .mockResolvedValueOnce({ blocking: true, pending: [{ id: "terms-b" } as api.LegalVersion], notices: [] })
    .mockResolvedValueOnce(clear);
  const view = await renderHook(() => useLegalGate());
  expect(useLegalConsent.getState().status).toBe("clear");
  await act(async () => { useSession.getState().adoptClerkUser(second); });
  expect(useLegalConsent.getState()).toMatchObject({ status: "blocked", pending: [{ id: "terms-b" }] });
  await act(async () => { useSession.getState().adoptClerkUser({ ...owner, shopId: "C", shopRole: "staff" }); });
  expect(read).toHaveBeenCalledTimes(2);
  expect(useLegalConsent.getState()).toMatchObject({ status: "clear", pending: [] });
  await act(async () => {
    useSession.getState().adoptClerkUser(owner);
    expect(useLegalConsent.getState().status).toBe("unknown");
  });
  expect(read).toHaveBeenCalledTimes(3);
  await view.unmount();
});

it("keeps accreditation papers in the shop that picked them", async () => {
  const view = await renderHook(() => useAccreditationDocs((s) => s));
  await act(async () => {
    view.result.current.add("business_permit", {
      uri: "file:///permit-a.jpg", fileName: "permit-a.jpg", mimeType: "image/jpeg", sizeBytes: 42,
    });
  });
  expect(view.result.current.entries.business_permit?.picked.fileName).toBe("permit-a.jpg");
  await act(async () => { useSession.getState().adoptClerkUser(second); });
  expect(view.result.current.entries).toEqual({});
  await act(async () => { useSession.getState().adoptClerkUser(owner); });
  expect(view.result.current.entries.business_permit?.picked.fileName).toBe("permit-a.jpg");
  await view.unmount();
});

it("leaves the previous shop’s setup prompt and listing wizard behind", () => {
  useListingWizard.getState().remember("listing-a", "price");
  useSetupNudge.setState({ sheetOpen: true, remaining: 2 });
  useSession.getState().adoptClerkUser(second);
  expect(useListingWizard.getState()).toMatchObject({ listingId: null, step: "pick" });
  expect(useSetupNudge.getState()).toMatchObject({ sheetOpen: false, remaining: 0, item: null });
});

it("separates notes, prices and extra agreements when a job is offered to both shops", async () => {
  useJobDrafts.getState().setNote("job", "shop A only");
  useJobDrafts.getState().setAccept("job", { finalTotal: "160" });
  useExtraAgreements.getState().remember("job", "binding", "message-a");
  usePriceLock.getState().lock("job", "Paid");
  const view = await renderHook(() => useJobDraft("job"));
  await act(async () => { useSession.getState().adoptClerkUser(second); });
  expect(view.result.current).toMatchObject({ note: "", accept: { finalTotal: "" } });
  expect(useExtraAgreements.getState().byOrder).toEqual({});
  expect(usePriceLock.getState().locked).toEqual({});
  await act(async () => {
    useJobDrafts.getState().setNote("job", "shop B only");
    useSession.getState().adoptClerkUser(owner);
  });
  expect(view.result.current).toMatchObject({ note: "shop A only", accept: { finalTotal: "160" } });
  await view.unmount();
});
