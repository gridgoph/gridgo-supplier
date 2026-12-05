import { fireEvent, render, screen } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import { ArtworkPanel } from "@/components/ArtworkPanel";
import { ExpressJobCard } from "@/components/express/ExpressJobCard";
import * as api from "@/lib/api";
import { actionsForJob } from "@/lib/jobState";
import { resetServerClock } from "@/lib/serverClock";
import { useToasts } from "@/store/toasts";
import owner from "@/lib/__tests__/fixtures/expressProductionOwner.json";

jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  respondToFileReplacement: jest.fn(),
  scopedArtworkUrl: jest.fn(),
}));

const jobId = "ord_review";
const base = `/orders/${jobId}/express/artwork/revised`;
const read = { fileId: "revised", previewPath: base + "/preview", downloadPath: base + "/download" };
const print = { fileId: "revised", paper: "a4", copies: 1, pages: { total: 12, printed: 2, range: "1-2" } };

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
  resetServerClock();
  useToasts.getState().clear();
  jest.mocked(api.respondToFileReplacement).mockResolvedValue({ expressOrder: { fileReplacement: { latest: { shopAnswer: "accepted" } } } });
  jest.mocked(api.scopedArtworkUrl).mockResolvedValue("https://storage.example/page-1.png");
});

it("replaces production actions on a live card update, then restores them for the accepted file", async () => {
  const initial = job();
  const next = job(pending());
  const card = await render(<ExpressJobCard job={initial} reload={reload} staff />);
  expect(screen.queryByText("Review replacement file")).toBeNull();
  expect(screen.getByText("It's ready")).toBeTruthy();
  await card.rerender(<ExpressJobCard job={next} reload={reload} staff />);
  expect(screen.getByText("12 → 2 pages")).toBeTruthy();
  expect(screen.getByText(/Answer by/)).toBeTruthy();
  expect(api.scopedArtworkUrl).toHaveBeenCalledWith(read, "preview");
  expect(actionsForJob(next)).toEqual([]);
  expect(screen.queryByText("It's ready")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Accept replacement" }));
  expect(api.respondToFileReplacement).toHaveBeenCalledWith(jobId, "replacement_1", "accept");
  expect(reload).toHaveBeenCalledTimes(1);
  await card.rerender(<ExpressJobCard job={job({ latest: { shopAnswer: "accepted" } })} reload={reload} staff />);
  expect(screen.getByText("Replacement accepted. Use the new print file.")).toBeTruthy();
  expect(screen.getByText("Print")).toBeTruthy();
  await card.rerender(<ExpressJobCard job={job({ locked: true }, "production")} reload={reload} staff />);
  expect(screen.getByText("Printing has started. The print file is locked.")).toBeTruthy();
  expect(screen.queryByText("Accept replacement")).toBeNull();
});

it("explains the refund before refusal and confirms it only after GRIDGO answers", async () => {
  jest.mocked(api.respondToFileReplacement).mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce({ expressOrder: { fileReplacement: { latest: { shopAnswer: "declined", refundRequired: true } } } });
  await render(<ExpressJobCard job={job(pending())} reload={reload} staff={false} />);
  expect(screen.getByText(/full refund before the client can choose another shop/)).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Refuse replacement" }));
  expect(screen.getByText(/Could not confirm your answer/)).toBeTruthy();
  expect(useToasts.getState().toasts).toHaveLength(0);
  await fireEvent.press(screen.getByRole("button", { name: "Refuse replacement" }));
  expect(api.respondToFileReplacement).toHaveBeenCalledWith(jobId, "replacement_1", "decline");
  expect(useToasts.getState().toasts[0].title).toBe("Replacement refused");
});

it("removes both decisions and reads the order again at expiry", async () => {
  await render(<ExpressJobCard job={job(pending(new Date(Date.now() - 1000).toISOString()))} reload={reload} staff />);
  expect(screen.getByText(/Review time is up/)).toBeTruthy();
  expect(screen.queryByText("Refuse replacement")).toBeNull();
  expect(reload).toHaveBeenCalled();
  expect(api.scopedArtworkUrl).not.toHaveBeenCalled();
});

it("shows only current artwork with ordinary offer actions for an unpaid successor", async () => {
  const offer = job({ changesLeft: 1, pending: null, latest: null, locked: false }, "supplier_assigned");
  offer.shopAcceptance = { ...owner.shopAcceptance, status: "pending", deadlineAt: new Date(Date.now() + 60_000).toISOString() };
  await render(<ExpressJobCard job={offer} reload={reload} staff />);
  expect(screen.getByRole("button", { name: "Open print file" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
  expect(screen.queryByText("Review replacement file")).toBeNull();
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

it("opens the current production file through its guarded download after acceptance", async () => {
  const accepted = job({ latest: { shopAnswer: "accepted" } });
  await render(<ArtworkPanel order={accepted} kinds={["artwork"]} />);
  expect(api.scopedArtworkUrl).toHaveBeenCalledWith(read, "preview");
  jest.mocked(api.scopedArtworkUrl).mockResolvedValueOnce("https://storage.example/revised.pdf");
  await fireEvent.press(screen.getByRole("button", { name: "Open print file" }));
  expect(api.scopedArtworkUrl).toHaveBeenLastCalledWith(read, "download");
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith("https://storage.example/revised.pdf");
});
