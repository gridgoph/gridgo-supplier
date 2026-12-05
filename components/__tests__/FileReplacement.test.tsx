import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import PrintScreen from "@/app/job/[id]/print";
import { setLiveOwner } from "@/lib/live";
import { askConfirm } from "@/store/sheets";
import { unpaidReplacementOutcome } from "@/lib/expressOrder";
import { ArtworkPanel } from "@/components/ArtworkPanel";
import { ExpressJobCard } from "@/components/express/ExpressJobCard";
import * as api from "@/lib/api";
import { actionsForJob } from "@/lib/jobState";
import { resetServerClock } from "@/lib/serverClock";
import { useToasts } from "@/store/toasts";
import owner from "@/lib/__tests__/fixtures/expressProductionOwner.json";
import resendOwner from "@/lib/__tests__/fixtures/expressResendOwner.json";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
let mockFocused = true;
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() }, useLocalSearchParams: () => ({ id: "ord_review" }),
  useIsFocused: () => mockFocused,
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/store/sheets", () => ({ ...jest.requireActual("@/store/sheets"), askConfirm: jest.fn() }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  respondToFileReplacement: jest.fn(),
  scopedArtworkUrl: jest.fn(),
  getOrder: jest.fn(), transitionOrder: jest.fn(), listNotifications: jest.fn(async () => []),
}));

const jobId = "ord_review";
const base = `/orders/${jobId}/express/artwork/revised`;
const read = { fileId: "revised", previewPath: base + "/preview", downloadPath: base + "/download" };
const print = { fileId: "revised", paper: "a4", copies: 1, pages: { total: 12, printed: 2, range: "5-6" }, colour: "bw", layout: "fit_to_paper",
  outputAlreadyApplied: true, productionPrint: { colour: "as_prepared", layout: "actual_size_centered", orientation: "auto", pageRange: null } };

function job(replacement?: object, state = "payment_authorized"): api.Order {
  return { ...owner, id: jobId, state, expressOrder: {
    ...owner.expressOrder, status: "accepted", printSettings: [print],
    ...(replacement ? { fileReplacement: replacement, artworkReads: [read] } : {}),
  } } as unknown as api.Order;
}

function pending(answerBy = new Date(Date.now() + 60_000).toISOString()) {
  return { locked: false, pending: { id: "replacement_1", oldUnitCount: 12, newUnitCount: 2,
    answerBy, product: { unit: "page" }, printSettings: print } };
}

const reload = jest.fn(async () => undefined);
beforeEach(() => {
  jest.clearAllMocks();
  setLiveOwner(null);
  setLiveOwner("supplier");
  mockFocused = true;
  jest.mocked(askConfirm).mockResolvedValue(true);
  jest.mocked(api.getOrder).mockResolvedValue(job(pending()));
  resetServerClock();
  useToasts.getState().clear();
  jest.mocked(api.respondToFileReplacement).mockResolvedValue({ expressOrder: { fileReplacement: { latest: { shopAnswer: "accepted" } } } });
  jest.mocked(api.scopedArtworkUrl).mockResolvedValue("https://storage.example/page-1.png");
});

