import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsPricesScreen from "@/app/shop/add-products/prices";
import { MoreOrdersCard } from "@/components/home/MoreOrdersCard";
import { ProductRail } from "@/components/myshop/ProductRail";
import { useAddProductsHref } from "@/hooks/useAddProductsHref";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import * as api from "@/lib/api";
import { liveGeneration, setLiveOwner } from "@/lib/live";
import { useAddProducts } from "@/store/addProducts";

let mockFocusCallbacks: (() => (() => void) | void)[] = [];
let mockFocusCleanups: (() => void)[] = [];

const mockPreventRemove: { prevent: boolean; callback: ((options: { data: { action: unknown } }) => void) | null }[] = [];
jest.mock("expo-router/react-navigation", () => ({
  usePreventRemove: (prevent: boolean, callback: (options: { data: { action: unknown } }) => void) => {
    mockPreventRemove.push({ prevent, callback });
  },
}));

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    back: jest.fn(),
    dismiss: jest.fn(),
    dismissTo: jest.fn(),
  },
  useNavigation: jest.fn(() => ({ addListener: jest.fn(() => () => undefined), dispatch: jest.fn() })),
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: (callback: () => (() => void) | void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(() => {
      mockFocusCallbacks.push(callback);
      const cleanup = callback();
      if (typeof cleanup === "function") mockFocusCleanups.push(cleanup);
      return () => {
        mockFocusCallbacks = mockFocusCallbacks.filter((fn) => fn !== callback);
        if (typeof cleanup === "function") {
          mockFocusCleanups = mockFocusCleanups.filter((fn) => fn !== cleanup);
          cleanup();
        }
      };
    }, [callback]);
  },
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(),
  getAddProducts: jest.fn(),
}));

function HrefProbe() {
  const href = useAddProductsHref();
  return (
    <View>
      <Text testID="add-href">{String(href)}</Text>
    </View>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFocusCallbacks = [];
  mockFocusCleanups = [];
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  setLiveOwner("shop_1|open|||");
  useAddProducts.getState().reset();
  useAddProducts.setState({ activeScreens: 0 });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: false } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
});

