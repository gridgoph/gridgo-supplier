import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";

export type SupplierBuild = { platform: "android" | "ios"; version: string; build: number };
export type DesignPreview = { enabled: true; minimumBuilds: Record<SupplierBuild["platform"], number> };

export function supplierBuild(): SupplierBuild | null {
  const platform = Platform.OS;
  if ((platform !== "android" && platform !== "ios") ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Constants.appOwnership === "expo") return null;
  try {
    // An over-the-air manifest can name a different build from the one on this phone.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const app = require("expo-application") as typeof import("expo-application");
    const number = app.nativeBuildVersion ?? "";
    const build = Number(number);
    const version = app.nativeApplicationVersion ?? "";
    return /^\d+$/.test(number) && Number.isSafeInteger(build) && build > 0 && /^\d+\.\d+\.\d+$/.test(version)
      ? { platform, version, build }
      : null;
  } catch {
    // Keep older clients that lack the native module usable.
    return null;
  }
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
