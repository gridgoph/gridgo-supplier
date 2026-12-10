jest.mock("standard-navigation", () => ({}), { virtual: true });

import { Pressable, Text, View } from "react-native";
import { Stack, Tabs, router, useNavigation, type Href } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";

import { returnToCatalogues } from "@/lib/shopReturn";
import { useTour } from "@/store/tour";

type NavRoute = {
  name: string;
  state?: { index?: number; routes?: readonly NavRoute[] };
};

function rootStackState(state: NavRoute | { routes?: readonly NavRoute[] } | undefined): { routes?: readonly NavRoute[] } | undefined {
  const routes = state && "routes" in state ? state.routes : undefined;
  if (routes?.length === 1 && routes[0]?.name === "__root" && routes[0].state) {
    return routes[0].state;
  }
  return state && "routes" in state ? state : undefined;
}

function rootRouteNames(state: NavRoute | { routes?: readonly NavRoute[] } | undefined): string[] {
  return (rootStackState(state)?.routes ?? []).map((route) => route.name);
}

function focusedTabName(state: { routes?: readonly NavRoute[] } | undefined): string | null {
  const tabs = rootStackState(state)?.routes?.find((route) => route.name === "(tabs)");
  const nested = tabs?.state;
  if (!nested?.routes?.length) return null;
  const idx = nested.index ?? 0;
  return nested.routes[idx]?.name ?? null;
}

function buildTestRoutes() {
  function RootLayout() {
    return (
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "GRIDGO" }} />
        <Stack.Screen name="account" options={{ title: "My shop" }} />
        <Stack.Screen name="catalogues" options={{ title: "Products" }} />
        <Stack.Screen name="shop" options={{ headerShown: false, title: "Listings" }} />
      </Stack>
    );
  }

  function TabsLayout() {
    return (
      <Tabs initialRouteName="home">
        <Tabs.Screen name="home" options={{ title: "Jobs" }} />
        <Tabs.Screen name="team" options={{ title: "Team" }} />
      </Tabs>
    );
  }

  function HomeTab() {
    return (
      <View>
        <Text>Home tab</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/shop/new")}>
          <Text>Home add custom</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/catalogues")}>
          <Text>Home open products</Text>
        </Pressable>
      </View>
    );
  }

  function TeamTab() {
    return (
      <View>
        <Text>Team tab</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/account")}>
          <Text>Open My shop</Text>
        </Pressable>
      </View>
    );
  }

  function AccountStub() {
    return (
      <View>
        <Text>My shop screen</Text>
        <Pressable accessibilityRole="button" onPress={() => router.dismissTo("/(tabs)/team" as Href)}>
          <Text>Team row</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            useTour.getState().replay("u_owner");
            router.dismissTo("/(tabs)/home");
          }}
        >
          <Text>Replay the tour</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/catalogues")}>
          <Text>See all products</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/shop/add")}>
          <Text>Rail add product</Text>
        </Pressable>
      </View>
    );
  }

  function CataloguesStub() {
    return (
      <View>
        <Text>Products screen</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/shop/add")}>
          <Text>Add a listing</Text>
        </Pressable>
      </View>
    );
  }

  function ShopLayout() {
    return (
      <Stack>
        <Stack.Screen name="add" options={{ title: "Add a product" }} />
        <Stack.Screen name="new" options={{ title: "Custom product" }} />
      </Stack>
    );
  }

  function ShopAddStub() {
    const navigation = useNavigation();
    return (
      <View>
        <Text>Shop add screen</Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/shop/new")}>
          <Text>Make a custom product</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => returnToCatalogues(navigation)}>
          <Text>Done</Text>
        </Pressable>
      </View>
    );
  }

  function ShopNewStub() {
    const navigation = useNavigation();
    return (
      <View>
        <Text>Shop new screen</Text>
        <Pressable accessibilityRole="button" onPress={() => returnToCatalogues(navigation)}>
          <Text>Finish listing</Text>
        </Pressable>
      </View>
    );
  }

  return {
    _layout: RootLayout,
    "(tabs)/_layout": TabsLayout,
    "(tabs)/home": HomeTab,
    "(tabs)/team": TeamTab,
    account: AccountStub,
    catalogues: CataloguesStub,
    "shop/_layout": ShopLayout,
    "shop/add": ShopAddStub,
    "shop/new": ShopNewStub,
  };
}

