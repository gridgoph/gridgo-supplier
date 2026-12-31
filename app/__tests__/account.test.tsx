import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { pagePadding } from "@/constants/theme";

/**
 * Expo Router runs a screen's focus effect every time it comes back into view.
 * On a bench there is one mount, so the callback is kept and fired again by
 * hand — coming back from the shop's details is the case under test.
 */
const focusCallbacks: (() => void)[] = [];
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(() => {
      focusCallbacks.push(callback);
      callback();
      return () => {
        const at = focusCallbacks.indexOf(callback);
        if (at >= 0) focusCallbacks.splice(at, 1);
      };
    }, [callback]);
  },
}));

const mockClerkUser = {
  firstName: "Ben",
  lastName: "Santos",
  imageUrl: "https://img.clerk.test/lovis.jpg",
  hasImage: true,
};
jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: mockClerkUser }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
  };
});

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  me: jest.fn(),
  getSupplierProfile: jest.fn(),
  getShopCode: jest.fn(),
  getHomePrinter: jest.fn(async () => null),
}));

import AccountScreen from "@/app/account";
import { getShopCode, getSupplierProfile, me } from "@/lib/api";
import { useSession } from "@/store/session";
import { useShopContact } from "@/store/shopContact";
import { useTour } from "@/store/tour";
import { router } from "expo-router";

const shop = {
  id: "u1",
  email: "ben@lovisprint.ph",
  name: "Ben Santos",
  role: "supplier" as const,
  supplierName: "Lovis Printshop",
  verificationStatus: "approved" as const,
};

/** Fire the focus effect again, the way returning to a tab does. */
async function refocus() {
  for (const callback of [...focusCallbacks]) callback();
}

