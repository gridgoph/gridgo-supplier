import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import AddProductsCategoryScreen from "@/app/shop/add-products/index";
import AddProductsServicesScreen from "@/app/shop/add-products/[category]";
import AddProductsPricesPlaceholder from "@/app/shop/add-products/prices";
import { MoreOrdersCard } from "@/components/home/MoreOrdersCard";
import { ProductRail } from "@/components/myshop/ProductRail";
import { useAddProductsHref } from "@/hooks/useAddProductsHref";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import * as api from "@/lib/api";
import { useAddProducts } from "@/store/addProducts";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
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

beforeEach(() => {
  jest.clearAllMocks();
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  useAddProducts.setState({ switchOn: false, catalogue: null, picked: {} });
  (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { enabled: true, autoApprove: false } });
  (api.getAddProducts as jest.Mock).mockResolvedValue(SAMPLE_ADD_PRODUCTS_PAYLOAD);
});

describe("Add products switch gating", () => {
  it.each([
    ["enabled is false", async () => ({ addProducts: { enabled: false, autoApprove: false } })],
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

  it("opens the new flow on entry points only when addProducts.enabled is strictly true", async () => {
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

  it("replaces Category with the old flow when the switch is off without calling /me/add-products", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { enabled: false } });
    const view = await render(<AddProductsCategoryScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();

    await view.unmount();
  });

  it("replaces Category with the old flow when the settings read fails on a cold visit", async () => {
    (api.getSettings as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const view = await render(<AddProductsCategoryScreen />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();

    await view.unmount();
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

    // SOON card is disabled and not tappable.
    const soonCard = screen.getByTestId("add-products-category-recognition_awards_signage");
    expect(soonCard.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(soonCard);
    expect(router.push).not.toHaveBeenCalled();

    // Open card pushes its Services screen.
    await fireEvent.press(screen.getByTestId("add-products-category-marketing_collateral"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/[category]",
      params: { category: "marketing_collateral" },
    });

    await view.unmount();
  });

  it("renders custom server category names, subtitles and counts rather than hard-coded strings", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue({
      categories: [
        {
          code: "large_format",
          name: "Large Format",
          shortName: "Large Format",
          subtitle: "Tarps, standees, sintra",
          symbol: "banner",
          status: "open",
          openCount: 3,
        },
      ],
      services: [],
      readyTimes: [],
    });

    const view = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Large Format")).toBeTruthy();
    expect(screen.getByText("Tarps, standees, sintra")).toBeTruthy();
    expect(screen.getByText("3 open")).toBeTruthy();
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

  it("shows error notice and recovers on Try again", async () => {
    (api.getAddProducts as jest.Mock)
      .mockRejectedValueOnce(new api.ApiError(500, { error: "internal_server_error" }))
      .mockResolvedValueOnce(SAMPLE_ADD_PRODUCTS_PAYLOAD);

    const view = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("GRIDGO could not complete this. Wait a moment and try again.")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    await view.unmount();
  });

  it("shows offline notice and retries when connection drops after the switch was already confirmed on", async () => {
    useAddProducts.setState({ switchOn: true });
    (api.getSettings as jest.Mock)
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValueOnce({ addProducts: { enabled: true } });

    const view = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText(/Cannot reach GRIDGO/)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("Documents & Publications")).toBeTruthy();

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

    // SOON row cannot be ticked.
    const soonRow = screen.getByTestId("add-products-service-ap_posters_standees");
    expect(soonRow.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(soonRow);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    // Tick Brochures then Flyers: Selected lists them in server order.
    await fireEvent.press(screen.getByTestId("add-products-service-ap_brochures"));
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");

    // Next button carries the Filipino sub-label.
    const next = screen.getByTestId("add-products-next");
    expect(screen.getByText("Next: Prices")).toBeTruthy();
    expect(screen.getByText("Sunod")).toBeTruthy();
    await fireEvent.press(next);
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/shop/add-products/prices",
      params: { category: "marketing_collateral" },
    });

    // Unticking both hides the yellow Next button again.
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

  it("shows already-added services as Added and prevents re-ticking them", async () => {
    (api.getAddProducts as jest.Mock).mockResolvedValue({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.templateId === "ap_flyers" ? { ...s, addedItemIds: ["sci_existing_flyers"] } : s,
      ),
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsServicesScreen />);

    const addedBadge = await screen.findByTestId("add-products-service-ap_flyers-added");
    expect(addedBadge).toBeTruthy();
    expect(screen.getByText("Added")).toBeTruthy();

    const flyersRow = screen.getByTestId("add-products-service-ap_flyers");
    expect(flyersRow.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(flyersRow);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("None yet");

    await view.unmount();
  });

  it("replaces Services with the old flow on deep link when the switch is off", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { enabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsServicesScreen />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));
    expect(api.getAddProducts).not.toHaveBeenCalled();

    await view.unmount();
  });

  it("shows error notice and retries on Services when loading directly fails", async () => {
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
});

describe("Back behaviour and Prices placeholder", () => {
  it("keeps ticks when backing out to Category and returning, and from Prices placeholder back to Services", async () => {
    // Mount Category as the base of the stack (stays mounted while pushing Services and Prices).
    const categoryView = await render(<AddProductsCategoryScreen />);
    expect(await screen.findByText("Marketing & Promotional")).toBeTruthy();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });
    const servicesFirstVisit = await render(<AddProductsServicesScreen />);
    await fireEvent.press(screen.getByTestId("add-products-service-ap_flyers"));
    await fireEvent.press(screen.getByTestId("add-products-service-ap_brochures"));
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");

    // Step 3 placeholder reads the same store and backs out without losing ticks.
    const pricesView = await render(<AddProductsPricesPlaceholder />);
    expect(screen.getByText("Step 3 of 3 · Price")).toBeTruthy();
    expect(screen.getByTestId("add-products-prices-placeholder")).toBeTruthy();
    expect(screen.getByTestId("add-products-prices-picked").props.children).toBe("Flyers, Brochures");
    await fireEvent.press(screen.getByText("Back to services"));
    expect(router.back).toHaveBeenCalled();
    await pricesView.unmount();

    // Back out of Services to Category (Services unmounts, Category stays mounted), then re-enter Services.
    await servicesFirstVisit.unmount();
    const servicesSecondVisit = await render(<AddProductsServicesScreen />);
    expect(screen.getByTestId("add-products-selected").props.children).toBe("Flyers, Brochures");
    expect(screen.getByTestId("add-products-service-ap_flyers").props.accessibilityState).toEqual({ checked: true });
    expect(screen.getByTestId("add-products-service-ap_brochures").props.accessibilityState).toEqual({ checked: true });

    await servicesSecondVisit.unmount();

    // Leaving Category (end of the flow) clears ticks.
    await categoryView.unmount();
    expect(useAddProducts.getState().picked).toEqual({});
  });

  it("replaces Prices placeholder with the old flow if opened directly while switch is off", async () => {
    (api.getSettings as jest.Mock).mockResolvedValue({ addProducts: { enabled: false } });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ category: "marketing_collateral" });

    const view = await render(<AddProductsPricesPlaceholder />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/shop/add"));

    await view.unmount();
  });
});
