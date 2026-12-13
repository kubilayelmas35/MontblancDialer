package one.callin.dialer

import android.webkit.JavascriptInterface

class CallinBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun setSession(json: String) {
        Store.saveSession(activity, json)
        activity.runOnUiThread { activity.ensureNotifPermission() }
        LiveNotifService.poke(activity)
    }

    @JavascriptInterface
    fun setPrefs(json: String) {
        Store.savePrefs(activity, json)
        activity.runOnUiThread { activity.ensureNotifPermission() }
        LiveNotifService.poke(activity)
    }

    @JavascriptInterface
    fun clearSession() {
        Store.clear(activity)
        LiveNotifService.stop(activity)
    }

    @JavascriptInterface
    fun testNotif() {
        val de = Store.session(activity)?.lang == "de"
        Notifier.test(activity, de)
    }

    @JavascriptInterface
    fun requestBattery() {
        activity.runOnUiThread { activity.askBattery() }
    }

    @JavascriptInterface
    fun openSystemSettings() {
        activity.runOnUiThread { Notifier.openSystemSettings(activity) }
    }

    @JavascriptInterface
    fun setCallRoute(inCall: Boolean, speaker: Boolean) {
        activity.runOnUiThread { activity.applyCallRoute(inCall, speaker) }
    }
}
