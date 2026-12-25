package io.github.habittracker;

import android.content.Context;
import android.content.pm.PackageManager;
import android.health.connect.AggregateRecordsGroupedByPeriodResponse;
import android.health.connect.AggregateRecordsRequest;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.HealthPermissions;
import android.health.connect.LocalTimeRangeFilter;
import android.health.connect.ReadRecordsRequestUsingFilters;
import android.health.connect.ReadRecordsResponse;
import android.health.connect.TimeInstantRangeFilter;
import android.health.connect.datatypes.AggregationType;
import android.health.connect.datatypes.RestingHeartRateRecord;
import android.health.connect.datatypes.SleepSessionRecord;
import android.health.connect.datatypes.StepsRecord;
import android.os.OutcomeReceiver;
import android.util.Log;

import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

/** Reads Health Connect, which is part of Android. Call it off the main thread, with the app in front. */
final class HealthReader {
    private static final Executor DIRECT = Runnable::run;
    private static final int PAGE_SIZE = 1000;

    private HealthReader() {}

    static boolean allowed(Context context, String permission) {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    static Map<LocalDate, Double> nights(Context context, LocalDate from) {
        if (!allowed(context, HealthPermissions.READ_SLEEP)) return Collections.emptyMap();
        ReadRecordsRequestUsingFilters<SleepSessionRecord> request =
            new ReadRecordsRequestUsingFilters.Builder<>(SleepSessionRecord.class)
                .setTimeRangeFilter(new TimeInstantRangeFilter.Builder()
                    .setStartTime(from.minusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant())
                    .setEndTime(Instant.now()).build())
                .setPageSize(PAGE_SIZE).build();
        Reply<ReadRecordsResponse<SleepSessionRecord>> reply = new Reply<>();
        manager(context).readRecords(request, DIRECT, reply);
        ReadRecordsResponse<SleepSessionRecord> found = reply.await();
        if (found == null) return Collections.emptyMap();

        List<NightMath.Session> sessions = new ArrayList<>();
        for (SleepSessionRecord r : found.getRecords()) {
            ZoneOffset offset = r.getEndZoneOffset() != null
                ? r.getEndZoneOffset() : ZoneId.systemDefault().getRules().getOffset(r.getEndTime());
            String source = r.getMetadata().getDataOrigin().getPackageName();
            sessions.add(new NightMath.Session(r.getStartTime().toEpochMilli(), r.getEndTime().toEpochMilli(),
                asleep(r), offset, source == null ? "" : source));
        }
        Map<LocalDate, Double> out = new TreeMap<>(NightMath.perDay(sessions));
        out.keySet().removeIf(day -> day.isBefore(from));
        return out;
    }

    /** Without phases the whole session counts: some apps only record when it starts and ends. */
    private static long asleep(SleepSessionRecord r) {
        long total = 0;
        for (SleepSessionRecord.Stage stage : r.getStages()) {
            switch (stage.getType()) {
                case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING:
                case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_LIGHT:
                case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_DEEP:
                case SleepSessionRecord.StageType.STAGE_TYPE_SLEEPING_REM:
                    total += stage.getEndTime().toEpochMilli() - stage.getStartTime().toEpochMilli();
                    break;
                default:
            }
        }
        return total > 0 ? total : r.getEndTime().toEpochMilli() - r.getStartTime().toEpochMilli();
    }

    /** The totals of Health Connect itself, which counts once the steps seen by both phone and watch. */
    static Map<LocalDate, Long> steps(Context context, LocalDate from) {
        if (!allowed(context, HealthPermissions.READ_STEPS)) return Collections.emptyMap();
        return daily(context, from, StepsRecord.STEPS_COUNT_TOTAL);
    }

    /** Beats per minute at rest, computed by the watch or band once a day. */
    static Map<LocalDate, Long> restingHeart(Context context, LocalDate from) {
        if (!allowed(context, HealthPermissions.READ_RESTING_HEART_RATE)) return Collections.emptyMap();
        return daily(context, from, RestingHeartRateRecord.BPM_AVG);
    }

    private static Map<LocalDate, Long> daily(Context context, LocalDate from, AggregationType<Long> type) {
        AggregateRecordsRequest<Long> request = new AggregateRecordsRequest.Builder<Long>(
            new LocalTimeRangeFilter.Builder()
                .setStartTime(from.atStartOfDay())
                .setEndTime(LocalDate.now().plusDays(1).atStartOfDay()).build())
            .addAggregationType(type).build();
        Reply<List<AggregateRecordsGroupedByPeriodResponse<Long>>> reply = new Reply<>();
        manager(context).aggregateGroupByPeriod(request, Period.ofDays(1), DIRECT, reply);
        List<AggregateRecordsGroupedByPeriodResponse<Long>> found = reply.await();
        if (found == null) return Collections.emptyMap();

        Map<LocalDate, Long> out = new TreeMap<>();
        for (AggregateRecordsGroupedByPeriodResponse<Long> day : found) {
            Long value = day.get(type);
            if (value != null && value > 0) out.put(day.getStartTime().toLocalDate(), value);
        }
        return out;
    }

    private static HealthConnectManager manager(Context context) {
        return context.getSystemService(HealthConnectManager.class);
    }

    private static final class Reply<T> implements OutcomeReceiver<T, HealthConnectException> {
        private final CompletableFuture<T> future = new CompletableFuture<>();

        @Override public void onResult(T result) { future.complete(result); }

        @Override public void onError(HealthConnectException error) {
            Log.w("HabitTracker", "Health Connect: " + error.getErrorCode());
            future.complete(null);
        }

        T await() {
            try {
                return future.get(5, TimeUnit.SECONDS);
            } catch (Exception e) {
                return null;
            }
        }
    }
}
