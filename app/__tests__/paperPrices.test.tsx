import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import PaperAndPrices from "@/app/paper-prices";
import { PaperScreen } from "@/components/paper/PaperScreen";
import { PaperReminder } from "@/components/paper/PaperReminder";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";
import * as sheets from "@/store/sheets";
import { paper, staffPaper } from "@/test/fixtures/paperPrices";

jest.mock("expo-router", () => {
  const navigation = { dispatch: jest.fn(), isFocused: () => mockFocused };
  return {
    router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useNavigation: () => navigation,
    useFocusEffect: (run: () => void) => jest.requireActual("react").useEffect(() => mockFocused ? run() : undefined, [run, mockFocused]),
  };
});
jest.mock("expo-router/react-navigation", () => ({ usePreventRemove: jest.fn() }));
jest.mock("@/hooks/useAddProductsHref", () => ({ useAddProductsHref: () => "/shop/add" }));

let mockFocused = true;
const owner: api.User = {
  id: "owner", shopId: "shop", name: "", email: "", role: "supplier", verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
beforeEach(() => {
  mockFocused = true;
  jest.clearAllMocks();
  useSession.getState().adoptClerkUser(owner);
  jest.spyOn(api, "getPaperPrices").mockResolvedValue(paper);
  jest.spyOn(api, "savePaperPrices").mockResolvedValue({ ...paper, version: "v2" });
  jest.spyOn(api, "listSupplierServices").mockResolvedValue([]);
  jest.spyOn(sheets, "askConfirm").mockResolvedValue(false);
  jest.spyOn(sheets, "askPick").mockResolvedValue(null);
});
afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearClerkIdentity();
});

it.each([{ designPreview: undefined }, { worker: { pinStaffId: "worker" } }])("skips ordinary and PIN accounts", async change => {
  useSession.getState().adoptClerkUser({ ...owner, ...change } as api.User);
  await render(<><PaperReminder /><PaperAndPrices /><PaperScreen service="documents" /></>);
  expect(api.getPaperPrices).not.toHaveBeenCalled();
});

it("shows only switches to staff, including an explanation when all are off", async () => {
  useSession.getState().adoptClerkUser({ ...owner, shopRole: "staff" });
  jest.mocked(api.getPaperPrices).mockResolvedValue(staffPaper);
  jest.mocked(api.savePaperPrices).mockResolvedValue(staffPaper);
  await render(<><PaperReminder /><PaperAndPrices /><PaperScreen service="plans" /></>);
  await screen.findByText("Documents");
  expect(api.getPaperPrices).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Sizes and prices")).toBeNull();
  expect(screen.queryByText("Plan prints")).toBeNull();
  for (const title of ["Documents", "Plans", "Scan and copy"]) await press(title);
  expect(screen.getByText(/All services are off/)).toBeTruthy();
  await press("Save");
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", {
    expectedVersion: paper.version, services: { documents: false, plans: false, scanCopy: false },
  });
});

it("prompts a manager once, uses the selected shop and saves just the chosen width", async () => {
  useSession.getState().adoptClerkUser({ ...owner, shopRole: "manager" });
  jest.mocked(api.getPaperPrices).mockResolvedValue({ ...paper, printerWidthInches: null, needsPrinterWidth: true });
  jest.mocked(sheets.askPick).mockResolvedValue("24");
  await render(<><PaperReminder /><PaperAndPrices /></>);
  await screen.findByText("Confirm printer width");
  await press("Confirm printer width");
  expect(router.push).toHaveBeenCalledWith("/paper-prices");
  await press("Save");
  expect(sheets.askPick).toHaveBeenCalledTimes(1);
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", { expectedVersion: paper.version, printerWidthInches: 24 });
  await waitFor(() => expect(router.back).toHaveBeenCalled());
});

it("opens the three native pages and hides the form on preview withdrawal", async () => {
  await render(<PaperAndPrices />);
  await screen.findByText("Documents");
  for (const [title, service] of [["Documents", "documents"], ["Plans", "plans"], ["Scan and copy", "scanCopy"]]) {
    await press(title + " sizes and prices");
    expect(router.push).toHaveBeenCalledWith("/paper-prices/" + service);
  }
  await act(async () => useSession.getState().adoptClerkUser({ ...owner, designPreview: undefined }));
  expect(screen.queryByText("Documents")).toBeNull();
});

it("keeps the exact price, blocks a stale save and reloads the latest revision", async () => {
  const label = "Office prints, A4, Light colour, Some colour";
  jest.mocked(api.savePaperPrices).mockRejectedValueOnce(new api.ApiError(409, { error: "paper_prices_stale" }));
  await render(<PaperScreen service="documents" />);
  const field = await screen.findByLabelText(label);
  expect(field.props.value).toBe("7.55");
  await fireEvent.changeText(field, "8");
  await press("Save");
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", {
    expectedVersion: paper.version, listings: [{ itemId: "doc", expressPricing: { a4: { light: 800 } } }],
  });
  expect(await screen.findByText(/Someone changed/)).toBeTruthy();
  expect(screen.getByLabelText(label).props.editable).toBe(false);
  jest.mocked(api.getPaperPrices).mockResolvedValue({ ...paper, version: "new" });
  await fireEvent.press(screen.getByText("Reload and discard edits"));
  expect(screen.getByLabelText(label).props.value).toBe("7.55");
  await press("A3");
  await press("Save");
  expect(api.savePaperPrices).toHaveBeenLastCalledWith("shop", { expectedVersion: "new", sizes: { documents: { a3: true } } });
});

