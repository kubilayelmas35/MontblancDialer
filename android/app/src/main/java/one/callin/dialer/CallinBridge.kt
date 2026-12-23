package one.callin.dialer

import android.webkit.JavascriptInterface

class CallinBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun setSession(json: String) {
        Store.saveSession(activity, json)
        Widgets.gate(activity)
        activity.runOnUiThread { activity.ensureNotifPermission() }
        LiveNotifService.poke(activity)
        Push.sync(activity)
    }

    @JavascriptInterface
    fun setPrefs(json: String) {
        val before = Store.prefs(activity).hub
        Store.savePrefs(activity, json)
        if (Store.prefs(activity).hub != before) Board.paintHub(activity)
        activity.runOnUiThread { activity.ensureNotifPermission() }
        LiveNotifService.poke(activity)
    }

    @JavascriptInterface
    fun clearSession() {
        Push.forget(activity)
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

    @JavascriptInterface
    fun openExternal(url: String) {
        activity.runOnUiThread { activity.openExternal(url) }
    }

    @JavascriptInterface
    fun shareText(text: String) {
        activity.runOnUiThread { activity.shareText(text.take(4000)) }
    }

    @JavascriptInterface
    fun keepScreenOn(on: Boolean) {
        activity.runOnUiThread { activity.keepScreenOn(on) }
    }

    @JavascriptInterface
    fun vibrate(pattern: String) {
        activity.runOnUiThread { activity.buzz(pattern) }
    }

    @JavascriptInterface
    fun bioAvailable(): Boolean = activity.bioAvailable()

    @JavascriptInterface
    fun bioLock(): Boolean = Store.bioLock(activity)

    @JavascriptInterface
    fun setBioLock(on: Boolean) {
        Store.setBioLock(activity, on && activity.bioAvailable())
    }
}