describe("Add products switch gating (B2)", () => {
  it.each([
    ["shopFlowEnabled is false", async () => ({ addProducts: { shopFlowEnabled: false, autoApprove: false } })],
    ["only the older enabled field is true", async () => ({ addProducts: { enabled: true, autoApprove: false } })],
    ["addProducts key is absent", async () => ({})],
    ["settings read fails", async () => { throw new TypeError("Network request failed"); }],
  ])("keeps the old flow on entry points when %s", async (_label, impl) => {
    (api.getSettings as jest.Mock).mockImplementation(impl);

    const view = await render(
      <View>
        <HrefProbe />
        <MoreOrdersCard documents={{ label: "Live", live: true }} takesYellow />
        <ProductRail listings={[]} total={0} services={[]} readiness={null} shopApproved loading={false} error={null} />
      </View>,
    );

    await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
    expect(screen.getByTestId("add-href").props.children).toBe("/shop/add");

    await fireEvent.press(screen.getByTestId("more-orders-add"));
    expect(router.push).toHaveBeenLastCalledWith("/shop/add");

    await fireEvent.press(screen.getByLabelText("Add a product"));
    expect(router.push).toHaveBeenLastCalledWith("/shop/add");

    await view.unmount();
  });

  it("opens the new flow on entry points only when addProducts.shopFlowEnabled is strictly true", async () => {
    const view = await render(
      <View>
        <HrefProbe />
        <MoreOrdersCard documents={{ label: "Live", live: true }} takesYellow />
        <ProductRail listings={[]} total={0} services={[]} readiness={null} shopApproved loading={false} error={null} />
      </View>,
    );

    await waitFor(() => expect(screen.getByTestId("add-href").props.children).toBe("/shop/add-products"));

    await fireEvent.press(screen.getByTestId("more-orders-add"));
    expect(router.push).toHaveBeenLastCalledWith("/shop/add-products");

    await fireEvent.press(screen.getByLabelText("Add a product"));
    expect(router.push).toHaveBeenLastCalledWith("/shop/add-products");

    await view.unmount();
  });

  it("falls back to today's flow while a refocus settings check is pending and when it fails after a prior on state", async () => {
    const view = await render(<HrefProbe />);
    await waitFor(() => expect(screen.getByTestId("add-href").props.children).toBe("/shop/add-products"));

    // Blur and refocus Home with a pending settings request: must NOT return stale /shop/add-products.
    const nextCheck = deferred<api.Settings>();
    (api.getSettings as jest.Mock).mockReturnValueOnce(nextCheck.promise);
    await act(async () => {
      for (const cleanup of mockFocusCleanups.splice(0)) cleanup();
      for (const cb of [...mockFocusCallbacks]) {
        const nextCleanup = cb();
        if (typeof nextCleanup === "function") mockFocusCleanups.push(nextCleanup);
      }
    });
    expect(screen.getByTestId("add-href").props.children).toBe("/shop/add");

    // When that refocus check fails, it must stay on /shop/add.
    await act(async () => {
      nextCheck.reject(new TypeError("Network request failed"));
      await Promise.resolve();
    });
    expect(screen.getByTestId("add-href").props.children).toBe("/shop/add");

    await view.unmount();
  });

  it("replaces Category with the old flow when the switch is off without calling /me/add-products", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    const view = await render(<AddProductsCategoryScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();

    await view.unmount();
  });

  it("replaces Category with the old flow whenever the settings read fails, even after a prior enabled visit", async () => {
    const first = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Documents & Publications")).toBeTruthy();
    await first.unmount();
    jest.clearAllMocks();

    (api.getSettings as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const second = await render(<AddProductsCategoryScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();

    await second.unmount();
  });

  it.each([404, 405])("replaces Category with the old flow when /me/add-products returns %i", async (status) => {
    (api.getAddProducts as jest.Mock).mockRejectedValue(new api.ApiError(status, { error: "not_found" }));
    const view = await render(<AddProductsCategoryScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));

    await view.unmount();
  });
});

describe("Step 1: Category", () => {
  it("renders server-driven categories, counts, SOON state and navigates only on open cards", async () => {
    const view = await render(<AddProductsCategoryScreen />);

    expect(await screen.findByText("What kind of printing?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 3 · Category")).toBeTruthy();
    expect(screen.getByText("Pick a category. You can come back and add more.")).toBeTruthy();
    expect(screen.getByText("Tap a category to see its services.")).toBeTruthy();

    expect(screen.getByText("Documents & Publications")).toBeTruthy();
    expect(screen.getByText("2 open")).toBeTruthy();
    expect(screen.getByText("Marketing & Promotional")).toBeTruthy();
    expect(screen.getByText("4 open")).toBeTruthy();
    expect(screen.getByText("Recognition, Awards & Signage")).toBeTruthy();
    expect(screen.getByText("SOON")).toBeTruthy();

    const soonCard = screen.getByTestId("add-products-category-recognition_awards_signage");
    expect(soonCard.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(soonCard);
    expect(router.push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("add-products-category-marketing_collateral"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/[category]",
      params: { category: "marketing_collateral" },
    });

    await view.unmount();
  });

  it("renders custom server category names, subtitles, counts and unknown prototype symbols safely (B4)", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue({
      categories: [
        {
          code: "large_format",
          name: "Large Format",
          shortName: "Large Format",
          subtitle: "Tarps, standees, sintra",
          symbol: "constructor",
          status: "open",
          openCount: 3,
        },
        {
          code: "future_cat",
          name: "Future Print",
          shortName: "Future Print",
          subtitle: "Coming later",
          symbol: "toString",
          status: "soon",
          openCount: 0,
        },
      ],
      services: [],
      readyTimes: [],
    });

    const view = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Large Format")).toBeTruthy();
    expect(screen.getByText("Tarps, standees, sintra")).toBeTruthy();
    expect(screen.getByText("3 open")).toBeTruthy();
    expect(screen.getByText("Future Print")).toBeTruthy();
    await view.unmount();
  });

  it("shows empty state with fallback to the usual add flow when server returns no categories", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue({ categories: [], services: [], readyTimes: [] });
    const view = await render(<AddProductsCategoryScreen />);

    expect(await screen.findByText("Nothing to add here yet")).toBeTruthy();
    expect(screen.queryByText("Tap a category to see its services.")).toBeNull();
    await fireEvent.press(screen.getByText("Add a product"));
    expect(router.replace).toHaveBeenCalledWith("/shop/add");

    await view.unmount();
  });

  it("shows error notice on 500 and offline catalogue failure after a successful settings check, and recovers on Try again", async () => {
    (api.getAddProducts as jest.Mock)
      .mockRejectedValueOnce(new api.ApiError(500, { error: "internal_server_error" }))
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce(SAMPLE_ADD_PRODUCTS_PAYLOAD);

    const view = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("GRIDGO could not complete this. Wait a moment and try again.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText(/Cannot reach GRIDGO/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    await view.unmount();
  });
});

describe("Step 2: Services", () => {
  it("ticks open services, updates Selected in server order, ignores SOON rows, and navigates to Prices", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const view = await render(<AddProductsServicesScreen />);

    expect(await screen.findByText("MARKETING & PROMOTIONAL")).toBeTruthy();
    expect(screen.getByText("Step 2 of 3 · Service")).toBeTruthy();
    expect(screen.getByText("What do you offer?")).toBeTruthy();
    expect(screen.getByText("Tick all that you make. You set prices next.")).toBeTruthy();
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");
    expect(screen.queryByTestId("add-products-next")).toBeNull();

    const soonRow = screen.getByTestId("add-products-service-ap_posters_standees");
    expect(soonRow.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(soonRow);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await fireEvent.press(screen.getByTestId("add-products-service-ap_brochures"));
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");

    const next = screen.getByTestId("add-products-next");
    expect(screen.getByText("Next: Prices")).toBeTruthy();
    expect(screen.getByText("Sunod")).toBeTruthy();
    await fireEvent.press(next);
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/prices",
      params: { category: "marketing_collateral" },
    });

    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    await fireEvent.press(screen.getByTestId("add-products-service-ap_brochures"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");
    expect(screen.queryByTestId("add-products-next")).toBeNull();

    await view.unmount();
  });

  it("shows the EXPRESS badge on Express services only", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);

    expect(await screen.findByText("DOCUMENTS & PUBLICATIONS")).toBeTruthy();
    expect(screen.getByTestId("add-products-service-ap_document_printing-express")).toBeTruthy();
    expect(screen.getByText("EXPRESS")).toBeTruthy();
    expect(screen.queryByTestId("add-products-service-ap_id_photos-express")).toBeNull();
    expect(screen.queryByTestId("add-products-service-ap_booklets-express")).toBeNull();

    await view.unmount();
  });

  it("shows already-added services as Added, prevents re-ticking, and renders unknown symbols safely (B1, B4)", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) => {
        if (s.id === "ap_flyers") return { ...s, addedItemIds: ["sci_existing_flyers"], symbol: "constructor" };
        if (s.id === "ap_brochures") return { ...s, symbol: "__proto__" };
        return s;
      }),
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsServicesScreen />);

    const addedBadge = await screen.findByTestId("add-products-service-ap_flyers-added");
    expect(addedBadge).toBeTruthy();
    expect(screen.getByText("Added")).toBeTruthy();
    expect(screen.getByText("Brochures")).toBeTruthy();

    const flyersRow = screen.getByTestId("add-products-service-ap_flyers");
    expect(flyersRow.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(flyersRow);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await view.unmount();
  });

  it("replaces Services with the old flow on deep link when the switch is off or settings fail", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const offView = await render(<AddProductsServicesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();
    await offView.unmount();

    jest.clearAllMocks();
    (api.getSettings as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const failView = await render(<AddProductsServicesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();
    await failView.unmount();
  });

  it("shows error notice and retries on Services when loading directly fails after settings succeed", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    (api.getAddProducts as jest.Mock)
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce(SAMPLE_ADD_PRODUCTS_PAYLOAD);

    const view = await render(<AddProductsServicesScreen />);
    expect(await screen.findByText(/Cannot reach GRIDGO/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Flyers")).toBeTruthy();

    await view.unmount();
  });

  it("offers Plans ticked by default under Document printing on Documents Services, supports unticking, and orders Documents -> Plans -> other services (Q5)", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);

    expect(await screen.findByText("DOCUMENTS & PUBLICATIONS")).toBeTruthy();
    // Not shown before Document printing is ticked.
    expect(screen.queryByTestId("add-products-pair-ap_plans")).toBeNull();

    // Ticking Document printing shows Plans ticked by default and updates Selected + Next params.
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    const pairRow = screen.getByTestId("add-products-pair-ap_plans");
    expect(pairRow).toBeTruthy();
    expect(pairRow.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText("Also set Plans prices (Express)")).toBeTruthy();
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Document printing, Plans");

    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: "/shop/add-products/prices",
      params: { services: "ap_document_printing,ap_plans" },
    });

    // Adding ID photos keeps Plans right after Document printing, before ID photos.
    await fireEvent.press(screen.getByTestId("add-products-service-ap_id_photos"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Document printing, Plans, ID photos");
    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: "/shop/add-products/prices",
      params: { services: "ap_document_printing,ap_plans,ap_id_photos" },
    });

    // Unticking Plans keeps Document printing + ID photos; unticking ID photos leaves Document printing alone.
    await fireEvent.press(screen.getByTestId("add-products-pair-ap_plans"));
    expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Document printing, ID photos");

    await fireEvent.press(screen.getByTestId("add-products-service-ap_id_photos"));
    expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Document printing");
    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: "/shop/add-products/prices",
      params: { category: "document_publication" },
    });

    // Unticking Document printing hides the Plans pair choice; re-ticking restores it ticked by default.
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    expect(screen.queryByTestId("add-products-pair-ap_plans")).toBeNull();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ checked: true });

    await view.unmount();
  });

  it("keeps Specialized Plans alone on today's path with no extra pairing choice (Q5)", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "specialized_prototyping" });
    const view = await render(<AddProductsServicesScreen />);

    expect(await screen.findByText("SPECIALIZED & PROTOTYPING")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_plans"));
    expect(screen.queryByTestId("add-products-pair-ap_plans")).toBeNull();
    expect(screen.queryByText(/Also set/i)).toBeNull();
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Plans");

    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: "/shop/add-products/prices",
      params: { category: "specialized_prototyping" },
    });

    await view.unmount();
  });

  it("still offers the Express pair choice when Plans is already added and notes it loads existing prices (Q5)", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_plans" ? { ...s, addedItemIds: ["sci_plans_1"] } : s,
      ),
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "document_publication" });
    const view = await render(<AddProductsServicesScreen />);

    expect(await screen.findByText("DOCUMENTS & PUBLICATIONS")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_document_printing"));
    expect(screen.getByTestId("add-products-pair-ap_plans").props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText("Also set Plans prices (Express)")).toBeTruthy();
    expect(screen.getByText(/loads your current prices/i)).toBeTruthy();

    await fireEvent.press(screen.getByTestId("add-products-next"));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: "/shop/add-products/prices",
      params: { services: "ap_document_printing,ap_plans" },
    });

    await view.unmount();
  });
});

