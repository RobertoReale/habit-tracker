  var Seed = root.TrackerSeed;
  var Analytics = root.TrackerAnalytics;
  var Auto = root.TrackerAuto;
  var Charts = root.TrackerCharts;
  var StorageApi = root.TrackerStorage;
  var Exports = root.TrackerExport;
  var Exporter = root.TrackerExporter;
  var I18n = root.TrackerI18n;
  var tr = I18n.tr;
  var trn = I18n.trn;

  /** The Android app, when the page runs inside it: it keeps the data, the reminder and the values of the phone. */
  var phone = root.TrackerApp || null;
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var deviceLanguages = navigator.languages;

  var adapter = StorageApi.createStorageAdapter();
  var prefs = adapter.loadPrefs();
  var cloud = null; // the sync with Google Drive, where it can work: see startCloud

  var state = {
    mode: adapter.isGas ? 'gas' : 'local',
    demo: false,
    noteQuery: '',
    itemQuery: '',
    loading: true,
    loadError: '',
    today: Analytics.todayYMD(),
    activeTab: 'today',
    selectedDate: Analytics.todayYMD(),
    weekAnchorDate: Analytics.todayYMD(),
    gridMonthYM: Analytics.todayYMD().slice(0, 7),
    yearView: Number(Analytics.todayYMD().slice(0, 4)),
    gridBlockFilter: 'habits',
    gridShowHidden: false,
    gridShowDetails: false,
    expanded: {},
    statsMoreOpen: false,
    focusSymptomId: '',
    detailsItemId: '',
    detailsSort: 'recency',
    detailsScope: 'all',
    detailsQuery: '',
    quickDetailFor: '',
    listOpenId: '',
    detailFor: '',
    autoEdit: {},
    statsSubtab: 'overview',
    statsPeriod: '30d',
    statsIncludeHidden: false,
    moodChartMode: 'line',
    highlightId: '',
    oftenMood: 4,
    impactFactorCat: 'all',
    impactOutcome: 'mood',
    impactLag: 0,
    reportWeekMonday: Analytics.getWeekMonday(Analytics.todayYMD()),
    weekPicked: false,
    symptomsExpandedOverride: {},

    hiddenSectionOpen: false,
    diaryWhat: 'social',
    configItems: [],
    dailyCore: [],
    dailyLog: [],
    coreMap: {},
    logMap: {},
    detailMap: {},
    modalItem: null,
    scalePick: null,
    numberPick: null,
    cellEdit: null,
    itemMenu: '',
    pausing: '',
    pausePreset: null,
    restoring: null,
    resetting: false,
    exporting: null,
    exportChoices: null,
    locking: null,
    feedback: null,
    promptDialog: null,
    pulseRating: 0,
    pulseMessage: '',
    pulseBusy: false,
    pulseError: '',
    pulseSent: false,
    undo: null,
    undoStack: [],
    redoStack: [],
    undoToast: null,
    restoredFlash: null,
    remindAt: '21:00',
    checking: false,
    checkedAt: 0,
    readAt: 0,
    picker: null,
    welcome: false,
    tour: null,
    phoneStep: false,
    previousTab: 'today',
    syncStatus: 'saved',
    syncError: ''
  };

  var FIRST_DAY = '2000-01-01'; // the earliest that can be chosen: before it there are only typing mistakes

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function rebuildMaps() {
    var built = Analytics.buildMaps(state.dailyCore, state.dailyLog, state.configItems);
    state.coreMap = built.coreMap;
    state.logMap = built.logMap;
    state.detailMap = built.detailMap;
  }

  /** `theme`: dark, light, or auto to follow the device. */
  function applyTheme(theme) {
    prefs.theme = ['dark', 'light'].indexOf(theme) === -1 ? 'auto' : theme;
    if (phone && phone.theme) phone.theme(prefs.theme); // its own screens follow
    var info = phone ? phoneInfo() : {};
    var isDark = typeof info.dark === 'boolean' ? info.dark : darkQuery.matches;
    var shown = prefs.theme === 'auto' ? (isDark ? 'dark' : 'light') : prefs.theme;
    document.documentElement.setAttribute('data-theme', shown);
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', shown === 'light' ? '#f3f5f9' : '#1b202b');
    if (phone) phone.look(shown);
  }

  /** In the Android app the language is the one Android keeps for the app: it can also be changed from the phone's settings. */
  function readPhoneLanguage() {
    var info = phone ? phoneInfo() : {};
    if (!info.languages) return;
    deviceLanguages = info.languages;
    prefs.language = info.language ? I18n.pick('', [info.language]) : '';
    // Changed in the settings of the phone, or in those of the app: the other devices follow.
    if (prefs.language || shared().language) share('language', prefs.language || 'auto');
    if (info.reminder) share('reminder', (info.reminder.on ? 'on ' : 'off ') + info.reminder.time);
    if (info.yesterday) share('yesterday', (info.yesterday.on ? 'on ' : 'off ') + info.yesterday.time);
  }
