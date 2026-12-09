# GRIDGO HTTP keep-alive

An Android-only Expo package that gives React Native's OkHttp client an HTTP/2
ping (every 30 s) and a 15 s connect timeout. It has no JavaScript API.

**Why.** React Native's client has no ping and no timeouts. When the phone's
HTTP/2 connection to GRIDGO dies silently (no FIN, no RST), OkHttp keeps it in
its pool and puts every later request on it, so the app shows "Cannot reach
GRIDGO" until it is restarted, even though the network works
(gridgo-supplier#366). Cancelling a request in JavaScript resets only its
stream, not the connection. With a ping, OkHttp notices the missed pong,
drops the connection, and the next request opens a new one.

**How.** `HttpKeepalivePackage` is an `expo.modules.core.interfaces.Package`.
Expo autolinking finds it under `modules/` (a `*Package.kt` file that imports
that interface) and lists it in the generated `ExpoModulesPackageList`, so its
`ApplicationLifecycleListener` runs in `Application.onCreate`, before React
Native creates a client. `OkHttpClientProvider.setOkHttpClientFactory` then
covers both clients the app talks to GRIDGO with: React Native's networking
module (XHR, the live streams) and `expo/fetch` (the global `fetch` in SDK 57).

**Caches stay as they were.** React Native calls the one factory for both
`createClient(context)` (with its 10 MiB `http-cache`) and `createClient()`
(no cache), without saying which. The factory looks at its caller: the only
`createClient(context)` callers, `NetworkingModule` and `ExpoFetchModule`,
keep the cache and now share one `Cache` object for the directory (OkHttp
allows one owner per directory). Every other client (Expo Image, Fresco,
worklets, `getOkHttpClient`) stays uncached, so artwork shown with
`cachePolicy="none"` is never stored. The caller check reads class names,
which survive because release builds do not minify; turning minify on would
leave those two clients uncached, not break them. `__tests__/httpKeepalive.test.ts`
fails if another `createClient(context)` caller appears.

**Cost.** One PING frame each way per open connection every 30 s, about 39
bytes each way (measured on the emulator). For the two connections the app
held in that test, that is an estimate of about 19 KB an hour while they are
open; each further open connection adds its own. Battery use was not
measured. Idle pooled connections are still dropped after 5 minutes.

Native code: it ships only in a new APK, never in a JavaScript-only update.
`__tests__/httpKeepalive.test.ts` checks that autolinking registers it.
