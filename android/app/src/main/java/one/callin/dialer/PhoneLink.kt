package one.callin.dialer

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService

class PhoneLink : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != "/callin/camp") return
        val id = String(event.data, Charsets.UTF_8).trim()
        if (!id.matches(Regex("^[0-9a-fA-F-]{36}$"))) return
        CallinRuntime.selectCamp(id)
    }
}
