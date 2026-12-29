(function (root) {
  'use strict';

  function mood(value, label, rgb) {
    return {
      value: value,
      label: label,
      color: 'var(--mood-' + value + ')',
      bg: 'rgba(' + rgb + ', 0.16)',
      border: 'rgba(' + rgb + ', 0.45)'
    };
  }

  var MOOD_LEVELS = [
    mood(5, 'Great', '45, 212, 191'),
    mood(4, 'Good', '74, 222, 128'),
    mood(3, 'Okay', '96, 165, 250'),
    mood(2, 'Bad', '251, 146, 60'),
    mood(1, 'Awful', '248, 113, 113')
  ];

  var MOOD_BY_VALUE = {};
  MOOD_LEVELS.forEach(function (m) { MOOD_BY_VALUE[m.value] = m; });

  var SCALE_0_3_LABELS = {
    negative: ['No', 'Mild', 'Medium', 'Strong'],
    positive: ['No', 'Low', 'Good', 'Excellent']
  };

  /** Groups the items of each block are split into, in display order. */
  var GROUPS = {
    habits: [
      { key: 'health', label: 'Health' },
      { key: 'productivity', label: 'Productivity' },
      { key: 'social', label: 'Social & leisure' },
      { key: 'home', label: 'Home' }
    ],
    symptoms: [],
    metrics: []
  };

  var TIMES_OF_DAY = [
    { key: 'morning', label: 'Morning' },
    { key: 'afternoon', label: 'Afternoon' },
    { key: 'evening', label: 'Evening' },
    { key: 'night', label: 'Night' }
  ];

  function item(id, name, block, group, order, weeklyGoal) {
    return {
      item_id: id,
      name: name,
      block: block,
      group: group,
      input_type: { habits: 'boolean', symptoms: 'scale_0_3', metrics: 'number' }[block],
      active: true,
      order: order,
      weekly_goal: weeklyGoal || '',
      polarity: block === 'habits' ? 'positive' : 'negative',
      parent_id: '',
      created_at: '',
      archived_at: '',
      daily_goal: '',
      paused: '',
      detail_mode: '',
      detail_prompt: ''
    };
  }

  /** A habit whose good answer is "not done". */
  function avoid(id, name, order) {
    return Object.assign(item(id, name, 'habits', 'health', order), { polarity: 'negative' });
  }

  /*
   * Default items. Ids are stable and names can be changed freely; met_screen (screen time) is
   * stored with the day instead of the log.
   * For a list of your own use personal/items.json (ignored by git), not this file.
   */
  var DEFAULT_CONFIG_ITEMS = [
    item('hab_exercise', 'Exercise', 'habits', 'health', 1, 3),
    item('hab_water', 'Drink water', 'habits', 'health', 2),
    item('hab_food', 'Eat healthy', 'habits', 'health', 3),
    item('hab_walk', 'Go for a walk', 'habits', 'health', 4),
    item('hab_read', 'Read', 'habits', 'productivity', 5),
    item('hab_work', 'Focused work', 'habits', 'productivity', 6),
    item('hab_friends', 'See friends', 'habits', 'social', 7),
    item('hab_clean', 'Clean', 'habits', 'home', 8),
    item('sym_headache', 'Headache', 'symptoms', '', 1),
    item('sym_fatigue', 'Fatigue', 'symptoms', '', 2),
    item('sym_back', 'Back pain', 'symptoms', '', 3),
    item('met_screen', 'Screen time', 'metrics', '', 1)
  ];

  /** Ready-made short lists to start from. The first one is already on. */
  var STARTER_SETS = [
    { key: 'basics', label: 'The basics', ids: ['hab_exercise', 'hab_walk', 'hab_water', 'hab_read'] },
    { key: 'calm', label: 'Sleep and calm', ids: ['hab_bedtime', 'hab_meditate', 'hab_journal', 'sym_stress'] },
    { key: 'focus', label: 'Study and work', ids: ['hab_plan', 'hab_work', 'hab_language'] },
    { key: 'life', label: 'Home and people', ids: ['hab_clean', 'hab_cook', 'hab_friends', 'hab_family'] },
    { key: 'less', label: 'Things to avoid', ids: ['hab_junk', 'hab_bedphone', 'hab_smoke'] },
    { key: 'body', label: 'How my body feels', ids: ['sym_headache', 'sym_fatigue', 'sym_back', 'sym_stomach'] }
  ];

  /** More suggestions, offered in the item picker but off. */
  var SUGGESTED_ITEMS = [
    item('hab_bedtime', 'Early bedtime', 'habits', 'health', 101),
    item('hab_meditate', 'Meditate', 'habits', 'health', 102),
    item('hab_vitamins', 'Vitamins', 'habits', 'health', 103),
    item('hab_stretch', 'Stretch', 'habits', 'health', 104),
    item('hab_language', 'Practice a language', 'habits', 'productivity', 105),
    item('hab_journal', 'Journal', 'habits', 'productivity', 106),
    item('hab_plan', 'Plan the day', 'habits', 'productivity', 107),
    item('hab_family', 'Family time', 'habits', 'social', 108),
    item('hab_movies', 'Movies & TV', 'habits', 'social', 109),
    item('hab_gaming', 'Gaming', 'habits', 'social', 110),
    item('hab_music', 'Play music', 'habits', 'social', 111),
    item('hab_cook', 'Cook', 'habits', 'home', 112),
    item('hab_laundry', 'Laundry', 'habits', 'home', 113),
    item('hab_shopping', 'Shopping', 'habits', 'home', 114),
    avoid('hab_junk', 'Junk food', 115),
    avoid('hab_bedphone', 'Phone in bed', 116),
    avoid('hab_smoke', 'Smoking', 117),
    avoid('hab_alcohol', 'Alcohol', 118),
    avoid('hab_impulse', 'Impulse buys', 119),
    item('sym_stomach', 'Stomach ache', 'symptoms', '', 101),
    item('sym_allergy', 'Allergy', 'symptoms', '', 102),
    item('sym_cold', 'Cold', 'symptoms', '', 103),
    item('sym_stress', 'Stress', 'symptoms', '', 104),
    item('met_coffee', 'Coffees', 'metrics', '', 101),
    Object.assign(item('met_steps', 'Steps (thousands)', 'metrics', '', 102), { polarity: 'positive' }), // more is better
    item('met_heart', 'Resting heart rate', 'metrics', '', 103)
  ];

  var INITIAL_CONFIG_ITEMS =
    Array.isArray(root.TRACKER_CUSTOM_CONFIG) && root.TRACKER_CUSTOM_CONFIG.length > 0
      ? root.TRACKER_CUSTOM_CONFIG
      : DEFAULT_CONFIG_ITEMS;

  function cloneInitialConfigItems() {
    return INITIAL_CONFIG_ITEMS.map(function (v) {
      return Object.assign({}, v);
    });
  }

  /** An item as it comes, hidden, or null for one added by the user. */
  function itemOf(id) {
    var found = INITIAL_CONFIG_ITEMS.concat(DEFAULT_CONFIG_ITEMS, SUGGESTED_ITEMS).filter(function (v) { return v.item_id === id; })[0];
    return found ? Object.assign({}, found, { active: false }) : null;
  }

  function nameOf(id) {
    var found = itemOf(id);
    return found ? found.name : '';
  }

  /** Everything that can be picked: the items in `base` plus the suggestions it lacks; `isPublic` leaves out a list of your own. */
  function withSuggestions(base, isPublic) {
    var out = base.map(function (v) { return Object.assign({}, v); });
    var known = {};
    out.forEach(function (v) {
      known[v.item_id] = true;
      known[v.name.toLowerCase()] = true;
    });
    // By id and by name, so a renamed or hand-written item does not show up twice.
    (isPublic ? [] : INITIAL_CONFIG_ITEMS).concat(DEFAULT_CONFIG_ITEMS, SUGGESTED_ITEMS).forEach(function (v) {
      if (known[v.item_id] || known[v.name.toLowerCase()]) return;
      if (v.parent_id && !known[v.parent_id]) return;
      known[v.item_id] = true;
      known[v.name.toLowerCase()] = true;
      out.push(Object.assign({}, v, { active: false }));
    });
    return out;
  }

  /** This file also runs without the page, where there is no dictionary. */
  function translate(text) {
    return root.TrackerI18n ? root.TrackerI18n.tr(text) : text;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function parseYMDLocal(str) {
    var parts = String(str || '').split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }

  function formatYMDLocal(date) {
    return (
      date.getFullYear() +
      '-' +
      pad2(date.getMonth() + 1) +
      '-' +
      pad2(date.getDate())
    );
  }

  function addDaysLocal(ymd, delta) {
    var dt = parseYMDLocal(ymd);
    if (!dt) return ymd;
    dt.setDate(dt.getDate() + delta);
    return formatYMDLocal(dt);
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      var t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The sample days: how often each habit is done, how much it lifts the mood, and what may be noted that day.
  var DEMO_HABITS = {
    hab_exercise: { chance: 0.45, lift: 0.6, notes: ['Good workout, quiet evening.', 'Tired at first, better after the gym.'] },
    hab_water: { chance: 0.8, lift: 0.05 },
    hab_food: { chance: 0.65, lift: 0.1 },
    hab_walk: { chance: 0.6, lift: 0.3, notes: ['Long walk in the park.', 'Walked home instead of taking the bus.'] },
    hab_read: { chance: 0.6, lift: 0.1, notes: ['Finished a chapter.', 'Started a new book.'] },
    hab_work: { chance: 0.85, weekend: 0.1, lift: 0, notes: ['Busy day at work.', 'Got a lot done this morning.'] },
    hab_friends: { chance: 0.15, weekend: 0.65, lift: 0.4, notes: ['Dinner with friends.', 'Coffee with an old friend.'] },
    hab_clean: { chance: 0.15, weekend: 0.6, lift: 0 }
  };
  var DEMO_TIMES = { sym_headache: 'afternoon', sym_fatigue: 'morning', sym_back: 'evening' };

  /**
   * Generates a believable demo dataset (30 days by default). Sleep, a walk and exercise go with better days and fewer
   * symptoms. It always uses the default items, never a list of your own: the demo is what you show to others.
   */
  function generateDemoDataset(anchorDateStr, days) {
    var totalDays = typeof days === 'number' && days > 0 ? days : 30;
    var anchor = anchorDateStr || formatYMDLocal(new Date());
    // Chosen so that, whatever day of the week it is, the links that look clear are true: those written in DEMO_HABITS.
    var rand = mulberry32(20286309);
    var updatedAt = new Date().toISOString();
    var dailyCore = [];
    var dailyLog = [];
    var notesUsed = {};
    // A number that usually comes from a watch, to show its chart.
    var heart = SUGGESTED_ITEMS.filter(function (v) { return v.item_id === 'met_heart'; })[0];
    // Something to avoid, with its own dice so that the rest of the sample stays the one chosen above.
    var junk = SUGGESTED_ITEMS.filter(function (v) { return v.item_id === 'hab_junk'; })[0];
    var dice = mulberry32(7);
    var items = DEFAULT_CONFIG_ITEMS.concat([heart, junk]).map(function (v) {
      return Object.assign({}, v, v.item_id === 'met_screen' ? { daily_goal: 2 } : {});
    });

    for (var idx = 0; idx < totalDays; idx++) {
      var ymd = addDaysLocal(anchor, idx - totalDays + 1);
      var weekday = parseYMDLocal(ymd).getDay();
      var isWeekend = weekday === 0 || weekday === 6;
      var isLast = idx === totalDays - 1;
      var goodStretch = idx >= totalDays - 6 && !isLast;
      var sleep = goodStretch ? 7.5 + rand() : idx % 7 === 2 ? 5.25 + rand() * 0.6 : 6.25 + rand() * 2;
      sleep = Math.round(sleep * 4) / 4;

      var log = {};
      var lift = 0;
      Object.keys(DEMO_HABITS).forEach(function (id) {
        var h = DEMO_HABITS[id];
        var chance = isWeekend && h.weekend !== undefined ? h.weekend : h.chance;
        var done = rand() < chance + (sleep >= 7 ? 0.05 : -0.05);
        if (done) lift += h.lift;
        log[id] = done ? 1 : isLast ? 0 : -1; // today is not over: what is not done is still empty
      });

      var score = 2.5 + (sleep >= 7.5 ? 0.9 : sleep >= 6.5 ? 0.4 : -0.6) + lift + (rand() - 0.5) * 0.9;
      if (goodStretch) score = Math.max(score, 4);
      var moodToday = Math.max(1, Math.min(5, Math.round(score)));
      var screen = Math.round((0.75 + rand() * 1.5 + (sleep < 6.5 ? 1 : 0) - (log.hab_walk > 0 ? 0.25 : 0)) * 4) / 4;

      var risk = {
        sym_headache: (sleep < 6.5 ? 0.5 : 0.08) + (screen > 2 ? 0.2 : 0) - (log.hab_walk > 0 ? 0.08 : 0),
        sym_fatigue: (sleep < 6.5 ? 0.65 : 0.12) - (log.hab_exercise > 0 ? 0.1 : 0),
        sym_back: log.hab_exercise > 0 || log.hab_walk > 0 ? 0.06 : 0.4
      };
      var times = [];
      Object.keys(risk).forEach(function (id) {
        var isThere = rand() < risk[id] - lift * 0.08;
        var strength = 1 + Math.floor(rand() * (sleep < 6.5 ? 3 : 2));
        var time = rand() < 0.7 ? DEMO_TIMES[id] : TIMES_OF_DAY[Math.floor(rand() * 3)].key;
        if (!isThere) return;
        log[id] = strength;
        times.push(id + '=' + time);
      });
      log.met_heart = Math.round(65 - (sleep - 7) * 2 - (log.hab_exercise > 0 ? 2 : 0) + rand() * 4);
      log.hab_junk = isLast ? 0 : dice() < (goodStretch ? 0 : moodToday <= 2 ? 0.6 : 0.15) ? 1 : -1;

      // Every few days a note, about something done that day and not the same twice until they are over.
      var note = '';
      if (idx % 4 === 0 && !isLast) {
        var possible = [];
        Object.keys(DEMO_HABITS).forEach(function (id) { if (log[id] > 0) possible = possible.concat(DEMO_HABITS[id].notes || []); });
        possible.sort(function (a, b) { return (notesUsed[a] || 0) - (notesUsed[b] || 0); });
        note = possible[0] || '';
        notesUsed[note] = idx + 1;
      }

      dailyCore.push({
        date: ymd,
        mood: moodToday,
        sleep_hours: sleep,
        sleep_source: 'manual',
        screen_hours: screen,
        note: translate(note),
        no_symptoms_confirmed: times.length === 0,
        symptom_time: times.join(' '),
        symptom_context: times.length > 0 && idx % 2 === 0 ? translate(sleep < 6.5 ? 'Short night' : log.hab_work > 0 ? 'Long day at the desk' : 'Skipped lunch') : '',
        updated_at: updatedAt
      });
      Object.keys(log).forEach(function (id) {
        if (log[id] !== 0) dailyLog.push({ date: ymd, item_id: id, value: log[id], updated_at: updatedAt });
      });
    }

    return { configItems: items.map(function (v) { return Object.assign(v, { active: true }); }), dailyCore: dailyCore, dailyLog: dailyLog };
  }

  var TrackerSeed = {
    MOOD_LEVELS: MOOD_LEVELS,
    MOOD_BY_VALUE: MOOD_BY_VALUE,
    SCALE_0_3_LABELS: SCALE_0_3_LABELS,
    GROUPS: GROUPS,
    // With a list of your own (personal/items.json) the items are already chosen.
    STARTER_SETS: INITIAL_CONFIG_ITEMS === DEFAULT_CONFIG_ITEMS ? STARTER_SETS : null,
    itemOf: itemOf,
    nameOf: nameOf,
    withSuggestions: withSuggestions,
    TIMES_OF_DAY: TIMES_OF_DAY,
    INITIAL_CONFIG_ITEMS: INITIAL_CONFIG_ITEMS,
    cloneInitialConfigItems: cloneInitialConfigItems,
    generateDemoDataset: generateDemoDataset
  };

  /** From now on this is the initial list: one prepared before, which came with the settings of the user. */
  TrackerSeed.useList = function (list) {
    INITIAL_CONFIG_ITEMS = list;
    TrackerSeed.INITIAL_CONFIG_ITEMS = list;
    TrackerSeed.STARTER_SETS = null;
  };

  root.TrackerSeed = TrackerSeed;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrackerSeed;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