it("replaces production actions on a live card update, then restores them for the accepted file", async () => {
  const initial = job();
  const next = job(pending());
  const card = await render(<ExpressJobCard job={initial} reload={reload} staff />);
  expect(screen.queryByText("The client sent a new file")).toBeNull();
  expect(screen.getByText("Print")).toBeTruthy();
  await card.rerender(<ExpressJobCard job={next} reload={reload} staff />);
  // The card keeps the job's identity; a status chip says why its actions stopped.
  expect(screen.getByText("Review new file")).toBeTruthy();
  expect(screen.getByTestId("express-card-work")).toBeTruthy();
  expect(screen.queryByText("Print")).toBeNull();
  expect(screen.getByText("The client sent a new file")).toBeTruthy();
  expect(screen.getByText("12 → 2 pages")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open new file" })).toBeTruthy();
  expect(screen.getByText(/Answer by/)).toBeTruthy();
  expect(api.scopedArtworkUrl).toHaveBeenCalledWith(read, "preview");
  expect(screen.getByText(/Colours as prepared.*Actual size.*Auto orientation.*All output pages/)).toBeTruthy();
  expect(screen.queryByText(/Pages 5-6|Fit to page/)).toBeNull();
  expect(actionsForJob(next)).toEqual([]);
  expect(screen.queryByText("It's ready")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Accept replacement" }));
  expect(api.respondToFileReplacement).toHaveBeenCalledWith(jobId, "replacement_1", "accept");
  expect(reload).toHaveBeenCalledTimes(1);
  await card.rerender(<ExpressJobCard job={job({ latest: { shopAnswer: "accepted" } })} reload={reload} staff />);
  expect(screen.getByText("Replacement accepted. Use the new print file.")).toBeTruthy();
  expect(screen.getByText("Print")).toBeTruthy();
  await card.rerender(<ExpressJobCard job={job({ locked: true, latest: { shopAnswer: "accepted" } }, "production")} reload={reload} staff />);
  expect(screen.getByText("Printing has started. The print file is locked.")).toBeTruthy();
  // A job that never had a replacement says nothing about one.
  await card.rerender(<ExpressJobCard job={job({ locked: true, latest: null }, "production")} reload={reload} staff />);
  expect(screen.queryByText(/print file is locked/)).toBeNull();
  expect(screen.queryByText("Accept replacement")).toBeNull();
});

it("explains the refund before refusal and confirms it only after GRIDGO answers", async () => {
  jest.mocked(api.respondToFileReplacement).mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce({ expressOrder: { fileReplacement: { latest: { shopAnswer: "declined", refundRequired: true } } } });
  await render(<ExpressJobCard job={job(pending())} reload={reload} staff={false} />);
  await fireEvent.press(screen.getByRole("button", { name: "Refuse replacement" }));
  expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({
    consequence: expect.stringMatching(/settles the refund before the client can choose another shop/) }));
  // The failure says what to do, with the deadline, beside the buttons.
  expect(screen.getByRole("alert")).toHaveTextContent(/refuse the new file.*Answer by/);
  expect(useToasts.getState().toasts).toHaveLength(0);
  await fireEvent.press(screen.getByRole("button", { name: "Refuse replacement" }));
  expect(api.respondToFileReplacement).toHaveBeenCalledWith(jobId, "replacement_1", "decline");
  expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(useToasts.getState().toasts[0].title).toBe("Replacement refused");
});

it("removes both decisions and reads the order again at expiry", async () => {
  await render(<ExpressJobCard job={job(pending(new Date(Date.now() - 1000).toISOString()))} reload={reload} staff />);
  expect(screen.getByText(/Review time is up/)).toBeTruthy();
  expect(screen.queryByText("Refuse replacement")).toBeNull();
  expect(reload).toHaveBeenCalled();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
  // The read still shows the review: the screen's clock alone does not say the job left.
  await act(async () => {});
  expect(useToasts.getState().toasts).toHaveLength(0);
});

it("says the job left only when GRIDGO refuses the read after the deadline", async () => {
  jest.mocked(api.getOrder).mockRejectedValueOnce(new api.ApiError(403, { error: "forbidden" }));
  await render(<ExpressJobCard job={job(pending(new Date(Date.now() - 1000).toISOString()))} reload={reload} staff />);
  await act(async () => {});
  expect(useToasts.getState().toasts[0]).toEqual(expect.objectContaining({ title: "Review time is up" }));
});

it("does not call a committed Accept a timeout when its answer arrives after the screen's deadline", async () => {
  let answer: (value: Awaited<ReturnType<typeof api.respondToFileReplacement>>) => void = () => {};
  jest.mocked(api.respondToFileReplacement).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await render(<ExpressJobCard job={job(pending(new Date(Date.now() + 200).toISOString()))} reload={reload} staff />);
  await fireEvent.press(screen.getByRole("button", { name: "Accept replacement" }));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1300)); });
  await act(async () => { answer({ expressOrder: { fileReplacement: { latest: { shopAnswer: "accepted" } } } }); });
  expect(useToasts.getState().toasts).toHaveLength(0);
  expect(api.getOrder).not.toHaveBeenCalled();
});

