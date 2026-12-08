import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * gridgo-supplier#366: React Native's OkHttp client has no ping, so a silently
 * dead HTTP/2 connection kept every request from leaving the phone until a
 * restart. `modules/gridgo-http-keepalive` fixes that only if autolinking puts
 * its package in the generated ExpoModulesPackageList. This asks autolinking
 * the same question Gradle asks during the release build.
 */
const root = join(__dirname, "..");
const packageSource = () =>
  readFileSync(
    join(root, "modules/gridgo-http-keepalive/android/src/main/java/ph/gridgo/httpkeepalive/HttpKeepalivePackage.kt"),
    "utf8",
  );

type Resolved = { modules: { packageName: string; projects?: { packages?: string[] }[] }[] };

it("autolinking registers the keep-alive package for the Android build", () => {
  const output = execFileSync(
    process.execPath,
    [join(root, "node_modules/expo-modules-autolinking/bin/expo-modules-autolinking.js"), "resolve", "-p", "android", "-j"],
    { cwd: root, encoding: "utf8" },
  );
  const resolved = JSON.parse(output) as Resolved;
  const keepalive = resolved.modules.find((module) => module.packageName === "gridgo-http-keepalive");
  const packages = keepalive?.projects?.flatMap((project) => project.packages ?? []) ?? [];
  expect(packages).toEqual(["ph.gridgo.httpkeepalive.HttpKeepalivePackage"]);
});

it("sets the factory at app start, before React Native builds a client", () => {
  const source = packageSource();
  expect(source).toMatch(/import expo\.modules\.core\.interfaces\.Package\b/);
  expect(source).toMatch(/class HttpKeepalivePackage : Package/);
  expect(source).toMatch(/override fun onCreate\(application: Application\)[\s\S]*OkHttpClientProvider\.setOkHttpClientFactory/);
});

it("keeps the provider's own client (cookies, cache) and adds a 30 s ping and a 15 s connect timeout", () => {
  const source = packageSource();
  expect(source).toMatch(/const val PING_INTERVAL_SECONDS = 30L/);
  expect(source).toMatch(/const val CONNECT_TIMEOUT_SECONDS = 15L/);
  expect(source).toMatch(/OkHttpClientProvider\.createClientBuilder\(appContext\)\s*\.pingInterval\(PING_INTERVAL_SECONDS, TimeUnit\.SECONDS\)\s*\.connectTimeout\(CONNECT_TIMEOUT_SECONDS, TimeUnit\.SECONDS\)/);
  // A read timeout would cut the live streams between their 25 s heartbeats if set too low; this fault does not need one.
  expect(source).not.toMatch(/readTimeout/);
});
