import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AdvanceJobScreen from "@/app/job/[id]/advance";
import ProgressScreen from "@/app/job/[id]/progress";
import { router } from "expo-router";
import JobLayout from "@/app/job/[id]/_layout";
import { spacing } from "@/constants/theme";
import * as api from "@/lib/api";
import { useJobDrafts } from "@/store/jobDrafts";

/**
 * gridgo-supplier#350: on a 360 × 640 Android phone the Start production
 * sheet's button sat below the visible part of the sheet, reachable only once
 * the keyboard pushed the sheet up. On Android the sheet now has one
 * full-height stop and its action is pinned outside the scroll, clear of the
 * navigation bar. iOS is unproven natively and keeps dev's layout exactly.
 */

const mockScreens: Record<string, Record<string, unknown>> = {};
let mockParams: Record<string, string> = { id: "ord_1", action: "start_production" };

jest.mock("expo-router", () => {
  function Stack({ children }: { children: ReactNode }) {
    return children;
  }
  Stack.Screen = function Screen({ name, options }: { name: string; options?: Record<string, unknown> }) {
    mockScreens[name] = options ?? {};
    return null;
  };
  Stack.Protected = function Protected({ children }: { children: ReactNode }) {
    return children;
  };
  return {
    Stack,
    router: { back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (callback: () => void) => {
      jest.requireActual("react").useEffect(callback, [callback]);
    },
  };
});
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
}));

// The phone from the report's class: status bar 24, three-button bar 48.
const SMALL_ANDROID = {
  frame: { x: 0, y: 0, width: 360, height: 640 },
  insets: { top: 24, left: 0, right: 0, bottom: 48 },
};
const TALL_PHONE = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

// The longest the sheet gets: a payment still being checked, three templates,
// and a long note the shop already typed.
const job: api.Order = {
  id: "ord_1", title: "Mark Document Printing", state: "payment_authorized", timeline: [],
  clientId: "client_1", supplierId: "shop", riderId: null, productId: "product_1",
  quantity: 1, size: "A4", material: "Paper", deadline: null,
  address: "Davao City", zone: "Davao", totalMinor: 14650, deliveryFeeMinor: 0,
  paymentMethod: "qr_manual", paymentStatus: "initial_payment_pending", promisedDate: null, artworkName: null,
  createdAt: "2026-12-05T18:29:00Z", updatedAt: "2026-12-05T18:29:00Z",
  supplierPriceMinor: 5000, payoutMilestones: [],
  payments: {
    initial: {
      amountMinor: 14650, method: "qr_manual", status: "pending_confirmation",
      submittedAt: "2026-12-05T18:31:00Z", confirmedAt: null, confirmationSource: null,
    },
  },
};

function insideScroll(node: { type: unknown; parent: unknown } | null): boolean {
  for (let at = node; at; at = at.parent as typeof node) {
    if (at.type === "RCTScrollView") return true;
  }
  return false;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: "ord_1", action: "start_production" };
  useJobDrafts.getState().setNote("ord_1", "Printing tonight, trimming first thing tomorrow. ".repeat(4).trim());
  (api.getOrder as jest.Mock).mockResolvedValue(job);
});

afterEach(() => useJobDrafts.getState().clearDraft("ord_1"));

