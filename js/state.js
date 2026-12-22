// ─────────────────────────────────────────────
// STATE — tüm global değişkenler
// ─────────────────────────────────────────────
let currentUser     = null;
let currentLang     = 'tr';
let currentTheme    = 'light';
let currentPalette  = 'blue';
let campaigns       = [];
let currentCampId   = null;
let uploadFile      = null;

let _ncDragData = null;
let _ncDragIdx  = null;
let _ncFields   = [];

let uploadParsedRows = [];
let uploadHeaders    = [];
let uploadHeaderLabels = [];

// Telnyx / WebRTC
let telnyxReady  = false;
let micGranted   = false;
let activeCallId = null;
let amdResult    = null;
let _telnyxClient = null;
let _telnyxCall   = null;
let callStart     = null;

// Takvim
let takvimView = window.matchMedia?.('(max-width: 720px)').matches ? 'day' : 'week';
let takvimDate = new Date();
let takvimCampId = null;
let takvimSlots = [];
let takvimAppts = [];
let takvimClosedDays = {};
let _bookingSlot = null;

// WV
let wvList = [];
let wvTab  = 'all';
let wvEditId = null;
let wvReminderTimer = null;

// QC
let qcList     = [];
let qcTab      = 'qc_bekleniyor';
let qcDetailId = null;

// Firmalar
let firmEditId = null;
let userEditId = null;

// Audio
let _currentAudio    = null;
let _currentAudioBtn = null;

// Gamification
let _dailyGoal          = 5;
let _dailyAppointments  = 0;
let _confettiShown      = false;

// Google / TomTom
let _googleApiKey = '';
let _mapInstance  = null;

// Auto-dial / Pre-call
let _autoDial    = true;

// Super admin firma seçici
let _allFirms       = [];
let _selectedFirmId = null;
let _baseUser       = null;
let _impersonation  = null;

// Mesai saatleri
let _mesaiFirmId       = null;  // super admin'in mesai için seçtiği firma
let _mesaiFirmSettings = null;  // o firmanın settings JSONB'si (admin_can_edit_mesai vb.)

// Arama kısıtlamaları (isCallAllowed için — firmadan yüklenir)
let _callHours        = null;   // {weekday_start,weekday_end,sat_allowed,sat_start,sat_end,sun_allowed,holiday_check}
let _callHoursFirmId  = null;   // super admin'in call-hours için seçtiği firma

// Import
let _iaRows    = [];
let _iaHeaders = [];

// Places
let _placesDebounce  = null;
let _placesDropdown  = null;

// Precall
let _precallStream   = null;
let _precallAnalyser = null;
let _precallMeter    = null;
let _precallOk       = false;
let _precallDone     = false;

// Dialer state
let dialerStatus    = 'offline'; // offline|ready|calling|on_call|wrapping|break
let _breakStartedAt = null;      // Date.now() when entering break
let _breakCode      = null;      // aux / mola türü (modalden)
let _breakCardTick  = null;      // setInterval id — boş kartta süre
let _hangupUiTick   = null;      // Kapat / Sonuçlandır etiketi (hat düştüyse)
let _outboundDialPending = false; // MB_CALL sonrası Telnyx henüz ringing vermeden
let _outboundAnswered = false;    // Karşı taraf açtıysa true
let _outboundWaitGen = 0;         // Bekleme animasyonunu iptal etmek için
let _dialNextLock = false;
let _voicemailAutoLogged = false;
let _hopper = [];                 // aynı anda çalan / müzikte bekleyen bacaklar
let _liveCallId = null;           // temsilciye bağlı bacak
let _hopperSkip = new Map();      // kısa süre tekrar aranmasın
let _mbWaveId = 0;                // Durdur / dalga iptali — geç gelen SIP accepted yok sayılır
let _poolPlan = null;             // hazır × hız hesabı
let _poolSyncing = false;
let _poolTimer = null;
let _mbDialTrace = [];            // son ~80 hopper/sonuç olayı (debug)
window.MB_DIAL_DEBUG = window.MB_DIAL_DEBUG !== false; // konsola yaz (kapatmak için false)

function mbDialTrace(event, detail) {
  const row = {
    t: new Date().toISOString().slice(11, 23),
    e: String(event || ''),
    d: detail || null,
    st: typeof dialerStatus !== 'undefined' ? dialerStatus : '',
    live: typeof _liveCallId !== 'undefined' ? _liveCallId : null,
    hop: typeof _hopper !== 'undefined' && Array.isArray(_hopper)
      ? _hopper.map((r) => ({
          id: String(r.id || '').slice(0, 8),
          ph: r.phase,
          c: r.contact ? `${r.contact.first_name || ''} ${r.contact.last_name || ''}`.trim().slice(0, 24) : '',
          cid: r.contact?.id ? String(r.contact.id).slice(0, 8) : '',
        }))
      : [],
    cur: typeof currentContact !== 'undefined' && currentContact
      ? `${currentContact.first_name || ''} ${currentContact.last_name || ''}`.trim().slice(0, 24)
      : '',
  };
  _mbDialTrace.push(row);
  if (_mbDialTrace.length > 80) _mbDialTrace.shift();
  if (window.MB_DIAL_DEBUG && typeof console !== 'undefined' && console.debug) {
    try { console.debug('[MB-DIAL]', row.e, row); } catch (_) {}
  }
  return row;
}
window.mbDialTraceDump = function mbDialTraceDump() {
  const copy = _mbDialTrace.slice();
  try { console.log('[MB-DIAL dump]', copy); } catch (_) {}
  return copy;
};
// Mikrofon çekmecesi (ses göstergesi / hat girişi)
let _micDrawerStream = null;
let _micDrawerInputCtx = null;
let _micDrawerRemoteCtx = null;
let _micDrawerInputGain = null;
let _micDrawerInAn = null;
let _micDrawerOutAn = null;
let _micDrawerRaf = null;
let _micDrawerMonitoring = false;
let _micForcedMute = false;
let _micThresholdForcedMute = false;
let _micGateStream = null;
let _micGateOwnsStream = false;
let _micGateCanClose = false;
let _micGateStartedAt = 0;
let _micGateSawLevel = false;
let _micGateCtx = null;
let _micGateAnalyser = null;
let _micGateRaf = null;
let _micGateLevelPct = 0;
let _micGateOpenUntilMs = 0;
let currentContact  = null;
let currentCallLog  = null;
let callTimerInt    = null;
let callSeconds     = 0;
let selectedCampId  = null;
let isMuted         = false;
let isOnHold        = false;
let selectedOutcome = null;

// Toast timer
let toastT;

// Fake / test call
let _fakeCallTimer  = null;
let _fakeCallActive = false;
let _testMode       = false;
let _inboundSimActive = false;
let _inboundSimTimer  = null;

// Firma dialer ayarları (gelen arama vb.) — cache
window._firmDialerSettings = window._firmDialerSettings || null;

// Multi-campaign dialing
let _activeCampIds  = [];  // agent'ın aktif seçtiği kampanya ID'leri

// Field settings
let _fsFields = [];
let _fsCampId = null;

// Takvim context menu
let _ctxSlot = null;
let _ctxAppt = null;

// Drag
let _dragSlot    = null;
let _dragGhost   = null;
let _dragOrigCell = null;

// ACW
let _acwTimer = null;

// Ticker
let _tickerInterval = null;

// Hotkeys
let _hotkeysEnabled = true;

// Camp field config (legacy)
let campFieldConfig = null;
