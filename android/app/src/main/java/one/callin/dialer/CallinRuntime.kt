package one.callin.dialer

import android.webkit.WebView
import java.lang.ref.WeakReference

object CallinRuntime {
    private var web: WeakReference<WebView>? = null

    fun attach(view: WebView) {
        web = WeakReference(view)
    }

    fun detach(view: WebView) {
        if (web?.get() == view) web = null
    }

    fun selectCamp(id: String) {
        val view = web?.get() ?: return
        val safe = id.filter { it.isLetterOrDigit() || it == '-' }
        if (safe.length < 32) return
        view.post {
            view.evaluateJavascript(
                "try{if(typeof mbWatchSelectCamp==='function')mbWatchSelectCamp('$safe')}catch(e){}",
                null,
            )
        }
    }
}
