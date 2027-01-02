package io.github.habittracker;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;

/** Which day it is for the user: after midnight still the one before, until the hour chosen in the page. As dayOf() there. */
final class Days {
    /** Until the page says another one. */
    static final int END = 3;

    private Days() {}

    static int hour(int chosen) {
        return chosen >= 0 && chosen <= 6 ? chosen : END;
    }

    static LocalDate of(LocalDateTime now, int end) {
        return now.minusHours(end).toLocalDate();
    }

    /** When the next day begins. */
    static LocalDateTime next(LocalDateTime now, int end) {
        return of(now, end).plusDays(1).atTime(end, 0);
    }

    /** The date of the reminder that is ringing now. One set just before midnight may arrive just after it. */
    static LocalDate rang(LocalDateTime now, LocalTime time) {
        LocalDate date = now.toLocalDate();
        return now.isBefore(date.atTime(time).minusMinutes(5)) ? date.minusDays(1) : date;
    }

    /** The day a reminder asks about: set at half past midnight, it is about the day that is ending. */
    static LocalDate asked(LocalDate rang, LocalTime time, int end) {
        return time.getHour() < end ? rang.minusDays(1) : rang;
    }

    /**
     * Whether the question about yesterday should have come today and did not, because the phone was off.
     *
     * @param shown   the last date it came, or "" if it never did: then nothing was missed
     * @param evening the time of the reminder of today, or null. Once that has come, yesterday is not brought up any more
     */
    static boolean missedYesterday(LocalDateTime now, LocalTime time, String shown, LocalTime evening) {
        LocalTime clock = now.toLocalTime();
        if (shown.isEmpty() || shown.equals(now.toLocalDate().toString()) || clock.isBefore(time)) return false;
        return evening == null || evening.isBefore(time) || clock.isBefore(evening);
    }
}
