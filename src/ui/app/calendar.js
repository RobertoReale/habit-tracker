  /* ================= A REMINDER WHERE THERE IS NO APP ================= */

  /** A page cannot ring when it is closed. The calendar of the phone or of the computer can, with an event for each day. */
  function calendarEvent() {
    // There the page on the Home Screen and the one in Safari have separate days: a link would open the empty one.
    var isOnHome = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return {
      date: Analytics.formatYMD(new Date()),
      time: calendarTime(),
      title: tr('Habit Tracker: how did it go today?'),
      text: isOnHome ? tr('Open Habit Tracker from the Home Screen.') : root.TRACKER_PAGE,
      link: isOnHome ? '' : root.TRACKER_PAGE,
      stamp: new Date().toISOString()
    };
  }

  function calendarTime() {
    return /^\d\d:\d\d$/.test(prefs.calendarTime || '') ? prefs.calendarTime : '21:00';
  }

  function renderCalendarReminder() {
    return settingsCard(tr('Reminder'),
      '<div class="card-subtitle">' + tr('This page cannot ring when it is closed, but your calendar can: it adds an event every day, with nothing about you in it.') + '</div>' +
      '<label class="setting-row"><strong>' + tr('Time') + '</strong>' +
      '<input type="time" class="text-input" id="pref-calendar-time" value="' + calendarTime() + '" /></label>' +
      '<div class="toolbar-group">' +
      '<button type="button" class="btn" data-action="calendar-file">' + tr('File for the calendar') + '</button>' +
      '<button type="button" class="btn" data-action="calendar-google">' + tr('Google Calendar') + '</button>' +
      '</div>' +
      '<div class="card-subtitle">' + tr('Open the file to add the event: it works with the calendar of the iPhone, of the Mac and Outlook. It rings also on the days you have already logged. To change the time or stop it, delete the event from the calendar.') + '</div>');
  }

  function addToCalendar(isGoogle) {
    if (isGoogle) window.open(Exports.googleCalendarUrl(calendarEvent()), '_blank', 'noopener');
    else downloadFile('habit-tracker-reminder.ics', Exports.toCalendar(calendarEvent()), 'text/calendar');
  }
