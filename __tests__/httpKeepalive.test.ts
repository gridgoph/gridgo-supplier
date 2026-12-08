import { execFileSync } from "child_process";
import { readdirSync, readFileSync, statSync } from "fs";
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

it("adds only a 30 s ping and a 15 s connect timeout, from the provider's own uncached builder", () => {
  const source = packageSource();
  expect(source).toMatch(/const val PING_INTERVAL_SECONDS = 30L/);
  expect(source).toMatch(/const val CONNECT_TIMEOUT_SECONDS = 15L/);
  // createClientBuilder() is the stock base: cookie jar, no timeouts, no cache.
  expect(source).toMatch(/val builder = OkHttpClientProvider\.createClientBuilder\(\)\n/);
  expect(source).not.toMatch(/createClientBuilder\(appContext|createClientBuilder\(application|createClientBuilder\(context/);
  expect(source).toMatch(/\.pingInterval\(PING_INTERVAL_SECONDS, TimeUnit\.SECONDS\)\s*\.connectTimeout\(CONNECT_TIMEOUT_SECONDS, TimeUnit\.SECONDS\)/);
  // A read timeout would cut the live streams between their 25 s heartbeats if set too low; this fault does not need one.
  expect(source).not.toMatch(/readTimeout/);
});

/**
 * Every Android source shipped in this build that asks the provider for a
 * client with React Native's HTTP disk cache, `createClient(<context>)`.
 */
function cachedClientCallers(): string[] {
  const callers: string[] = [];
  const walk = (dir: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(dir, name);
      if (name === "test" || name === "androidTest" || name === "build") continue;
      const stat = statSync(path, { throwIfNoEntry: false });
      if (stat?.isDirectory()) walk(path);
      else if (/\.(kt|java)$/.test(name) && /OkHttpClientProvider\.createClient\(\s*[^)\s]/.test(readFileSync(path, "utf8"))) {
        callers.push(readFileSync(path, "utf8").match(/^package ([\w.]+)/m)?.[1] + "." + name.replace(/\.(kt|java)$/, ""));
      }
    }
  };
  const nodeModules = join(root, "node_modules");
  for (const entry of readdirSync(nodeModules)) {
    const scoped = entry.startsWith("@") ? readdirSync(join(nodeModules, entry)).map((name) => join(entry, name)) : [entry];
    for (const name of scoped) walk(join(nodeModules, name, "android"));
  }
  walk(join(nodeModules, "react-native", "ReactAndroid", "src", "main"));
  return [...new Set(callers)].sort();
}

it("keeps the HTTP cache on exactly the clients that had it, and only those", () => {
  const source = packageSource();
  const listed = [...source.matchAll(/^\s*"([\w.]+)", \/\/ /gm)].map((match) => match[1]).sort();
  expect(listed).toEqual(["com.facebook.react.modules.network.NetworkingModule", "expo.modules.fetch.ExpoFetchModule"]);
  // If a dependency starts asking for a cached client, decide here whether it keeps its cache.
  expect(cachedClientCallers()).toEqual(listed);
  // One Cache object for the directory, given only to those callers.
  expect(source.match(/Cache\(File\(/g)).toHaveLength(1);
  expect(source).toMatch(/if \(calledByCachedClient\(\)\) builder\.cache\(httpCache\)/);
  expect(source).toMatch(/val httpCache by lazy \{ Cache\(File\(cacheDir, HTTP_CACHE_DIR\), HTTP_CACHE_BYTES\) \}/);
  expect(source).toMatch(/HTTP_CACHE_BYTES = 10L \* 1024 \* 1024/);
  expect(source).toMatch(/HTTP_CACHE_DIR = "http-cache"/);
});