describe("real router stack invariants for My shop, Team, Replay tour, and Products", () => {
  beforeEach(() => {
    useTour.setState({ hydrated: true, progress: { u_owner: { status: "done" } } });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("returns cleanly from My shop to Team via the Team row with no duplicate (tabs) shell", async () => {
    const view = renderRouter(buildTestRoutes(), { initialUrl: "/(tabs)/team" });
    await view;

    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)"]);
    expect(focusedTabName(view.getRouterState())).toBe("team");

    await fireEvent.press(screen.getByText("Open My shop"));
    expect(view.getPathname()).toBe("/account");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account"]);

    await fireEvent.press(screen.getByText("Team row"));
    expect(view.getPathname()).toBe("/team");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)"]);
    expect(focusedTabName(view.getRouterState())).toBe("team");

    await (await view).unmount();
  });

  it("unwinds Replay the tour to the single real tab shell with Home focused and tour active", async () => {
    const view = renderRouter(buildTestRoutes(), { initialUrl: "/(tabs)/team" });
    await view;

    await fireEvent.press(screen.getByText("Open My shop"));
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account"]);

    await fireEvent.press(screen.getByText("Replay the tour"));
    expect(view.getPathname()).toBe("/home");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)"]);
    expect(focusedTabName(view.getRouterState())).toBe("home");
    expect(useTour.getState().progress.u_owner).toEqual({ status: "active", step: 0 });

    await (await view).unmount();
  });

  it("unwinds finishing shop/add and shop/new back to the existing Products screen when Products is already on the stack", async () => {
    const view = renderRouter(buildTestRoutes(), { initialUrl: "/(tabs)/team" });
    await view;

    // Team -> My shop -> Products -> Add -> Done
    await fireEvent.press(screen.getByText("Open My shop"));
    await fireEvent.press(screen.getByText("See all products"));
    await fireEvent.press(screen.getByText("Add a listing"));
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account", "catalogues", "shop"]);

    await fireEvent.press(screen.getByText("Done"));
    expect(view.getPathname()).toBe("/catalogues");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account", "catalogues"]);

    // Products -> Add -> Make custom -> Finish listing
    await fireEvent.press(screen.getByText("Add a listing"));
    await fireEvent.press(screen.getByText("Make a custom product"));
    await fireEvent.press(screen.getByText("Finish listing"));
    expect(view.getPathname()).toBe("/catalogues");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account", "catalogues"]);

    // Back goes cleanly to My shop, then Team — never a duplicate Products or reopened Add.
    await act(async () => {
      router.back();
    });
    expect(view.getPathname()).toBe("/account");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)", "account"]);

    await act(async () => {
      router.back();
    });
    expect(view.getPathname()).toBe("/team");
    expect(rootRouteNames(view.getRouterState())).toEqual(["(tabs)"]);

    await (await view).unmount();
  });

  it("replaces shop with Products when finishing a listing opened without Products on the stack (Home and My shop rail)", async () => {
    // Path A: Home -> shop/new -> Finish listing
    const fromHome = renderRouter(buildTestRoutes(), { initialUrl: "/(tabs)/home" });
    await fromHome;

    await fireEvent.press(screen.getByText("Home add custom"));
    expect(rootRouteNames(fromHome.getRouterState())).toEqual(["(tabs)", "shop"]);

    await fireEvent.press(screen.getByText("Finish listing"));
    expect(fromHome.getPathname()).toBe("/catalogues");
    expect(rootRouteNames(fromHome.getRouterState())).toEqual(["(tabs)", "catalogues"]);

    await act(async () => {
      router.back();
    });
    expect(fromHome.getPathname()).toBe("/home");
    expect(rootRouteNames(fromHome.getRouterState())).toEqual(["(tabs)"]);
    await (await fromHome).unmount();

    // Path B: Team -> My shop -> ProductRail + Add (shop/add) -> Done
    const fromRail = renderRouter(buildTestRoutes(), { initialUrl: "/(tabs)/team" });
    await fromRail;

    await fireEvent.press(screen.getByText("Open My shop"));
    await fireEvent.press(screen.getByText("Rail add product"));
    expect(rootRouteNames(fromRail.getRouterState())).toEqual(["(tabs)", "account", "shop"]);

    await fireEvent.press(screen.getByText("Done"));
    expect(fromRail.getPathname()).toBe("/catalogues");
    expect(rootRouteNames(fromRail.getRouterState())).toEqual(["(tabs)", "account", "catalogues"]);

    await act(async () => {
      router.back();
    });
    expect(fromRail.getPathname()).toBe("/account");
    expect(rootRouteNames(fromRail.getRouterState())).toEqual(["(tabs)", "account"]);
    await (await fromRail).unmount();
  });
});