describe("Visit isolation, acting context changes and Prices placeholder (B3)", () => {
  it("keeps ticks when backing out to Category and returning, and from Prices placeholder back to Services", async () => {
    const categoryView = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const servicesFirstVisit = await render(<AddProductsServicesScreen />);
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    await fireEvent.press(screen.getByTestId("add-products-service-ap_brochures"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");

    const pricesView = await render(<AddProductsPricesScreen />);
    expect(screen.getByText("Step 3 of 3 · Price · Flyers")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(screen.getByText("Next: Brochures prices")).toBeTruthy();
    await pricesView.unmount();

    await servicesFirstVisit.unmount();
    const servicesSecondVisit = await render(<AddProductsServicesScreen />);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");
    expect(screen.getByTestId("add-products-service-ap_flyers").props.accessibilityState).toEqual({ checked: true });
    expect(screen.getByTestId("add-products-service-ap_brochures").props.accessibilityState).toEqual({ checked: true });

    await servicesSecondVisit.unmount();

    await categoryView.unmount();
    expect(useAddProducts.getState().picked).toEqual({});
    expect(useAddProducts.getState().catalogue).toBeNull();
  });

  it("clears draft after a direct Services visit so the next direct visit re-checks settings and never leaks ticks or Added state", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_brochures" ? { ...s, addedItemIds: ["shop_a_brochures"] } : s,
      ),
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    // Direct visit 1 (no Category mounted): ticks Flyers and sees shop A's Added badge on Brochures.
    const visit1 = await render(<AddProductsServicesScreen />);
    expect(await screen.findByTestId("add-products-service-ap_brochures-added")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers");
    await visit1.unmount();

    // Direct visit 2 on another acting context with switch off: must NOT reuse cache/ticks and must redirect.
    jest.clearAllMocks();
    setLiveOwner("shop_2|open|||");
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: false } });
    const visit2 = await render(<AddProductsServicesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getSettings).toHaveBeenCalledTimes(1);
    expect(api.getAddProducts).not.toHaveBeenCalled();
    expect(screen.queryByTestId("add-products-service-ap_brochures-added")).toBeNull();
    await visit2.unmount();
  });

  it("drops cached catalogue and ticks immediately when the acting context changes mid-visit", async () => {
    (api.getAddProducts as jest.Mock)
      .mockResolvedValueOnce({
        ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
        services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
          s.id === "ap_brochures" ? { ...s, addedItemIds: ["shop_a_brochures"] } : s,
        ),
      })
      .mockResolvedValueOnce(SAMPLE_ADD_PRODUCTS_PAYLOAD);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsServicesScreen />);
    expect(await screen.findByTestId("add-products-service-ap_brochures-added")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers");

    // Switching acting context clears Shop A's ticks and Added state and reloads for Shop B.
    await act(async () => {
      setLiveOwner("shop_2|open|||");
    });

    await waitFor(() => expect(screen.queryByTestId("add-products-service-ap_brochures-added")).toBeNull());
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await view.unmount();
  });

  it("coalesces reloads across two mounted steps on acting-context change so an older reply cannot overwrite Added", async () => {
    const categoryView = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const servicesView = await render(<AddProductsServicesScreen />);
    expect(screen.getByTestId("add-products-service-ap_flyers")).toBeTruthy();

    // Now simulate an Owner → Manager acting-context change while both Category
    // and Services remain mounted, with deferred out-of-order responses if two
    // requests were fired.
    jest.clearAllMocks();
    const firstReply = deferred<unknown>();
    const secondReply = deferred<unknown>();
    const withFlyersAdded = {
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_flyers" ? { ...s, addedItemIds: ["mine_flyers"] } : s,
      ),
    };
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { shopFlowEnabled: true, autoApprove: false } });
    (api.getAddProducts as jest.Mock)
      .mockReturnValueOnce(firstReply.promise)
      .mockReturnValueOnce(secondReply.promise);

    await act(async () => {
      setLiveOwner("shop_1|open||manager|");
    });
    await waitFor(() => expect(api.getAddProducts).toHaveBeenCalled());

    // Only one /me/add-products request should be issued for the new acting generation.
    expect(api.getAddProducts).toHaveBeenCalledTimes(1);

    // Even if a second forced reload runs and resolves first with Flyers Added,
    // the older reply resolving later must never overwrite it.
    const forcedLoad = useAddProducts.getState().loadForVisit(liveGeneration(), { force: true });
    await waitFor(() => expect(api.getAddProducts).toHaveBeenCalledTimes(2));

    await act(async () => {
      secondReply.resolve(withFlyersAdded);
      await forcedLoad;
    });
    expect(screen.getByTestId("add-products-service-ap_flyers-added")).toBeTruthy();

    await act(async () => {
      firstReply.resolve(SAMPLE_ADD_PRODUCTS_PAYLOAD);
      await Promise.resolve();
    });

    // Older reply was ignored: Flyers stays Added and cannot be ticked.
    expect(screen.getByTestId("add-products-service-ap_flyers-added")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await servicesView.unmount();
    await categoryView.unmount();
  });

  it("ignores a stale catalogue reply from an older acting context arriving after the newer context loaded", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const shopAReply = deferred<unknown>();
    const shopBReply = deferred<unknown>();
    const shopBWithFlyersAdded = {
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_flyers" ? { ...s, addedItemIds: ["shop_b_flyers"] } : s,
      ),
    };
    (api.getAddProducts as jest.Mock)
      .mockReturnValueOnce(shopAReply.promise)
      .mockReturnValueOnce(shopBReply.promise);

    const view = await render(<AddProductsServicesScreen />);
    await waitFor(() => expect(api.getAddProducts).toHaveBeenCalledTimes(1));

    // Acting context switches to Shop B before Shop A's reply returns.
    await act(async () => {
      setLiveOwner("shop_b|open|||");
    });
    await waitFor(() => expect(api.getAddProducts).toHaveBeenCalledTimes(2));

    // Shop B's reply lands first (Flyers is Added).
    await act(async () => {
      shopBReply.resolve(shopBWithFlyersAdded);
      await Promise.resolve();
    });
    expect(await screen.findByTestId("add-products-service-ap_flyers-added")).toBeTruthy();

    // Shop A's stale reply lands second (Flyers is open): must be dropped.
    await act(async () => {
      shopAReply.resolve(SAMPLE_ADD_PRODUCTS_PAYLOAD);
      await Promise.resolve();
    });
    expect(screen.getByTestId("add-products-service-ap_flyers-added")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await view.unmount();
  });

  it("replaces a cold Prices deep link with /shop/add when settings are off, settings fail, or /me/add-products returns 404", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    // Switch off
    (api.getSettings as jest.Mock).mockResolvedValueOnce({ addProducts: { shopFlowEnabled: false } });
    const offView = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(screen.queryByTestId("add-products-price-next")).toBeNull();
    await offView.unmount();

    // Switch on, /me/add-products returns 404
    jest.clearAllMocks();
    (api.getSettings as jest.Mock).mockResolvedValueOnce({ addProducts: { shopFlowEnabled: true } });
    (api.getAddProducts as jest.Mock).mockRejectedValueOnce(new api.ApiError(404, { error: "not_found" }));
    const missingView = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(screen.queryByTestId("add-products-price-next")).toBeNull();
    await missingView.unmount();

    // Switch on, /me/add-products succeeds, but no active visit / ticks -> redirects to Category start
    jest.clearAllMocks();
    (api.getSettings as jest.Mock).mockResolvedValueOnce({ addProducts: { shopFlowEnabled: true } });
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce(SAMPLE_ADD_PRODUCTS_PAYLOAD);
    const coldOkView = await render(<AddProductsPricesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add-products"));
    expect(screen.queryByTestId("add-products-price-next")).toBeNull();
    await coldOkView.unmount();
  });

  it("opens a saved service's Prices step directly when launched from its product page, and goes back when switched off", async () => {
    const withAddedFlyers = {
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((svc) =>
        svc.id === "ap_flyers" ? { ...svc, addedItemIds: ["sci_flyers_1"] } : svc,
      ),
    };
    (api.getAddProducts as jest.Mock).mockResolvedValueOnce(withAddedFlyers);
    (useLocalSearchParams as jest.Mock).mockReturnValue({ from: "product", service: "ap_flyers" });

    const view = await render(<AddProductsCategoryScreen />);
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({
        pathname: "/shop/add-products/prices",
        params: { services: "ap_flyers" },
      }),
    );
    expect(useAddProducts.getState().editSaved).toBe(true);
    await view.unmount();

    jest.clearAllMocks();
    useAddProducts.getState().reset();
    useAddProducts.setState({ activeScreens: 0 });
    (api.getSettings as jest.Mock).mockResolvedValueOnce({ addProducts: { shopFlowEnabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ from: "product", service: "ap_flyers" });

    const offView = await render(<AddProductsCategoryScreen />);
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(router.replace).not.toHaveBeenCalled();
    await offView.unmount();
  });
});
