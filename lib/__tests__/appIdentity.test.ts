import Constants from "expo-constants";
import * as native from "expo-application";
import { Platform } from "react-native";
import { appHeaders, requiresUpdate, supplierBuild } from "@/lib/appIdentity";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    executionEnvironment: "standalone",
    expoConfig: { version: "9.9.9", android: { versionCode: 9999 } },
  },
  ExecutionEnvironment: { StoreClient: "storeClient" },
}));
jest.mock("expo-application", () => ({
  __esModule: true,
  nativeBuildVersion: "141",
  nativeApplicationVersion: "1.0.3",
}));

const original = Platform.OS;
afterEach(() => {
  Object.assign(Platform, { OS: original });
  Object.assign(Constants, { executionEnvironment: "standalone" });
  Object.assign(native, { nativeBuildVersion: "141" });
});

it("uses the installed binary on both platforms even when the manifest is newer", () => {
  const grant = { enabled: true as const, minimumBuilds: { android: 142, ios: 140 } };
  Object.assign(Platform, { OS: "android" });
  expect(appHeaders()).toEqual({ "X-GRIDGO-App": "supplier/1.0.3+141" });
  expect(requiresUpdate(grant)).toBe(true);
  Object.assign(Platform, { OS: "ios" });
  expect(appHeaders()).toEqual({ "X-GRIDGO-App": "supplier-ios/1.0.3+141" });
  expect(requiresUpdate(grant)).toBe(false);
});

it("never treats the Expo Go host, web or a malformed build as an installed shop version", () => {
  Object.assign(Constants, { executionEnvironment: "storeClient" });
  expect(supplierBuild()).toBeNull();
  Object.assign(Constants, { executionEnvironment: "standalone" });
  Object.assign(Platform, { OS: "web" });
  expect(supplierBuild()).toBeNull();
  Object.assign(Platform, { OS: "android" });
  for (const nativeBuildVersion of [null, "0", "1.2", "1e3", "9007199254740993"]) {
    Object.assign(native, { nativeBuildVersion });
    expect(supplierBuild()).toBeNull();
  }
});
