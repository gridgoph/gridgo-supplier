jest.mock("standard-navigation", () => ({}), { virtual: true });

import { Text } from "react-native";
import { Stack } from "expo-router";
import { renderRouter, screen } from "expo-router/testing-library";

function makeNestedGuardRoutes({ isDev, signedIn }: { isDev: boolean; signedIn: boolean }) {
  function RootLayout() {
    return (
      <Stack>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="home" />
          <Stack.Protected guard={isDev}>
            <Stack.Screen name="design-system" />
          </Stack.Protected>
        </Stack.Protected>
      </Stack>
    );
  }

  return {
    _layout: RootLayout,
    login: () => <Text>Login screen</Text>,
    home: () => <Text>Home screen</Text>,
    "design-system": () => <Text>Design system screen</Text>,
  };
}

function makeConditionalOmissionRoutes({ isDev, signedIn }: { isDev: boolean; signedIn: boolean }) {
  function RootLayout() {
    return (
      <Stack>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="home" />
          {isDev ? <Stack.Screen name="design-system" /> : null}
        </Stack.Protected>
      </Stack>
    );
  }

  return {
    _layout: RootLayout,
    login: () => <Text>Login screen</Text>,
    home: () => <Text>Home screen</Text>,
    "design-system": () => <Text>Design system screen</Text>,
  };
}

describe("design-system Stack.Protected guard", () => {
  it("opens in development when signed in", async () => {
    const view = renderRouter(makeNestedGuardRoutes({ isDev: true, signedIn: true }), {
      initialUrl: "/design-system",
    });
    await view;

    expect(view.getPathname()).toBe("/design-system");
    expect(screen.getByText("Design system screen")).toBeTruthy();

    await (await view).unmount();
  });

  it("does not open outside development when signed in", async () => {
    const view = renderRouter(makeNestedGuardRoutes({ isDev: false, signedIn: true }), {
      initialUrl: "/design-system",
    });
    await view;

    expect(view.getPathname()).not.toBe("/design-system");
    expect(screen.queryByText("Design system screen")).toBeNull();

    await (await view).unmount();
  });

  it("does not open outside development when signed out", async () => {
    const view = renderRouter(makeNestedGuardRoutes({ isDev: false, signedIn: false }), {
      initialUrl: "/design-system",
    });
    await view;

    expect(view.getPathname()).not.toBe("/design-system");
    expect(screen.queryByText("Design system screen")).toBeNull();

    await (await view).unmount();
  });

  it("shows that omitting Stack.Screen outside development leaks the route when signed out", async () => {
    const view = renderRouter(makeConditionalOmissionRoutes({ isDev: false, signedIn: false }), {
      initialUrl: "/design-system",
    });
    await view;

    // Expo Router auto-registers undeclared file routes outside Stack.Protected.
    expect(view.getPathname()).toBe("/design-system");
    expect(screen.getByText("Design system screen")).toBeTruthy();

    await (await view).unmount();
  });
});
