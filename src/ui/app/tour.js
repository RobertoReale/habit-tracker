  /* ================= GUIDED TOUR ================= */

  /** Over the real screens, with sample data: everything can be tried and nothing touches the real days. */
  var TOUR = [
    { tab: 'today', target: '.habit-card', title: 'Your habits',
      text: 'Tap a box once for ✓, twice for ✗, three times to clear it. Tap a name to choose from a list. Try it: these days are invented.' },
    { tab: 'today', target: '[data-id="hab_junk"]', around: '.habit-row', title: 'Things to avoid',
      text: 'Here the good answer is ✗, in green, and one tap is enough. Under the name you see how many days you have gone without.' },
    { tab: 'today', target: '.mood-card', title: 'Mood and sleep',
      text: 'One tap for how you feel, one for how long you slept. Below there is room for symptoms and a note, only when you need them.' },
    { tab: 'month', target: '.grid-scroll-shell', title: 'The whole month',
      text: 'Every day in one table, with sleep and mood at the bottom. Tap a box to fill in or correct a past day.' },
    { tab: 'stats', target: '.stats-head', title: 'What goes with your better days',
      text: 'The charts start after a few days. “Impacts” compares the days with and without each habit.' },
    { tab: 'list', target: '#list-habits', title: 'Your list',
      text: 'Add, rename or hide items whenever you like, or turn on details (names, options, or a short question) in Edit. Backup, sync and this tour are in Settings (⚙).' }
  ];

  function isFirstRun() {
    return !prefs.setupDone;
  }

  function startTour(step) {
    clearUndoHistory();
    state.picker = null;
    state.welcome = false;
    state.tour = { step: 0 };
    state.selectedDate = state.today;
    state.weekAnchorDate = state.today;
    state.gridMonthYM = Analytics.addDays(state.today, -6).slice(0, 7); // in the first days of a month, the one before
    state.gridBlockFilter = 'all';
    state.statsSubtab = 'overview';
    state.statsPeriod = '30d';
    reloadFrom(state.demo ? adapter.getCachedBootstrap() : adapter.startDemo(state.today));
    showTourStep(step || 0);
  }

  function showTourStep(step) {
    state.tour.step = step;
    prefs.tourStep = step; // a page opened again goes on from here
    adapter.savePrefs(prefs);
    state.activeTab = TOUR[step].tab;
    render();
    var title = document.getElementById('tour-title');
    if (title) title.focus({ preventScroll: true });
    showTourTarget();
  }

  /** In the middle of what the card leaves free, or from its top when it is taller. */
  function showTourTarget() {
    var target = document.querySelector('.tour-target');
    var card = document.querySelector('.tour-card');
    window.scrollTo(0, 0);
    if (!target || !card) return;
    var top = document.querySelector('.app-header').getBoundingClientRect().bottom + 12;
    var box = target.getBoundingClientRect();
    var isBeside = card.getBoundingClientRect().left > box.right;
    var room = (isBeside ? window.innerHeight : card.getBoundingClientRect().top) - 12 - top;
    if (box.bottom <= top + room) return;
    window.scrollTo(0, box.top - top - Math.max(0, (room - box.height) / 2));
  }

  /** `isBack`: from the first step, to the welcome screen. */
  function endTour(isBack) {
    prefs.toured = !isBack;
    adapter.savePrefs(prefs);
    state.gridMonthYM = state.today.slice(0, 7);
    state.gridBlockFilter = 'habits';
    state.activeTab = 'today';
    leaveDemo();
    window.scrollTo(0, 0);
  }

  /** After every redraw: the card, and the frame around what it talks about. */
  function updateTour() {
    var box = document.getElementById('tour-root');
    document.body.classList.toggle('touring', Boolean(state.tour));
    if (!state.tour) {
      box.innerHTML = '';
      return;
    }
    var n = state.tour.step;
    var step = TOUR[n];
    var target = state.activeTab === step.tab ? document.querySelector('#app-root ' + step.target) : null;
    if (target && step.around) target = target.closest(step.around);
    if (target) target.classList.add('tour-target');
    var html = '<section class="tour-card" aria-label="' + tr('Guided tour') + '"><div class="tour-top"><span>' + tr('{n} of {total}', { n: n + 1, total: TOUR.length }) + '</span>' +
      (n < TOUR.length - 1 ? '<button type="button" class="btn btn-sm" data-action="tour-end">' + (isFirstRun() ? tr('Skip') : tr('Close')) + '</button>' : '') + '</div>' +
      '<h2 id="tour-title" tabindex="-1">' + tr(step.title) + '</h2><p>' + tr(step.text) +
      (phone && step.target === '.mood-card' ? ' ' + tr('With a watch or band the sleep fills in by itself: turn it on in Settings (⚙).') : '') + '</p>' +
      '<div class="tour-foot">' + (n > 0 ? '<button type="button" class="btn" data-action="tour-step" data-delta="-1">' + tr('Back') + '</button>' : '') +
      (n < TOUR.length - 1
        ? '<button type="button" class="btn btn-solid" data-action="tour-step" data-delta="1">' + tr('Next') + '</button>'
        : '<button type="button" class="btn btn-solid" data-action="tour-end">' + (isFirstRun() ? tr('Choose my items') : tr('Finish')) + '</button>') +
      '</div></section>';
    if (state.tour.html === html && box.firstChild) return; // whoever is on its buttons stays there
    state.tour.html = html;
    box.innerHTML = html;
  }
