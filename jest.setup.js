// Reanimated ships its own Jest harness. Without this, useAnimatedStyle and
// useSharedValue throw when the worklet runtime is absent. Worklets' jest
// resolver (package.json jest.resolver) must load the web implementation —
// RN's preset prefers .native.ts, which crashes loadUnpackers with no native
// runtime.
require("react-native-reanimated").setUpTests();

// AsyncStorage has no native module under Jest — use the package mock.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

// Tests model an installed build, not Expo Go. jest-expo reports Expo Go by
// default, which would make pushSupported() false everywhere and skip the
// native module entirely; hooks/__tests__/pushRuntime.test.ts overrides this
// per case to prove the Expo Go guard itself.
jest.mock("expo", () => ({
  ...jest.requireActual("expo"),
  isRunningInExpoGo: () => false,
}));

// Screens read the top inset to pad native headers. Outside a real provider
// the hook has no context, so it answers zero insets instead of throwing.
jest.mock("react-native-safe-area-context", () => {
  const React = require("react");
  const actual = jest.requireActual("react-native-safe-area-context");
  return {
    ...actual,
    useSafeAreaInsets: () => {
      const insets = React.useContext(actual.SafeAreaInsetsContext);
      return insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    },
  };
});

// Push is FCM through a native module, so there is nothing to exercise in Jest:
// the module's own surface is mocked to inert, and every rule the app applies to
// it lives in lib/push.ts and is unit-tested there directly. Permission is
// reported undetermined, which is the state a fresh phone is in — so a screen
// rendering PushEnableCard renders the ask, and no test accidentally asserts
// against a granted phone it never granted.
jest.mock("expo-notifications", () => ({
  __esModule: true,
  // Expo's own numbers (`AndroidImportance` in expo-notifications).
  AndroidImportance: { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
  setNotificationHandler: jest.fn(),
  setNotificationCategoryAsync: jest.fn(async () => undefined),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  getNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({
    status: "undetermined",
    granted: false,
    canAskAgain: true,
  })),
  requestPermissionsAsync: jest.fn(async () => ({
    status: "undetermined",
    granted: false,
    canAskAgain: true,
  })),
  getDevicePushTokenAsync: jest.fn(async () => ({ type: "android", data: "test-fcm-token" })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
}));

// iPhone push asks Firebase for its token (lib/firebaseMessaging.ios.ts, which
// Jest resolves because the preset runs as iOS). No configured Firebase app is
// the default: a build without GoogleService-Info.plist, where push falls back
// to expo-notifications. Tests of the Firebase path mock it themselves.
jest.mock("@react-native-firebase/app", () => ({ getApps: jest.fn(() => []) }));

// Sign in with Apple (components/AppleSignInButton.ios.tsx). Apple's system
// button is native, so it is a labelled Pressable here, and Clerk's flow
// answers "closed the sheet" unless a test says otherwise.
jest.mock("expo-apple-authentication", () => {
  const React = require("react");
  const { Pressable, Text } = require("react-native");
  const AppleAuthenticationButton = ({ onPress }) =>
    React.createElement(
      Pressable,
      { accessibilityRole: "button", accessibilityLabel: "Continue with Apple", onPress },
      React.createElement(Text, null, "Continue with Apple"),
    );
  return {
    __esModule: true,
    AppleAuthenticationButton,
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
  };
});
jest.mock("@clerk/expo/apple", () => ({
  useSignInWithApple: () => ({
    startAppleAuthenticationFlow: jest.fn(async () => ({ createdSessionId: null })),
  }),
}));

// The keyboard controller is native on both platforms; its own mock provides
// the components and animated values so form screens can render under Jest.
jest.mock("react-native-keyboard-controller", () =>
  require("react-native-keyboard-controller/jest"),
);

// Expo installs `fetch` lazily, on first read, through a getter that also
// requires expo-modules-core. A state update that lands after a test file has
// finished (a store settling a permission read, say) makes React look at the
// global for the first time, the install logs a warning into a console Jest
// has already frozen, and the whole run exits 1 with every test green. Reading
// it once here installs it while the Expo globals still exist.
void globalThis.fetch;

// react-native-webview has no native module under Jest and throws at import.
// Screens that draw a map (the job's rider-on-the-way panel) get an inert view
// with the imperative handle MapFrame posts into; a test that needs more mocks
// it itself.
jest.mock("react-native-webview", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    WebView: React.forwardRef(function TestWebView(props, ref) {
      React.useImperativeHandle(ref, () => ({ injectJavaScript: jest.fn() }));
      return React.createElement(View, props);
    }),
  };
});
