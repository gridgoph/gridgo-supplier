package ph.gridgo.httpkeepalive

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import okhttp3.Cache
import java.io.File
import java.util.concurrent.TimeUnit

/** How often an open HTTP/2 connection is pinged; a missed pong drops it. */
const val PING_INTERVAL_SECONDS = 30L

/** How long opening a new connection may take. */
const val CONNECT_TIMEOUT_SECONDS = 15L

/**
 * The callers of `OkHttpClientProvider.createClient(context)`, the overload that
 * gives a client React Native's HTTP disk cache. Every other caller (Expo Image,
 * Fresco, worklets, `getOkHttpClient`) uses the overload without a cache.
 * `__tests__/httpKeepalive.test.ts` fails if a new caller appears.
 */
private val CACHED_CALLERS = listOf(
  "com.facebook.react.modules.network.NetworkingModule", // XHR: the live streams
  "expo.modules.fetch.ExpoFetchModule", // global fetch in SDK 57
)

/** React Native's own cache size and directory, as its context-taking builder sets them. */
private const val HTTP_CACHE_BYTES = 10L * 1024 * 1024
private const val HTTP_CACHE_DIR = "http-cache"

/**
 * React Native's OkHttp client has no ping and no timeouts. An HTTP/2
 * connection that dies without a FIN or RST therefore stays in the pool, and
 * every later request becomes a stream on it that never answers, until the
 * app restarts (gridgo-supplier#366). Cancelling a request resets only its
 * stream, so nothing in JavaScript can get past it.
 *
 * The factory adds only the ping and the connect timeout. Each client keeps
 * the cache it had: the provider calls this one factory for both overloads,
 * so the caller decides. The two networking clients share one `Cache` for
 * `http-cache` (OkHttp allows one owner per directory); every other client
 * stays uncached, so images with `cachePolicy="none"` are never stored.
 */
class HttpKeepalivePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          val cacheDir = application.applicationContext.cacheDir
          val httpCache by lazy { Cache(File(cacheDir, HTTP_CACHE_DIR), HTTP_CACHE_BYTES) }
          OkHttpClientProvider.setOkHttpClientFactory(
            OkHttpClientFactory {
              val builder = OkHttpClientProvider.createClientBuilder()
              if (calledByCachedClient()) builder.cache(httpCache)
              builder
                .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
                .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .build()
            },
          )
        }
      },
    )
}

private fun calledByCachedClient(): Boolean =
  Throwable().stackTrace.any { frame -> CACHED_CALLERS.any { frame.className.startsWith(it) } }