it("preserves paired rates on width changes and confirms clearing prices", async () => {
  await render(<PaperScreen service="plans" />);
  await screen.findByText("Plan prints");
  await press("24 in");
  for (const label of ["A0", "30×40", "36×42"]) expect(screen.queryByLabelText(label)).toBeNull();
  await press("42 in");
  expect(screen.getByLabelText("Plan prints, A0 / 36×42, Whiteprint, B&W lines").props.value).toBe("70");
  await fireEvent.changeText(screen.getByLabelText("Plan prints, A1 / 24×36, Blue ink, White paper"), "");
  await press("Save");
  expect(sheets.askConfirm).toHaveBeenCalled();
  expect(api.savePaperPrices).not.toHaveBeenCalled();
  jest.mocked(sheets.askConfirm).mockResolvedValue(true);
  await press("Save");
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", {
    expectedVersion: paper.version, printerWidthInches: 42,
    listings: [{ itemId: "plan", expressPricing: { plans: { blue_ink: { a1: { blue: null } } } } }],
  });
});

it("edits only the selected scanner and honours the minimum", async () => {
  await render(<PaperScreen service="scanCopy" />);
  await screen.findByText("Scanner 2 · Plan prints");
  await press("Scanner 2 · Plan prints");
  await fireEvent.press(screen.getAllByLabelText("36 in")[1]);
  const input = screen.getByLabelText("Scanner 2 · Plan prints, A0, Scan fee, Added to print");
  await fireEvent.changeText(input, "4.75");
  await press("Save");
  expect(api.savePaperPrices).not.toHaveBeenCalled();
  await fireEvent.changeText(input, "21.75");
  await press("Save");
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", {
    expectedVersion: paper.version,
    scanners: [{ supplierServiceId: "line2", maxScanWidthMm: 914, enabled: true, scanFeesMinor: { a0: 2175 } }],
  });
});

it("keeps separate listings visible, protects a locked table and links to Add products", async () => {
  const locked = { ...paper.listings[0], itemId: "locked", name: "Second listing", table: false, editable: false, expressPricing: null };
  jest.mocked(api.getPaperPrices).mockResolvedValue({ ...paper, listings: [...paper.listings, locked] });
  await render(<PaperScreen service="documents" />);
  await screen.findByText("2. Second listing");
  expect(screen.queryByText(/Adding rates/)).toBeNull();
  expect(screen.getByLabelText("Second listing, A4, B&W, Black text").props.editable).toBe(false);
  expect(screen.getByLabelText("Office prints, A4, B&W, Black text").props.editable).toBe(true);
  await fireEvent.press(screen.getByText("Add products"));
  expect(router.push).toHaveBeenCalledWith("/shop/add");
});

it("retries a read and drops prices immediately if saving loses access", async () => {
  jest.mocked(api.getPaperPrices).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.savePaperPrices).mockRejectedValueOnce(new api.ApiError(404, {}));
  jest.spyOn(api, "me").mockResolvedValue(owner);
  await render(<PaperScreen service="documents" />);
  await fireEvent.press(await screen.findByText("Try again"));
  await press("Can print on two sides");
  await press("Save");
  expect(await screen.findByText(/isn’t available/)).toBeTruthy();
  expect(screen.queryByText("Office prints")).toBeNull();
  expect(api.me).toHaveBeenCalled();
});

it("does not show the previous shop’s late reply after a change of membership", async () => {
  let finish!: (value: typeof paper) => void;
  jest.mocked(api.getPaperPrices).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ...staffPaper, shopId: "next" });
  await render(<PaperAndPrices />);
  await act(async () => useSession.getState().adoptClerkUser({ ...owner, shopId: "next", shopRole: "staff" }));
  await act(async () => finish(paper));
  expect(api.getPaperPrices).toHaveBeenLastCalledWith("next");
  expect(screen.getByText("Documents")).toBeTruthy();
  expect(screen.queryByText("Sizes and prices")).toBeNull();
});

it("distinguishes a free scan from a blank fee", async () => {
  jest.mocked(api.getPaperPrices).mockResolvedValue({ ...paper, minimumScanFeeMinor: 0 });
  await render(<PaperScreen service="scanCopy" />);
  await screen.findByText(/Enter 0 for a free scan/);
  await fireEvent.changeText(screen.getByLabelText("Scanner 1 · Office prints, A4, Scan fee, Added to print"), "0");
  await press("Save");
  expect(sheets.askConfirm).not.toHaveBeenCalled();
  expect(api.savePaperPrices).toHaveBeenCalledWith("shop", {
    expectedVersion: paper.version, scanners: [{ supplierServiceId: "line1", scanFeesMinor: { a4: 0 } }],
  });
});

it.each(["Save", "Plans sizes and prices"])("defers %s navigation while Express has focus", async action => {
  jest.mocked(api.savePaperPrices).mockImplementationOnce(async () => {
    mockFocused = false;
    return paper;
  });
  jest.mocked(sheets.askConfirm).mockResolvedValue(true);
  const view = await render(<PaperAndPrices />);
  await screen.findByText("Documents");
  await press("Documents");
  await press(action);
  expect(api.savePaperPrices).toHaveBeenCalledTimes(1);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  expect(router.back).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  mockFocused = true;
  await view.rerender(<PaperAndPrices />);
  await waitFor(() => expect(action === "Save" ? router.back : router.push).toHaveBeenCalledTimes(1));
});
