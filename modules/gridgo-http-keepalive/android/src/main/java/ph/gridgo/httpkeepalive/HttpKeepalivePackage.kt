package ph.gridgo.httpkeepalive

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.util.concurrent.TimeUnit

/** How often an open HTTP/2 connection is pinged; a missed pong drops it. */
const val PING_INTERVAL_SECONDS = 30L

/** How long opening a new connection may take. */
const val CONNECT_TIMEOUT_SECONDS = 15L

/**
 * React Native's OkHttp client has no ping and no timeouts. An HTTP/2
 * connection that dies without a FIN or RST therefore stays in the pool, and
 * every later request becomes a stream on it that never answers, until the
 * app restarts (gridgo-supplier#366). Cancelling a request resets only its
 * stream, so nothing in JavaScript can get past it.
 *
 * Set before React Native creates a client, this factory covers both clients
 * the app uses: React Native's networking module (XHR, the live streams) and
 * expo/fetch (`fetch`). The provider's own builder keeps the cookie jar and
 * the HTTP cache.
 */
class HttpKeepalivePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          val appContext = application.applicationContext
          OkHttpClientProvider.setOkHttpClientFactory(
            OkHttpClientFactory {
              OkHttpClientProvider.createClientBuilder(appContext)
                .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
                .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .build()
            },
          )
        }
      },
    )
}
