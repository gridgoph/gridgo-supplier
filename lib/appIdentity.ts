import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";

import { installedBuild } from "@/lib/appUpdate";

export type SupplierBuild = { platform: "android" | "ios"; version: string; build: number };
export type DesignPreview = { enabled: true; minimumBuilds: Record<SupplierBuild["platform"], number> };

export function supplierBuild(): SupplierBuild | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  const version = Constants.expoConfig?.version?.trim() ?? "";
  if (Platform.OS === "android") {
    const android = installedBuild({
      versionCode: Constants.expoConfig?.android?.versionCode,
      versionName: version,
      dev: __DEV__,
      expoGo: false,
      releaseBuild: !__DEV__,
      forceVersionCode: process.env.EXPO_PUBLIC_UPDATE_CHECK_FORCE_VERSION_CODE,
    });
    return android && Number.isSafeInteger(android.versionCode) && /^\d+\.\d+\.\d+$/.test(android.versionName)
      ? { platform: "android", version: android.versionName, build: android.versionCode }
      : null;
  }
  if (Platform.OS !== "ios" || __DEV__ || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const number = Constants.platform?.ios?.buildNumber?.trim() ?? "";
  const build = Number(number);
  return /^\d+$/.test(number) && Number.isSafeInteger(build) && build > 0
    ? { platform: "ios", version, build }
    : null;
}

export function appHeaders(identity = supplierBuild()): Record<string, string> {
  if (!identity) return {};
  const app = identity.platform === "ios" ? "supplier-ios" : "supplier";
  return { "X-GRIDGO-App": `${app}/${identity.version}+${identity.build}` };
}

export function requiresUpdate(preview: DesignPreview | null, identity = supplierBuild()): boolean {
  if (!preview || !identity) return false;
  return identity.build < preview.minimumBuilds[identity.platform];
}
