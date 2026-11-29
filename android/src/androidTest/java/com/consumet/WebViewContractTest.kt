package com.consumet

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.soloader.OpenSourceMergedSoMapping
import com.facebook.soloader.SoLoader
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Runs the Android WebView requests against a local HTTP server and checks the contract in
 * src/NativeConsumet.ts (NAT-1): ignored sub-resource failures, the final URL after a challenge
 * page, JSON read without the settle delay, and WEBVIEW_ERROR and TIMEOUT rejections.
 */
@RunWith(AndroidJUnit4::class)
class WebViewContractTest {
    companion object {
        // Nothing listens on port 1: connections are refused straight away.
        private const val REFUSED = "http://127.0.0.1:1/"
        private const val FAILING_IMAGE = "<img src=\"${REFUSED}missing.png\">"
        private const val JSON = "{\"marker\":\"json document\"}"

        // HttpRequestModule.CAPTURE_DELAY_MS, which HTML pages wait and JSON documents don't.
        private const val CAPTURE_DELAY_MS = 1500L

        @BeforeClass
        @JvmStatic
        fun loadReactNative() {
            // WritableNativeMap (the GET result) needs React Native's native libraries.
            SoLoader.init(ApplicationProvider.getApplicationContext<Context>(), OpenSourceMergedSoMapping)
        }
    }

    private val context: Context = ApplicationProvider.getApplicationContext()
    private lateinit var server: LocalHttpServer

    @Before
    fun setUp() {
        server = LocalHttpServer(
            mapOf(
                "/plain" to "<p id=\"marker\">plain page</p>$FAILING_IMAGE",
                // A stand-in for a Cloudflare challenge: its title, then the real page 2.5 s later.
                "/challenge" to "<script>document.title = 'Just a moment...';" +
                    "setTimeout(function() { location.replace('/plain'); }, 2500);</script>",
                "/unreadable" to "<script>Object.defineProperty(Element.prototype, 'outerHTML', " +
                    "{ get: function() { throw new Error('unreadable'); } });</script>",
            ),
            mapOf("/data" to ("application/json" to JSON)),
        )
        clearCookies()
    }

    @After
    fun tearDown() {
        server.close()
        clearCookies()
    }

    @Test
    fun failedMainDocumentRejectsWithWebViewError() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView(REFUSED, null, promise)

        promise.await(20)
        assertEquals("WEBVIEW_ERROR", promise.code)
    }

    @Test
    fun getRequestIgnoresFailedSubresource() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView(server.url("/plain"), null, promise)

        promise.await(20)
        assertNull(promise.message, promise.code)
        val result = promise.value as ReadableMap
        assertEquals("success", result.getString("status"))
        assertEquals(server.url("/plain"), result.getString("url"))
        assertTrue(result.getString("html")!!.contains("plain page"))
        // The promise settles once.
        Thread.sleep(2000)
        assertEquals(1, promise.settleCount)
    }

    @Test
    fun getRequestResolvesWithThePageAChallengeTurnsInto() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView(server.url("/challenge"), null, promise)

        promise.await(20)
        assertNull(promise.message, promise.code)
        val result = promise.value as ReadableMap
        assertEquals(server.url("/plain"), result.getString("url"))
        assertTrue(result.getString("html")!!.contains("plain page"))
    }

    @Test
    fun getRequestReadsAJsonDocumentWithoutTheSettleDelay() {
        // An HTML page first, which also warms the WebView up: it is read CAPTURE_DELAY_MS after
        // it finished loading.
        val htmlMs = timedGet(server.url("/plain")).second
        val (json, jsonMs) = timedGet(server.url("/data"))

        assertNull(json.message, json.code)
        val result = json.value as ReadableMap
        assertEquals(server.url("/data"), result.getString("url"))
        assertTrue(result.getString("html")!!.contains("json document"))
        assertTrue("JSON took ${jsonMs} ms, HTML ${htmlMs} ms", jsonMs < htmlMs - CAPTURE_DELAY_MS / 2)
    }

    @Test
    fun unreadablePageRejectsWithWebViewError() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView(server.url("/unreadable"), null, promise)

        promise.await(20)
        assertEquals("WEBVIEW_ERROR", promise.code)
        assertNull(promise.value)
    }

    // chrome://crash makes the WebView's renderer crash itself. Before Android 8 the renderer ran in
    // the app's process, so the crash would end the test run.
    @Test
    @SdkSuppress(minSdkVersion = Build.VERSION_CODES.O)
    fun deadRendererRejectsWithWebViewError() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView("chrome://crash", null, promise)

        promise.await(20)
        assertEquals("WEBVIEW_ERROR", promise.code)
    }

    @Test
    fun getRequestRejectsOnTimeout() {
        val promise = TestPromise()
        HttpRequestModule(context).makeGetRequestWithWebView(server.url("/hang"), null, promise)

        promise.await(WebViewTask.TIMEOUT_MS / 1000 + 15)
        assertEquals("TIMEOUT", promise.code)
        assertNull(promise.value)
    }

    /** A GET of [url] that has settled, and the milliseconds it took. */
    private fun timedGet(url: String): Pair<TestPromise, Long> {
        val promise = TestPromise()
        val start = System.nanoTime()
        HttpRequestModule(context).makeGetRequestWithWebView(url, null, promise)
        promise.await(20)
        return promise to (System.nanoTime() - start) / 1_000_000
    }

    private fun clearCookies() {
        val done = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            CookieManager.getInstance().removeAllCookies { done.countDown() }
        }
        assertTrue(done.await(10, TimeUnit.SECONDS))
    }
}
