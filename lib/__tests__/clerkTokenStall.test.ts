import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

import * as api from "@/lib/api";
import { clerkTokenProvider, type ClerkGetToken } from "@/lib/clerk";
import { loadBoard } from "@/lib/listingsApi";

/**
 * Clerk's session token cache as @clerk/clerk-js 6.29 (`clerk.native.js`)
 * runs it: a mint is cached as its pending promise, a cached read awaits it,
 * only a rejection evicts it, and `skipCache` mints again and replaces the
 * entry. On Android a token request lost on the wire never settles.
 */
function clerkLikeGetToken(fapi: () => Promise<string>): ClerkGetToken & { mints: () => number } {
  let entry: Promise<string> | null = null;
  let mints = 0;
  const getToken = (async (options?: { skipCache?: boolean }) => {
    if (!options?.skipCache && entry) return entry;
    mints += 1;
    const mint = fapi();
    entry = mint;
    mint.catch(() => {
      if (entry === mint) entry = null;
    });
    return mint;
  }) as ClerkGetToken & { mints: () => number };
  getToken.mints = () => mints;
  return getToken;
}

const answer = () =>
  ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ items: [] }) }) as unknown as Response;

afterEach(() => {
  jest.useRealTimers();
  api.setTokenProvider(null);
});

function setUp(fapi: () => Promise<string>) {
  jest.useFakeTimers();
  api.setToken(null);
  const getToken = clerkLikeGetToken(fapi);
  api.setTokenProvider(clerkTokenProvider(getToken));
  global.fetch = jest.fn(async () => answer()) as typeof fetch;
  return getToken;
}

it("a token request that never answers does not cut the shop off: the read and Try again both reach GRIDGO", async () => {
  let calls = 0;
  const getToken = setUp(() => (++calls === 1 ? new Promise<string>(() => {}) : Promise.resolve("jwt")));
  const first = loadBoard();
  await jest.advanceTimersByTimeAsync(20_000);
  const again = loadBoard();
  await jest.advanceTimersByTimeAsync(0);
  expect([(await first).status, (await again).status]).toEqual(["ok", "ok"]);
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(getToken.mints()).toBe(2);
});

it("leaves the working path as it was: a cached token, no mint, no timer left", async () => {
  const getToken = setUp(() => Promise.resolve("jwt"));
  await getToken();
  const read = loadBoard();
  await jest.advanceTimersByTimeAsync(0);
  expect((await read).status).toBe("ok");
  expect(getToken.mints()).toBe(1);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

/** Sign-up and apply installed Clerk's raw `getToken`, which had no deadline and stayed until restart. */
it("no screen or hook hands Clerk's raw getToken to the API", () => {
  const root = join(__dirname, "..", "..");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === "__tests__" || name === "node_modules") continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && /setTokenProvider\(\s*getToken\s*\)/.test(readFileSync(path, "utf8"))) {
        offenders.push(path.slice(root.length + 1));
      }
    }
  };
  for (const dir of ["app", "components", "hooks", "lib", "store"]) walk(join(root, dir));
  expect(offenders).toEqual([]);
});