describe("the shop's account", () => {
  let view: Awaited<ReturnType<typeof render>> | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    focusCallbacks.length = 0;
    (me as jest.Mock).mockResolvedValue(shop);
    (getSupplierProfile as jest.Mock).mockResolvedValue({ contactName: "Ben Santos" });
    useShopContact.getState().reset();
    useSession.setState({
      user: shop,
      loading: false,
      error: null,
      authSource: "clerk",
      identity: { kind: "supplier" },
    });
  });

  afterEach(async () => {
    await view?.unmount();
    view = undefined;
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
    });
  });

  it.each(["owner", "manager", "staff"] as const)("keeps the %s header gap outside the scroll area", async (shopRole) => {
    const acting = { ...shop, shopRole };
    useSession.setState({ user: acting });
    (me as jest.Mock).mockResolvedValue(acting);
    view = await render(<AccountScreen />);

    const scroll = screen.getByTestId("my-shop-scroll");
    expect(scroll.parent).toHaveStyle({ paddingTop: pagePadding });
    expect(scroll.props.contentContainerStyle).toMatchObject({ paddingHorizontal: pagePadding });
  });

  it("offers the selected tester’s counter code in My shop", async () => {
    const tester = { ...shop, designPreview: { enabled: true as const, minimumBuilds: { android: 0, ios: 0 } } };
    useSession.setState({ user: tester });
    (me as jest.Mock).mockResolvedValue(tester);
    (getShopCode as jest.Mock).mockResolvedValue({ code: "AB-0001" });
    view = await render(<AccountScreen />);
    expect(await screen.findByText("AB-0001, for your counter")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("My shop QR"));
    expect(router.push).toHaveBeenCalledWith("/shop-qr");
    await fireEvent.press(screen.getByLabelText("Paper and prices"));
    expect(router.push).toHaveBeenCalledWith("/paper-prices");
    await fireEvent.press(await screen.findByLabelText("Shop photos"));
    expect(router.push).toHaveBeenCalledWith("/shop-photos");
    await fireEvent.press(screen.getByLabelText("Products"));
    expect(router.push).toHaveBeenCalledWith("/preview-products");
    expect(screen.getByText("Existing catalogue")).toBeTruthy();
  });

  it("leads with the shop and the person", async () => {
    view = await render(<AccountScreen />);

    expect(screen.queryByLabelText("My shop QR")).toBeNull();
    expect(screen.queryByLabelText("Paper and prices")).toBeNull();
    expect(screen.queryByLabelText("Shop photos")).toBeNull();
    expect(getShopCode).not.toHaveBeenCalled();
    expect(await screen.findByText("Lovis Printshop")).toBeTruthy();
    expect(screen.getByText("Ben Santos")).toBeTruthy();
    expect(screen.getByLabelText("Lovis Printshop, shop photo")).toBeTruthy();
  });

  /**
   * The captain deleted this sentence. An approved shop keeps the chip, which
   * says the same thing in two words, and gains nothing from a paragraph
   * describing a rule it is not about to break.
   */
  it("says a shop is verified with the chip and nothing more", async () => {
    view = await render(<AccountScreen />);

    expect(await screen.findByText("Verified")).toBeTruthy();
    expect(screen.queryByText(/GRIDGO matches work to your shop/)).toBeNull();
    expect(screen.queryByText(/Operations can pause that/)).toBeNull();
  });

  /** A shop still waiting keeps the line that tells it what the wait is. */
  it("keeps the wait in words for a shop Operations has not approved", async () => {
    const pending = { ...shop, verificationStatus: "pending" as const };
    (me as jest.Mock).mockResolvedValue(pending);
    useSession.setState({ user: pending });

    view = await render(<AccountScreen />);

    expect(await screen.findByText("With Operations")).toBeTruthy();
    expect(screen.getByText(/No job is matched until they approve/)).toBeTruthy();
  });

  /**
   * Report F318781A: a shop taking jobs before it is verified gets a quiet way
   * in and never a label saying what it is not.
   */
  it("offers Get verified, with no negative label, to a shop taking jobs before it is verified", async () => {
    const early = {
      ...shop,
      verificationStatus: "pending" as const,
      verification: {
        verified: false,
        verificationState: "not_submitted" as const,
        deadlineAt: null,
        daysLeft: 20,
        countdownDays: null,
        payoutCapMinor: 500000,
        paidBeforeVerificationMinor: 0,
        remainingCapMinor: 500000,
        capReached: false,
        heldMinor: 0,
        recoveryDueMinor: 0,
        paidOpenRegularJobs: 0,
        newOrdersPaused: false,
      },
    };
    (me as jest.Mock).mockResolvedValue(early);
    useSession.setState({ user: early });

    view = await render(<AccountScreen />);

    expect((await screen.findAllByText("Get verified")).length).toBeGreaterThan(0);
    expect(screen.queryByText("With Operations")).toBeNull();
    expect(screen.queryByText("Verified")).toBeNull();
    expect(screen.queryByText(/No job is matched until they approve/)).toBeNull();
  });

  /**
   * The captain's report: the shop name was changed on the details screen and
   * this card still showed the one from enrollment. The card is one tap from
   * the screen that corrects it, so coming back is exactly when it must ask
   * GRIDGO again rather than redraw what the session happened to be holding.
   */
  /**
   * gridgo-supplier#217: the contact person was changed in "Your shop details"
   * and this card kept the name from sign-up, because it read the sign-in's
   * name — which saving the contact person never changes.
   */
  it("names the saved contact person, not the sign-in's name, after a save", async () => {
    view = await render(<AccountScreen />);
    expect(await screen.findByText("Ben Santos")).toBeTruthy();

    // What Shop details does on a save, and what GRIDGO answers from then on.
    (getSupplierProfile as jest.Mock).mockResolvedValue({ contactName: "Ana Reyes" });
    await act(async () => {
      useShopContact.getState().adopt({ contactName: "Ana Reyes" });
    });
    expect(await screen.findByText("Ana Reyes")).toBeTruthy();

    await act(async () => {
      await refocus();
    });
    // Clerk still calls the sign-in Ben Santos; the card follows the shop.
    expect(mockClerkUser.firstName).toBe("Ben");
    expect(screen.getByText("Ana Reyes")).toBeTruthy();
    expect(screen.queryByText("Ben Santos")).toBeNull();
  });

  it("reads the contact person GRIDGO holds when it comes into view", async () => {
    (getSupplierProfile as jest.Mock).mockResolvedValue({ contactName: "Ana Reyes" });
    view = await render(<AccountScreen />);

    expect(await screen.findByText("Ana Reyes")).toBeTruthy();
  });

  it("shows the renamed shop when it comes back into view", async () => {
    view = await render(<AccountScreen />);

    expect(await screen.findByText("Lovis Printshop")).toBeTruthy();

    (me as jest.Mock).mockResolvedValue({ ...shop, supplierName: "Lovis Print Shop" });
    await refocus();

    expect(await screen.findByText("Lovis Print Shop")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Lovis Printshop")).toBeNull());
  });

  /** A shop with no picture yet gets the shop mark, never a letter in a disc. */
  it("draws an empty portrait rather than an initial", async () => {
    mockClerkUser.imageUrl = "";
    mockClerkUser.hasImage = false;
    try {
      view = await render(<AccountScreen />);

      expect(await screen.findByLabelText("Lovis Printshop, no shop photo yet")).toBeTruthy();
      expect(screen.queryByText("L")).toBeNull();
    } finally {
      mockClerkUser.imageUrl = "https://img.clerk.test/lovis.jpg";
      mockClerkUser.hasImage = true;
    }
  });

  /** The tour, again: from the first step, starting where it starts, on Home. */
  it("replays the tour from Home for a shop that finished or skipped it", async () => {
    useTour.setState({ hydrated: true, progress: { u1: { status: "done" } } });
    view = await render(<AccountScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: "Replay the tour" }));

    expect(useTour.getState().progress.u1).toEqual({ status: "active", step: 0 });
    expect(router.dismissTo).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("opens every version's notes from What's new", async () => {
    view = await render(<AccountScreen />);

    await fireEvent.press(await screen.findByRole("button", { name: "What's new" }));
    expect(router.push).toHaveBeenCalledWith("/whats-new");
  });
});
