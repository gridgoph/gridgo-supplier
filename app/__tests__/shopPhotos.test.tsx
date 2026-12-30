import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { AppState, type AppStateStatus } from "react-native";

import ShopPhotos from "@/app/shop-photos";
import * as api from "@/lib/api";
import { uploadFile } from "@/lib/files";
import { invalidate, setLiveOwner } from "@/lib/live";
import { choosePhoto, discardPickedCopy } from "@/lib/pickFile";
import { resetServerClock, serverNow } from "@/lib/serverClock";
import { askConfirm } from "@/store/sheets";
import { useHomePrinter } from "@/store/homePrinter";
import { useToasts } from "@/store/toasts";
import { useSession } from "@/store/session";

let mockFocused = true;

jest.mock("expo-router", () => ({
  router: { back: jest.fn() },
  useFocusEffect: (callback: () => void) => jest.requireActual<typeof import("react")>("react").useEffect(() => mockFocused ? callback() : undefined, [callback, mockFocused]),
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock("@/store/sheets", () => ({ askPick: jest.fn(async () => "library"), askConfirm: jest.fn(async () => true) }));
jest.mock("@/lib/pickFile", () => ({
  choosePhoto: jest.fn(), discardPickedCopy: jest.fn(),
}));
jest.mock("@/lib/files", () => ({ ...jest.requireActual("@/lib/files"), uploadFile: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-key" }));

const owner: api.User = {
  id: "shop", role: "supplier", email: "", name: "", verificationStatus: "pending", supplierName: "Print Studio",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};
const front = { slot: "front", fileId: "first", status: "approved", reason: null, downloadUrl: null };
const album = { shopId: "shop", version: 4, photos: [front, { ...front, fileId: "second", status: "rejected", reason: "Show the door" }] };

beforeEach(() => {
  mockFocused = true;
  useSession.getState().adoptClerkUser(owner);
  useHomePrinter.setState({ home: false, error: null });
  jest.spyOn(api, "getShopPhotos").mockResolvedValue(album);
  jest.spyOn(api, "updateShopPhotos").mockResolvedValue({ ...album, version: 5 });
  jest.mocked(choosePhoto).mockResolvedValue({
    ok: true, document: { uri: "file:///photo.jpg", fileName: "photo.jpg", mimeType: "image/jpeg", sizeBytes: 100 },
  });
  jest.mocked(uploadFile).mockResolvedValue({ ok: true, fileId: "third" });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  useSession.getState().clearClerkIdentity();
});

describe("shop photo previews", () => {
  const linked = (seconds: number, name = "front") => ({
    ...front, downloadUrl: "https://example.test/" + name,
    downloadUrlExpiresAt: new Date(serverNow().getTime() + seconds * 1000).toISOString(),
  });
  const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  beforeEach(() => {
    jest.useFakeTimers();
    resetServerClock(90_000);
  });
  afterEach(() => {
    resetServerClock(0, false);
    jest.useRealTimers();
  });

  it("fits the entire saved or picked picture in the editor and fills only the map pin", async () => {
    jest.mocked(api.getShopPhotos).mockResolvedValue({
      ...album, photos: [linked(300), { ...linked(300, "inside"), slot: "inside", fileId: "inside" }],
    });
    await render(<ShopPhotos />);
    expect(screen.getByLabelText("Shopfront").props.contentFit).toBe("contain");
    expect(screen.getByLabelText("Inside").props.contentFit).toBe("contain");
    await fireEvent.press(screen.getByLabelText("Replace shopfront photo"));
    expect(screen.getByLabelText("Shopfront").props.contentFit).toBe("contain");
    expect(screen.getByLabelText("Approved shopfront").props.contentFit).toBe("cover");
  });

  it("retries a missing signed link after fifteen seconds, then uses the new expiry", async () => {
    jest.mocked(api.getShopPhotos)
      .mockResolvedValueOnce({ ...album, photos: [{ ...front, downloadUrlExpiresAt: null }] })
      .mockResolvedValue({ ...album, photos: [linked(300)] });
    await render(<ShopPhotos />);
    expect(screen.queryByLabelText("Shopfront")).toBeNull();
    await advance(14_999);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Shopfront")).toBeTruthy();
    await advance(15_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
  });

  it("expires each link on server time after a failed renewal and retries without a tap", async () => {
    jest.mocked(api.getShopPhotos).mockResolvedValueOnce({
      ...album, photos: [linked(20), { ...linked(25, "inside"), slot: "inside", fileId: "inside" }],
    }).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ ...album, photos: [linked(300, "renewed")] });
    await render(<ShopPhotos />);
    await advance(15_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Shopfront")).toBeTruthy();
    await advance(5_000);
    expect(screen.queryByLabelText("Shopfront")).toBeNull();
    expect(screen.queryByLabelText("Approved shopfront")).toBeNull();
    expect(screen.getAllByText("PS")).toHaveLength(2);
    expect(screen.getByLabelText("Inside")).toBeTruthy();
    await advance(5_000);
    expect(screen.queryByLabelText("Inside")).toBeNull();
    await advance(5_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText("Approved shopfront")).toBeTruthy();
    await advance(30_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(3);
  });

  it("hides expired photos on foreground before the album read completes", async () => {
    const listeners: ((s: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
      listeners.push(listener as (s: AppStateStatus) => void);
      return { remove: jest.fn() } as ReturnType<typeof AppState.addEventListener>;
    });
    jest.mocked(api.getShopPhotos).mockResolvedValueOnce({ ...album, photos: [linked(300)] })
      .mockImplementationOnce(() => new Promise(() => {}));
    await render(<ShopPhotos />);
    expect(screen.getByLabelText("Shopfront")).toBeTruthy();
    await act(async () => listeners.forEach(listener => listener("background")));
    jest.setSystemTime(Date.now() + 301_000);
    await act(async () => listeners.forEach(listener => listener("active")));
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText("Shopfront")).toBeNull();
    expect(screen.queryByLabelText("Approved shopfront")).toBeNull();
  });

  it("expires during a save and retries the skipped renewal without losing the draft", async () => {
    jest.mocked(api.getShopPhotos).mockResolvedValueOnce({ ...album, photos: [linked(20)] })
      .mockResolvedValue({ ...album, photos: [linked(300, "renewed")] });
    let fail!: () => void;
    jest.mocked(api.updateShopPhotos).mockImplementationOnce(() => new Promise((_, reject) => {
      fail = () => reject(new Error("offline"));
    }));
    await render(<ShopPhotos />);
    await fireEvent.press(screen.getByLabelText("Add inside photo"));
    await fireEvent.press(screen.getByLabelText("Save"));
    await advance(20_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Approved shopfront")).toBeNull();
    expect(screen.getByLabelText("Inside")).toBeTruthy();
    await act(async () => fail());
    await advance(10_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Approved shopfront")).toBeTruthy();
    expect(screen.getByText("Not saved")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Save"));
    expect(uploadFile).toHaveBeenCalledTimes(1);
  });

  it("stops renewal retries when the editor loses focus", async () => {
    jest.mocked(api.getShopPhotos).mockResolvedValueOnce({ ...album, photos: [linked(20)] })
      .mockRejectedValue(new Error("offline"));
    const view = await render(<ShopPhotos />);
    await advance(15_000);
    mockFocused = false;
    await view.rerender(<ShopPhotos />);
    await advance(60_000);
    expect(api.getShopPhotos).toHaveBeenCalledTimes(2);
  });
});

it("replaces a rejected photo, keeps the approved map preview and retries a failed save without another upload", async () => {
  jest.mocked(api.updateShopPhotos).mockRejectedValueOnce(new Error("offline"));
  await render(<ShopPhotos />);
  expect(await screen.findByText("Show the door")).toBeTruthy();
  expect(screen.getByText("Clients still see the approved photo.")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Replace shopfront photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(await screen.findByText(/Couldn’t save/)).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
  expect(uploadFile).toHaveBeenCalledWith(expect.objectContaining({ key: "front" }), "shop_photo", expect.any(Function), expect.anything());
  await fireEvent.press(screen.getByLabelText("Save"));
  await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(useToasts.getState().toasts[0]?.body).toMatch(/check your new photos/);
  expect(api.updateShopPhotos).toHaveBeenLastCalledWith({ expectedVersion: 4, front: "third" });
});

it("requires an explicit reload after a conflicting change", async () => {
  jest.mocked(api.updateShopPhotos).mockRejectedValue(new api.ApiError(409, { error: "shop_photos_stale" }));
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Add inside photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(await screen.findByLabelText("Discard edits and reload")).toBeTruthy();
  expect(screen.getByLabelText("Save")).toBeDisabled();
  jest.mocked(api.getShopPhotos).mockResolvedValue({ ...album, photos: [front], version: 6 });
  await fireEvent.press(screen.getByLabelText("Discard edits and reload"));
  expect(await screen.findByText("Approved")).toBeTruthy();
  expect(screen.getByLabelText("Save")).toBeDisabled();
});

async function conflict() {
  jest.mocked(api.updateShopPhotos).mockRejectedValueOnce(new api.ApiError(409, { error: "shop_photos_stale" }));
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Add inside photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  await screen.findByLabelText("Discard edits and reload");
}

it("blocks a second upload after Undo until a newer album arrives", async () => {
  await conflict();
  await fireEvent.press(screen.getByLabelText("Undo changes to inside photo"));
  await fireEvent.press(screen.getByLabelText("Reload photos"));
  expect(screen.getByLabelText("Add inside photo")).toBeDisabled();
  await fireEvent.press(screen.getByLabelText("Add inside photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(choosePhoto).toHaveBeenCalledTimes(1);
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(api.updateShopPhotos).toHaveBeenCalledTimes(1);
  jest.mocked(api.getShopPhotos).mockResolvedValue({ ...album, version: 6 });
  jest.mocked(api.updateShopPhotos).mockResolvedValue({ ...album, version: 7 });
  await fireEvent.press(screen.getByLabelText("Reload photos"));
  await fireEvent.press(screen.getByLabelText("Add inside photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(api.updateShopPhotos).toHaveBeenLastCalledWith({ expectedVersion: 6, inside: "third" });
  expect(router.back).toHaveBeenCalledTimes(1);
});

it("retains the pick on failed or superseded reloads and never rebases it silently", async () => {
  await conflict();
  jest.mocked(api.getShopPhotos).mockRejectedValueOnce(new Error("offline"));
  await fireEvent.press(screen.getByLabelText("Discard edits and reload"));
  expect(await screen.findByText(/Couldn’t refresh/)).toBeTruthy();
  expect(screen.getByText("Not saved")).toBeTruthy();
  let finish!: () => void;
  jest.mocked(api.getShopPhotos).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ...album, version: 5 });
  })).mockResolvedValue({ ...album, version: 6, photos: [front] });
  await fireEvent.press(screen.getByLabelText("Discard edits and reload"));
  await act(async () => invalidate("catalog"));
  await screen.findByText("Approved");
  await act(async () => finish());
  expect(screen.queryByText("Show the door")).toBeNull();
  expect(screen.getByText("Not saved")).toBeTruthy();
  expect(discardPickedCopy).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Save")).toBeDisabled();
  await fireEvent.press(screen.getByLabelText("Undo changes to inside photo"));
  expect(screen.getByLabelText("Add inside photo")).toBeEnabled();
});

it("rechecks the album after the removal prompt", async () => {
  let confirm!: () => void;
  jest.mocked(askConfirm).mockImplementationOnce(() => new Promise(resolve => { confirm = () => resolve(true); }));
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Remove shopfront photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  jest.mocked(api.getShopPhotos).mockResolvedValue({ ...album, version: 5 });
  await act(async () => invalidate("catalog"));
  await screen.findByLabelText("Discard edits and reload");
  await act(async () => confirm());
  expect(api.updateShopPhotos).not.toHaveBeenCalled();
});

it.each(["shop", "other"])("drops old edits and late reads when another owner selects %s", async shopId => {
  await conflict();
  let finish!: () => void;
  jest.mocked(api.getShopPhotos).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ...album, version: 8 });
  })).mockResolvedValue({ ...album, shopId, version: 1, photos: [front] });
  await fireEvent.press(screen.getByLabelText("Discard edits and reload"));
  await act(async () => {
    useSession.getState().adoptClerkUser({ ...owner, id: "next", shopRole: "owner", shopId });
    useHomePrinter.setState({ home: false, error: null });
  });
  await screen.findByText("Approved");
  await act(async () => finish());
  expect(screen.queryByText("Show the door")).toBeNull();
  expect(screen.queryByText("Not saved")).toBeNull();
  expect(screen.getByLabelText("Add inside photo")).toBeEnabled();
});

it.each<Partial<api.User>>([
  { designPreview: undefined }, { shopRole: "manager" }, { shopRole: "staff" }, { worker: { pinStaffId: "pin", name: "" } },
])("does not read photos for a regular or non-owner account %j", async change => {
  useSession.getState().adoptClerkUser({ ...owner, ...change });
  await render(<ShopPhotos />);
  expect(api.getShopPhotos).not.toHaveBeenCalled();
});

it("never submits an upload that completes after preview access is lost", async () => {
  let finish!: () => void;
  jest.mocked(uploadFile).mockImplementation(() => new Promise((resolve) => {
    finish = () => resolve({ ok: true, fileId: "other" });
  }));
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Add your work photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  await act(async () => { useSession.getState().adoptClerkUser({ ...owner, designPreview: undefined }); });
  await act(async () => finish());
  expect(api.updateShopPhotos).not.toHaveBeenCalled();
  expect(screen.queryByText("Show the door")).toBeNull();
});

it("never overwrites a version that changed while the first photo was being chosen", async () => {
  let picked!: () => void;
  jest.mocked(choosePhoto).mockImplementationOnce(() => new Promise((resolve) => {
    picked = () => resolve({
      ok: true, document: { uri: "file:///photo.jpg", fileName: "photo.jpg", mimeType: "image/jpeg", sizeBytes: 100 },
    });
  }));
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Add inside photo"));
  jest.mocked(api.getShopPhotos).mockResolvedValue({ ...album, version: 5, photos: [front] });
  await act(async () => invalidate("catalog"));
  expect(await screen.findByText("Approved")).toBeTruthy();
  await act(async () => picked());
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(await screen.findByLabelText("Discard edits and reload")).toBeTruthy();
  expect(uploadFile).not.toHaveBeenCalled();
  expect(api.updateShopPhotos).not.toHaveBeenCalled();
});

it("can remove a slot including its approved photo without uploading a file", async () => {
  await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Remove shopfront photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  expect(api.updateShopPhotos).toHaveBeenCalledWith({ expectedVersion: 4, front: null });
  expect(useToasts.getState().toasts[0]?.body).toBe("Selected photos removed.");
  expect(uploadFile).not.toHaveBeenCalled();
});

it.each([false, true])("returns after Express only for the same photo save generation (changed=%s)", async changed => {
  let finish!: () => void;
  jest.mocked(api.updateShopPhotos).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ...album, version: 5 });
  }));
  const view = await render(<ShopPhotos />);
  await fireEvent.press(await screen.findByLabelText("Replace shopfront photo"));
  await fireEvent.press(screen.getByLabelText("Save"));
  await waitFor(() => expect(api.updateShopPhotos).toHaveBeenCalled());
  mockFocused = false;
  await view.rerender(<ShopPhotos />);
  await act(async () => finish());
  expect(router.back).not.toHaveBeenCalled();
  if (changed) await act(async () => setLiveOwner("another-shop"));
  mockFocused = true;
  await view.rerender(<ShopPhotos />);
  expect(router.back).toHaveBeenCalledTimes(changed ? 0 : 1);
});