it("still says the file is locked on a printing unpaid resend, whose own history is empty", async () => {
  const printing = { ...structuredClone(resendOwner), id: jobId, state: "production" } as unknown as api.Order;
  printing.expressOrder = { ...(printing.expressOrder as object),
    fileReplacement: { changesLeft: 1, locked: true, pending: null, latest: null } };
  await render(<ExpressJobCard job={printing} reload={reload} staff />);
  expect(screen.getByText("Printing has started. The print file is locked.")).toBeTruthy();
});

it("shows only current artwork with ordinary offer actions for an unpaid successor", async () => {
  // The shop's own projection of a same-shop resend (gridgo-api#559 adds the marker).
  const offer = { ...structuredClone(resendOwner), id: jobId } as unknown as api.Order;
  offer.expressOrder = { ...(offer.expressOrder as object), artworkReads: [read] };
  offer.shopAcceptance = { ...offer.shopAcceptance!, deadlineAt: new Date(Date.now() + 60_000).toISOString() };
  expect(unpaidReplacementOutcome(offer)).not.toBeNull();
  await render(<ExpressJobCard job={offer} reload={reload} staff />);
  expect(api.scopedArtworkUrl).toHaveBeenCalledWith(read, "preview");
  expect(screen.queryByRole("button", { name: "Open print file" })).toBeNull();
  expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
  expect(screen.queryByText("The client sent a new file")).toBeNull();
  expect(screen.getByText("File changed · answer again")).toBeTruthy();
  expect(screen.queryByText(/→/)).toBeNull();
});

it("uses GRIDGO's timeout outcome when the deadline wins the race", async () => {
  jest.mocked(api.respondToFileReplacement).mockResolvedValueOnce({
    expressOrder: { fileReplacement: { latest: { shopAnswer: "timed_out", refundRequired: true } } },
  });
  await render(<ExpressJobCard job={job(pending())} reload={reload} staff />);
  await fireEvent.press(screen.getByRole("button", { name: "Accept replacement" }));
  expect(useToasts.getState().toasts[0].title).toBe("Review time is up");
  expect(screen.queryByText("Replacement accepted. Use the new print file.")).toBeNull();
});

it("opens the whole proposed file for review through the scoped download", async () => {
  await render(<ExpressJobCard job={job(pending())} reload={reload} staff />);
  jest.mocked(api.scopedArtworkUrl).mockResolvedValueOnce("https://storage.example/proposed.pdf");
  await fireEvent.press(screen.getByRole("button", { name: "Open new file" }));
  expect(api.scopedArtworkUrl).toHaveBeenLastCalledWith(read, "download");
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://storage.example/proposed.pdf");
});

it("opens the current production file through its guarded download after acceptance", async () => {
  const accepted = job({ locked: true, latest: { shopAnswer: "accepted" } }, "production");
  await render(<ArtworkPanel order={accepted} kinds={["artwork"]} />);
  expect(api.scopedArtworkUrl).toHaveBeenCalledWith(read, "preview");
  jest.mocked(api.scopedArtworkUrl).mockResolvedValueOnce("https://storage.example/revised.pdf");
  await fireEvent.press(screen.getByRole("button", { name: "Open print file" }));
  expect(api.scopedArtworkUrl).toHaveBeenLastCalledWith(read, "download");
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://storage.example/revised.pdf");
});

it("does not refuse a cancelled confirmation or a review superseded while confirming", async () => {
  jest.mocked(askConfirm).mockResolvedValueOnce(false);
  jest.mocked(api.getOrder).mockResolvedValueOnce(job({ locked: true }, "production"));
  await render(<ExpressJobCard job={job(pending())} reload={reload} staff />);
  await fireEvent.press(screen.getByText("Refuse replacement"));
  expect(api.getOrder).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Refuse replacement"));
  expect(api.getOrder).toHaveBeenCalledWith(jobId);
  expect(api.respondToFileReplacement).not.toHaveBeenCalled();
});

