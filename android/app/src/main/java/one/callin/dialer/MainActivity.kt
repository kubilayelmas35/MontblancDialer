package one.callin.dialer

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import java.io.File

class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var shade: View
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraUri: Uri? = null
    private var pendingWeb: PermissionRequest? = null
    private var callLive = false
    private var callSpeaker = false
    private var media: MediaSession? = null
    private var stoppedAt = 0L
    private var unlocking = false
    private var pageLoaded = false
    private var pendingPage: String? = null
    private var pendingJump: Pair<String, String> = "" to ""

    private val files = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val cb = fileCallback
        fileCallback = null
        val shot = cameraUri
        cameraUri = null
        if (cb == null) return@registerForActivityResult
        val data = result.data
        val uris = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri)
        } else if (data?.data != null) {
            uris.add(data.data!!)
        } else if (result.resultCode == RESULT_OK && shot != null) {
            uris.add(shot)
        }
        if (result.resultCode == RESULT_OK && uris.isNotEmpty()) cb.onReceiveValue(uris.toTypedArray())
        else cb.onReceiveValue(null)
    }

    private val askNotif = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val req = pendingWeb
        pendingWeb = null
        if (req == null) return@registerForActivityResult
        if (granted) req.grant(req.resources) else req.deny()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        shade = View(this).apply {
            setBackgroundColor(Color.parseColor("#0B1220"))
            visibility = View.GONE
            isClickable = true
        }
        val frame = FrameLayout(this)
        frame.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        frame.addView(shade, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(frame)
        showStatusBar()
        // Katlanabilir/tablette görev çubuğu navigationBars'ta değil tappableElement'te gelir; dört kenar da sayılır.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val statusHidden = !insets.isVisible(WindowInsetsCompat.Type.statusBars())
            val status = if (statusHidden) 0 else insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.navigationBars() or WindowInsetsCompat.Type.tappableElement() or WindowInsetsCompat.Type.captionBar(),
            )
            view.setPadding(
                maxOf(bars.left, cut.left),
                maxOf(status, cut.top),
                maxOf(bars.right, cut.right),
                maxOf(bars.bottom, cut.bottom),
            )
            WindowInsetsCompat.CONSUMED
        }
        frame.setBackgroundColor(Color.parseColor("#0B1220"))
        Widgets.gate(this)
        val settings = web.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.setSupportZoom(false)
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.userAgentString = settings.userAgentString + " CallinApp/1.1"
        android.webkit.CookieManager.getInstance().setAcceptCookie(true)
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.addJavascriptInterface(CallinBridge(this), "CallinAndroid")
        CallinRuntime.attach(web)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val host = uri.host.orEmpty()
                if (host == "callin.one" || host.endsWith(".callin.one")) return false
                val scheme = uri.scheme.orEmpty()
                if (scheme == "http" || scheme == "https") {
                    if (request.isForMainFrame) {
                        openExternal(uri.toString())
                        return true
                    }
                    return false
                }
                openExternal(uri.toString())
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                pageLoaded = true
                pendingPage?.let { openPage(it) }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val wantsMic = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (wantsMic && !granted(Manifest.permission.RECORD_AUDIO)) {
                    pendingWeb?.deny()
                    pendingWeb = request
                    askMic.launch(Manifest.permission.RECORD_AUDIO)
                    return
                }
                request.grant(request.resources)
            }

            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
                callback?.invoke(origin, false, false)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = filePathCallback
                val accept = fileChooserParams?.acceptTypes?.joinToString(",").orEmpty()
                val wantsImage = accept.contains("image")
                val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = if (wantsImage && !accept.contains(",")) "image/*" else "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                val chooser = Intent.createChooser(pick, if (Store.lang(this@MainActivity) == "de") "Datei" else "Dosya")
                if (wantsImage) {
                    cameraIntent()?.let { chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(it)) }
                    if (fileChooserParams?.isCaptureEnabled == true) {
                        val direct = cameraIntent()
                        if (direct != null) {
                            files.launch(direct)
                            return true
                        }
                    }
                }
                files.launch(chooser)
                return true
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })
        if (savedInstanceState == null) web.loadUrl(HOME)
        else web.restoreState(savedInstanceState)
        takePage(intent)
        ensureNotifPermission()
        LiveNotifService.start(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        takePage(intent)
    }

    private fun takePage(intent: Intent?) {
        val page = intent?.getStringExtra(EXTRA_PAGE)?.takeIf { it.matches(Regex("[a-z]{2,20}")) } ?: return
        val camp = intent.getStringExtra(EXTRA_CAMP).orEmpty().filter { it.isLetterOrDigit() || it == '-' }.take(40)
        val day = intent.getStringExtra(EXTRA_DAY).orEmpty().takeIf { it.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) }.orEmpty()
        intent.removeExtra(EXTRA_PAGE)
        intent.removeExtra(EXTRA_CAMP)
        intent.removeExtra(EXTRA_DAY)
        pendingJump = camp to day
        if (pageLoaded) openPage(page) else pendingPage = page
    }

    // currentUser web'de üst düzey let'tir (window'da yok); oturum gelene kadar bekler, açılış sayfası üstüne yazmasın diye sonra gider.
    private fun openPage(page: String) {
        pendingPage = null
        val (camp, day) = pendingJump
        pendingJump = "" to ""
        val go = when (page) {
            "stall" -> "openStatsReport('stall')"
            "takvim" -> (if (camp.isNotBlank() || day.isNotBlank()) "window._mbTakvimJump={camp:'$camp',date:'$day'};" else "") +
                "(typeof openNavTakvim==='function'?openNavTakvim():navigate('takvim'))"
            else -> "navigate('$page')"
        }
        val js = "(function go(n){try{if(typeof navigate==='function'&&typeof currentUser!=='undefined'&&currentUser){" +
            "if(typeof mbUiStart==='function')mbUiStart._done=true;" +
            "setTimeout(function(){try{$go}catch(e){}},n?600:0);return}}catch(e){}" +
            "if(n<80)setTimeout(function(){go(n+1)},250)})(0)"
        web.evaluateJavascript(js, null)
    }

    private fun cameraIntent(): Intent? {
        return try {
            val dir = File(cacheDir, "shots").apply { mkdirs() }
            val file = File(dir, "shot-${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
            cameraUri = uri
            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: Exception) {
            null
        }
    }

    override fun onStart() {
        super.onStart()
        if (Store.bioLock(this) && (stoppedAt == 0L || SystemClock.elapsedRealtime() - stoppedAt > LOCK_AFTER_MS)) unlock()
    }

    override fun onStop() {
        stoppedAt = SystemClock.elapsedRealtime()
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        showStatusBar()
        routeAudio()
    }

    override fun onPause() {
        if (!callLive) routeAudio()
        super.onPause()
    }

    fun unlock() {
        if (unlocking) return
        val can = BiometricManager.from(this).canAuthenticate(AUTHS)
        if (can != BiometricManager.BIOMETRIC_SUCCESS) return
        unlocking = true
        shade.visibility = View.VISIBLE
        val de = Store.lang(this) == "de"
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                unlocking = false
                shade.visibility = View.GONE
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                unlocking = false
                finish()
            }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("callin.one")
                .setSubtitle(if (de) "Mit Fingerabdruck oder Gesicht entsperren" else "Parmak izi veya yüzle aç")
                .setAllowedAuthenticators(AUTHS)
                .build(),
        )
    }

    fun bioAvailable(): Boolean {
        return BiometricManager.from(this).canAuthenticate(AUTHS) == BiometricManager.BIOMETRIC_SUCCESS
    }

    fun applyCallRoute(inCall: Boolean, speaker: Boolean) {
        callLive = inCall
        callSpeaker = speaker
        routeAudio()
        headset(inCall)
    }

    // Görüşmedeyken Bluetooth/kablolu kulaklık düğmesi web tarafında kapatmaya gider.
    private fun headset(on: Boolean) {
        if (!on) {
            media?.isActive = false
            media?.release()
            media = null
            return
        }
        if (media != null) return
        media = MediaSession(this, "callin-call").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onMediaButtonEvent(mediaButtonIntent: Intent): Boolean {
                    val ev = if (Build.VERSION.SDK_INT >= 33) {
                        mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT)
                    }
                    if (ev?.action == KeyEvent.ACTION_UP && ev.keyCode in HEADSET_KEYS) {
                        pressHeadset()
                        return true
                    }
                    return super.onMediaButtonEvent(mediaButtonIntent)
                }
            })
            setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0, 1f).setActions(PlaybackState.ACTION_PLAY_PAUSE).build())
            isActive = true
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (callLive && event.keyCode in HEADSET_KEYS) {
            if (event.action == KeyEvent.ACTION_UP) pressHeadset()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun pressHeadset() {
        web.evaluateJavascript("try{window.mbHeadsetButton&&mbHeadsetButton()}catch(e){}", null)
    }

    fun keepScreenOn(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    fun buzz(pattern: String) {
        val vib = getSystemService(VIBRATOR_SERVICE) as? Vibrator ?: return
        val steps = try {
            val arr = JSONArray(pattern)
            LongArray(arr.length()) { arr.optLong(it).coerceIn(0, 1000) }
        } catch (_: Exception) {
            longArrayOf(pattern.toLongOrNull()?.coerceIn(0, 1000) ?: 40L)
        }
        if (steps.isEmpty()) return
        if (steps.size == 1) vib.vibrate(VibrationEffect.createOneShot(steps[0].coerceAtLeast(1), VibrationEffect.DEFAULT_AMPLITUDE))
        else vib.vibrate(VibrationEffect.createWaveform(longArrayOf(0L) + steps, -1))
    }

    fun openExternal(url: String) {
        try {
            val uri = Uri.parse(url)
            val scheme = uri.scheme.orEmpty()
            if (scheme == "javascript" || scheme == "file" || scheme == "content") return
            val intent = if (scheme == "intent") Intent.parseUri(url, Intent.URI_INTENT_SCHEME).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
                component = null
                selector = null
            } else Intent(Intent.ACTION_VIEW, uri)
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, url, Toast.LENGTH_SHORT).show()
        }
    }

    fun shareText(text: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        startActivity(Intent.createChooser(send, if (Store.lang(this) == "de") "Teilen" else "Paylaş"))
    }

    private fun routeAudio() {
        val am = getSystemService(AUDIO_SERVICE) as AudioManager
        if (!callLive) {
            am.mode = AudioManager.MODE_NORMAL
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = false
            if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice()
            return
        }
        am.mode = AudioManager.MODE_IN_COMMUNICATION
        if (Build.VERSION.SDK_INT >= 31) {
            val wired = am.availableCommunicationDevices.firstOrNull {
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    it.type == AudioDeviceInfo.TYPE_BLE_HEADSET || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
            }
            val type = if (callSpeaker) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            val device = if (!callSpeaker && wired != null) wired else am.availableCommunicationDevices.firstOrNull { it.type == type }
            if (device != null) am.setCommunicationDevice(device)
        } else {
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = callSpeaker
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) showStatusBar()
    }

    // Çentik payı zaten boş kalıyor; status bar o şeridi doldurur (koyu zemin, açık ikonlar).
    private fun showStatusBar() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.show(WindowInsetsCompat.Type.statusBars())
        controller.isAppearanceLightStatusBars = false
    }

    override fun onDestroy() {
        headset(false)
        if (::web.isInitialized) CallinRuntime.detach(web)
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    fun ensureNotifPermission() {
        if (Build.VERSION.SDK_INT < 33) return
        if (granted(Manifest.permission.POST_NOTIFICATIONS)) return
        if (!Store.prefs(this).any() && Store.session(this) == null) return
        askNotif.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun askBattery() {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "Pil kısıtı zaten kapalı", Toast.LENGTH_SHORT).show()
            return
        }
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
        startActivity(intent)
    }

    private fun granted(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    companion object {
        private const val HOME = "https://callin.one/"
        const val EXTRA_PAGE = "page"
        const val EXTRA_CAMP = "camp"
        const val EXTRA_DAY = "day"
        private const val LOCK_AFTER_MS = 60_000L
        private const val AUTHS = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        private val HEADSET_KEYS = setOf(
            KeyEvent.KEYCODE_HEADSETHOOK,
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            KeyEvent.KEYCODE_MEDIA_PLAY,
            KeyEvent.KEYCODE_MEDIA_PAUSE,
            KeyEvent.KEYCODE_ENDCALL,
        )
    }
}
