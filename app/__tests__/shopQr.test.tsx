import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import ShopQr from "@/app/shop-qr";
import ShopSign from "@/app/shop-sign";
import * as api from "@/lib/api";
import type { ShopCode } from "@/lib/shopCode";
import { saveShopPrint } from "@/lib/saveShopPrint";
import { useSession } from "@/store/session";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (run: () => void) => jest.requireActual("react").useEffect(run, [run]),
}));
jest.mock("@/lib/saveShopPrint", () => ({ saveShopPrint: jest.fn() }));

const owner: api.User = {
  id: "owner", name: "", email: "", role: "supplier", verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};
const row: ShopCode = {
  shopId: "owner", shopName: "Shop", code: "AB-0001", url: "https://gridgo.talasora.com/s/AB-0001",
  version: 1, signStatus: "not_ordered", paused: false, stats: { scansThisWeek: 38, orders: 11, newUsers: 3 },
};

beforeEach(() => {
  jest.clearAllMocks();
  useSession.getState().adoptClerkUser(owner);
  jest.spyOn(api, "getShopCode").mockResolvedValue(row);
});

afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearClerkIdentity();
});

it.each([
  { designPreview: undefined }, { shopRole: "manager" }, { shopRole: "staff" },
  { verificationStatus: "pending", verificationUnreachable: true }, { worker: { pinStaffId: "pin" } },
])("does not read a QR without approved tester ownership", async (change) => {
  useSession.getState().adoptClerkUser({ ...owner, ...change } as api.User);
  await render(<><ShopQr /><ShopSign /></>);
  expect(api.getShopCode).not.toHaveBeenCalled();
  expect(screen.queryByText("Download for printing")).toBeNull();
});

it("shows the real shop and counts, recovers after a failed order and shows the server sign status", async () => {
  const request = jest.spyOn(api, "requestShopSign").mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...row, signStatus: "requested" });
  await render(<ShopQr />);
  expect(await screen.findByText(row.code)).toBeTruthy();
  expect(screen.getByLabelText("Shop QR code")).toBeTruthy();
  for (const text of ["Shop", "38", "11", "3"]) expect(screen.getByText(text)).toBeTruthy();
  await fireEvent.press(screen.getByText("Download for printing"));
  expect(router.push).toHaveBeenCalledWith("/shop-sign");
  const order = () => fireEvent.press(screen.getByText("Order an official GRIDGO sign"));
  await order();
  expect(await screen.findByText(/Couldn’t request/)).toBeTruthy();
  await order();
  expect(await screen.findByText("Official sign requested")).toBeTruthy();
  expect(request).toHaveBeenCalledWith("owner");
  expect(screen.queryByText("Order an official GRIDGO sign")).toBeNull();
  await act(async () => { useSession.getState().adoptClerkUser({ ...owner, designPreview: undefined }); });
  expect(screen.queryByText(row.code)).toBeNull();
});

it("offers all print files, then clears the code on a refused download", async () => {
  const save = jest.mocked(saveShopPrint).mockResolvedValueOnce(true).mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new api.ApiError(404, {}));
  jest.spyOn(api, "me").mockResolvedValue(owner);
  await render(<ShopSign />);
  await screen.findByText(row.code);
  for (const title of ["Download sign PDF", "Download sign SVG", "Download QR only (SVG)"]) {
    await fireEvent.press(screen.getByText(title));
  }
  expect(save.mock.calls.map(([file, code]) => [file, code])).toEqual([
    ["sign.pdf", row.code], ["sign.svg", row.code], ["qr.svg", row.code],
  ]);
  expect(await screen.findByText(/isn’t available/)).toBeTruthy();
  expect(screen.queryByText(row.code)).toBeNull();
  expect(api.me).toHaveBeenCalled();
});

it("retries a failed read and shows paused and printing states", async () => {
  jest.mocked(api.getShopCode).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...row, paused: true, signStatus: "printing" });
  await render(<ShopQr />);
  await fireEvent.press(await screen.findByText("Try again"));
  await waitFor(() => expect(screen.getByText(/code is paused/)).toBeTruthy());
  expect(screen.getByText("Your official sign is printing")).toBeTruthy();
  expect(screen.queryByText("Order an official GRIDGO sign")).toBeNull();
});