it("opens only the confirmed production file and requires a new read after returning from chat", async () => {
  const original = job();
  original.expressOrder = { printSettings: [{ ...print, fileId: "old" }] };
  const printing = job({ locked: true }, "production");
  jest.mocked(api.getOrder).mockResolvedValueOnce(original).mockResolvedValueOnce(printing);
  jest.mocked(api.transitionOrder).mockResolvedValue(printing);
  const view = await render(<PrintScreen />);
  expect(screen.queryByText("Open print file")).toBeNull();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Start printing"));
  expect(api.transitionOrder).toHaveBeenCalledWith(jobId, "production", { note: "Printing" });
  expect(await screen.findByText("All output pages")).toBeTruthy();
  expect(screen.getByText("Open print file")).toBeTruthy();
  mockFocused = false;
  await view.rerender(<PrintScreen />);
  let resolve!: (order: api.Order) => void;
  jest.mocked(api.getOrder).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  mockFocused = true;
  await view.rerender(<PrintScreen />);
  expect(screen.queryByText("Open print file")).toBeNull();
  expect(screen.queryByText("It's ready")).toBeNull();
  await act(async () => resolve(job(pending())));
  expect(await screen.findByText("The client sent a new file")).toBeTruthy();
  expect(screen.queryByText("Open print file")).toBeNull();
});

it("holds printing when the server refuses the transition for a pending replacement", async () => {
  jest.mocked(api.getOrder).mockResolvedValue(job());
  jest.mocked(api.transitionOrder).mockRejectedValueOnce(new api.ApiError(409, { error: "express_file_replacement_pending" }));
  await render(<PrintScreen />);
  await fireEvent.press(screen.getByText("Start printing"));
  expect(screen.getByText(/Do not print yet/)).toBeTruthy();
  expect(screen.queryByText("Start printing")).toBeNull();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
});

it("retains only the paid refusal after the next read forbids the job", async () => {
  jest.mocked(api.getOrder).mockResolvedValueOnce(job(pending())).mockResolvedValueOnce(job(pending()))
    .mockRejectedValueOnce(new api.ApiError(403, { error: "forbidden" }));
  jest.mocked(api.respondToFileReplacement).mockResolvedValueOnce({
    expressOrder: { fileReplacement: { latest: { shopAnswer: "declined", refundRequired: true } } },
  });
  await render(<PrintScreen />);
  await fireEvent.press(screen.getByText("Refuse replacement"));
  expect(await screen.findByText("Replacement refused")).toBeTruthy();
  expect(screen.getByText(/settles the refund/)).toBeTruthy();
  expect(screen.queryByText("Accept replacement")).toBeNull();
  expect(screen.queryByLabelText("Replacement file, page 1")).toBeNull();
});

it("recovers a missed paid timeout from the order notification after access is withdrawn", async () => {
  jest.mocked(api.getOrder).mockRejectedValueOnce(new api.ApiError(403, { error: "forbidden" }));
  jest.mocked(api.listNotifications).mockResolvedValueOnce([{ orderId: jobId, type: "express_file_replacement_timed_out" } as api.Notification]);
  await render(<PrintScreen />);
  expect(await screen.findByText("Review time is up")).toBeTruthy();
  expect(screen.getByText(/settles the refund/)).toBeTruthy();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
});

it("holds Print and Ready during the client's top-up, past its deadline, and says nothing of the amount", async () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  const held = job({ locked: false, workHold: { reason: "awaiting_client_top_up", deadlineAt: past } }, "production");
  expect(actionsForJob(held)).toEqual([]);
  jest.mocked(api.getOrder).mockResolvedValue(held);
  await render(<PrintScreen />);
  expect(await screen.findByText(/Do not print yet. The client is paying for a file change until/)).toBeTruthy();
  expect(screen.queryByText("Start printing")).toBeNull();
  expect(screen.queryByText("It's ready")).toBeNull();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
});

it("says GRIDGO is checking the payment when the hold has no deadline, and the card withholds its actions", async () => {
  const held = job({ locked: false, workHold: { reason: "awaiting_client_top_up", deadlineAt: null } });
  await render(<ExpressJobCard job={held} reload={reload} staff={false} />);
  expect(screen.getByText(/GRIDGO is checking the client's payment/)).toBeTruthy();
  expect(screen.queryByText("Start printing")).toBeNull();
});

it("keeps ordinary actions when GRIDGO sends no hold", () => {
  expect(actionsForJob(job({ locked: false }, "production")).length).toBeGreaterThan(0);
});