describe("on Android", () => {
  beforeEach(() => jest.replaceProperty(Platform, "OS", "android"));

  it("opens both production sheets at one full-height stop, so nothing is laid out below the visible part", async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={SMALL_ANDROID}>
        <JobLayout />
      </SafeAreaProvider>,
    );
    for (const name of ["advance", "progress"]) {
      expect(mockScreens[name]).toMatchObject({ presentation: "formSheet", sheetAllowedDetents: [1] });
      // One title: the sheet draws its own, as Android already shows it.
      expect(mockScreens[name]).toMatchObject({ headerShown: false });
      expect(mockScreens[name].title).toBeTruthy();
    }
    await view.unmount();
  });

  describe.each([
    ["a short phone (360 × 640, three-button bar)", SMALL_ANDROID],
    ["a tall phone (390 × 844)", TALL_PHONE],
  ])("Start production on %s", (_name, metrics) => {
    it("pins the action outside the scroll, above the navigation bar", async () => {
      const view = await render(
        <SafeAreaProvider initialMetrics={metrics}>
          <AdvanceJobScreen />
        </SafeAreaProvider>,
      );
      await screen.findByTestId("timeline-preview");

      const footer = screen.getByTestId("flow-footer");
      expect(insideScroll(footer as never)).toBe(false);
      // The inset stacks with the design gap, never replaces it.
      expect(footer.props.style).toMatchObject({ paddingBottom: metrics.insets.bottom + spacing.lg });

      const button = screen.getByRole("button", { name: "Start production" });
      expect(insideScroll(button as never)).toBe(false);
      expect(screen.getByRole("button", { name: "Not yet" })).toBeTruthy();
      // The scroll still holds the content, so a long note scrolls under the pinned action.
      expect(insideScroll(screen.getByLabelText("Note for the client") as never)).toBe(true);
      // And the sheet tells the truth about the money while it waits.
      expect(screen.getByText("Payment sent, awaiting confirmation")).toBeTruthy();
      expect(screen.queryByText(/paid in full/i)).toBeNull();
      await view.unmount();
    });
  });

  it("pins Printing progress's action the same way", async () => {
    mockParams = { id: "ord_1" };
    (api.getOrder as jest.Mock).mockResolvedValue({ ...job, state: "production" });
    const view = await render(
      <SafeAreaProvider initialMetrics={SMALL_ANDROID}>
        <ProgressScreen />
      </SafeAreaProvider>,
    );
    const footer = await screen.findByTestId("flow-footer");
    expect(insideScroll(footer as never)).toBe(false);
    expect(footer.props.style).toMatchObject({ paddingBottom: SMALL_ANDROID.insets.bottom + spacing.lg });
    // With no header on the sheet, a visible way out sits beside the action.
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
    await view.unmount();
  });
});

describe("with no header, while the job loads or after a failed read", () => {
  describe.each([
    ["Start production", () => <AdvanceJobScreen />],
    ["Printing progress", () => <ProgressScreen />],
  ])("%s", (_name, Sheet) => {
    it("offers a way back to the job while it loads", async () => {
      (api.getOrder as jest.Mock).mockReturnValue(new Promise(() => {}));
      const view = await render(
        <SafeAreaProvider initialMetrics={TALL_PHONE}>
          <Sheet />
        </SafeAreaProvider>,
      );
      // Above the placeholders, so it is on screen at the sheet's first height.
      const close = screen.getByRole("button", { name: "Close" });
      const loading = screen.getByLabelText("Loading this job");
      const order = (n: { parent: unknown }) => {
        const path: unknown[] = [];
        for (let at: { parent: unknown } | null = n; at; at = at.parent as never) path.unshift(at);
        return path;
      };
      const [a, b] = [order(close as never), order(loading as never)];
      let i = 0;
      while (a[i] === b[i]) i++;
      const parent = a[i - 1] as { children: unknown[] };
      expect(parent.children.indexOf(a[i])).toBeLessThan(parent.children.indexOf(b[i]));
      await fireEvent.press(close);
      expect(router.back).toHaveBeenCalledTimes(1);
      await view.unmount();
    });

    it("offers a way back beside Try again when the read fails", async () => {
      (api.getOrder as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
      const view = await render(
        <SafeAreaProvider initialMetrics={TALL_PHONE}>
          <Sheet />
        </SafeAreaProvider>,
      );
      expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Close" }));
      expect(router.back).toHaveBeenCalledTimes(1);
      await view.unmount();
    });
  });
});

describe("on iOS", () => {
  beforeEach(() => jest.replaceProperty(Platform, "OS", "ios"));

  it("keeps dev's two stops", async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={TALL_PHONE}>
        <JobLayout />
      </SafeAreaProvider>,
    );
    for (const name of ["advance", "progress"]) {
      expect(mockScreens[name]).toMatchObject({ presentation: "formSheet", sheetAllowedDetents: [0.6, 1] });
    }
    await view.unmount();
  });

  it("keeps the action at the end of the scroll, as on dev", async () => {
    const view = await render(
      <SafeAreaProvider initialMetrics={TALL_PHONE}>
        <AdvanceJobScreen />
      </SafeAreaProvider>,
    );
    await screen.findByTestId("timeline-preview");
    expect(screen.queryByTestId("flow-footer")).toBeNull();
    expect(insideScroll(screen.getByRole("button", { name: "Start production" }) as never)).toBe(true);
    await view.unmount();
  });
});
