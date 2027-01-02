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
import android.health.connect.datatypes.Device;
import android.health.connect.datatypes.InstantRecord;
import android.health.connect.datatypes.IntervalRecord;
import android.health.connect.datatypes.Metadata;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.RestingHeartRateRecord;
import android.health.connect.datatypes.SleepSessionRecord;
import android.health.connect.datatypes.StepsRecord;
import android.os.OutcomeReceiver;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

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
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Reads Health Connect, which is part of Android. Call it off the main thread, with the app in front. */
final class HealthReader {
    private static final Executor DIRECT = Runnable::run;
    private static final int PAGE_SIZE = 1000;

    /** It could not be read, which is not the same as having nothing to read. */
    static final class Failed extends Exception {
        private static final long serialVersionUID = 1;

        /** One of HealthConnectException, or 0 when no answer came. */
        final int code;

        Failed(int code, Throwable cause) {
            super("Health Connect: " + code, cause);
            this.code = code;
        }
    }

    private HealthReader() {}

    static boolean allowed(Context context, String permission) {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    static Map<LocalDate, Double> nights(Context context, LocalDate from) throws Failed {
        if (!allowed(context, HealthPermissions.READ_SLEEP)) return Collections.emptyMap();
        ReadRecordsRequestUsingFilters<SleepSessionRecord> request =
            new ReadRecordsRequestUsingFilters.Builder<>(SleepSessionRecord.class)
                .setTimeRangeFilter(new TimeInstantRangeFilter.Builder()
                    .setStartTime(from.minusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant())
                    .setEndTime(Instant.now()).build())
                .setPageSize(PAGE_SIZE).build();
        List<NightMath.Session> sessions = new ArrayList<>();
        for (SleepSessionRecord r : read(context, request)) {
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
    static Map<LocalDate, Long> steps(Context context, LocalDate from) throws Failed {
        if (!allowed(context, HealthPermissions.READ_STEPS)) return Collections.emptyMap();
        return daily(context, from, StepsRecord.STEPS_COUNT_TOTAL);
    }

    /** Beats per minute at rest, computed by the watch or band once a day. */
    static Map<LocalDate, Long> restingHeart(Context context, LocalDate from) throws Failed {
        if (!allowed(context, HealthPermissions.READ_RESTING_HEART_RATE)) return Collections.emptyMap();
        return daily(context, from, RestingHeartRateRecord.BPM_AVG);
    }

    private static Map<LocalDate, Long> daily(Context context, LocalDate from, AggregationType<Long> type) throws Failed {
        AggregateRecordsRequest<Long> request = new AggregateRecordsRequest.Builder<Long>(
            new LocalTimeRangeFilter.Builder()
                .setStartTime(from.atStartOfDay())
                .setEndTime(LocalDate.now().plusDays(1).atStartOfDay()).build())
            .addAggregationType(type).build();
        Reply<List<AggregateRecordsGroupedByPeriodResponse<Long>>> reply = new Reply<>();
        ask(() -> manager(context).aggregateGroupByPeriod(request, Period.ofDays(1), DIRECT, reply));
        List<AggregateRecordsGroupedByPeriodResponse<Long>> found = reply.await();

        Map<LocalDate, Long> out = new TreeMap<>();
        for (AggregateRecordsGroupedByPeriodResponse<Long> day : found) {
            Long value = day.get(type);
            if (value != null && value > 0) out.put(day.getStartTime().toLocalDate(), value);
        }
        return out;
    }

    /**
     * When the last value was measured, and what measured it on that day: a watch, or only the phone. The totals do
     * not say it, and neither does having the permission.
     *
     * @return {"at": milliseconds, "from": [{"app": name, "device": "watch", "model": name}]}, empty with no values
     */
    static JSONObject latest(Context context, LocalDate from, Class<? extends Record> type) throws Failed, JSONException {
        return describe(context, read(context, newest(from, type)));
    }

    private static <T extends Record> ReadRecordsRequestUsingFilters<T> newest(LocalDate from, Class<T> type) {
        return new ReadRecordsRequestUsingFilters.Builder<>(type)
            .setTimeRangeFilter(new TimeInstantRangeFilter.Builder()
                .setStartTime(from.atStartOfDay(ZoneId.systemDefault()).toInstant())
                .setEndTime(Instant.now()).build())
            .setAscending(false).setPageSize(PAGE_SIZE).build();
    }

    private static JSONObject describe(Context context, List<? extends Record> records) throws JSONException {
        Instant last = null;
        for (Record r : records) if (last == null || timeOf(r).isAfter(last)) last = timeOf(r);
        JSONObject out = new JSONObject();
        if (last == null) return out;
        LocalDate day = last.atZone(ZoneId.systemDefault()).toLocalDate();
        Map<String, JSONObject> sources = new TreeMap<>();
        for (Record r : records) {
            if (!timeOf(r).atZone(ZoneId.systemDefault()).toLocalDate().equals(day)) continue;
            JSONObject source = sourceOf(context, r.getMetadata());
            sources.put(source.toString(), source);
        }
        return out.put("at", last.toEpochMilli()).put("from", new JSONArray(sources.values()));
    }

    private static Instant timeOf(Record r) {
        return r instanceof IntervalRecord ? ((IntervalRecord) r).getEndTime() : ((InstantRecord) r).getTime();
    }

    private static JSONObject sourceOf(Context context, Metadata about) throws JSONException {
        String app = about.getDataOrigin().getPackageName();
        Device device = about.getDevice();
        String model = device == null || device.getModel() == null ? "" : device.getModel();
        return new JSONObject().put("app", app == null ? "" : nameOf(context, app))
            .put("device", "android".equals(app) ? "phone" : kindOf(device)).put("model", model);
    }

    /** The name of an app, or "" for Android itself, which counts the steps on its own, and for one no longer there. */
    private static String nameOf(Context context, String app) {
        if (app.equals("android")) return "";
        PackageManager apps = context.getPackageManager();
        try {
            return String.valueOf(apps.getApplicationLabel(apps.getApplicationInfo(app, 0)));
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    private static String kindOf(Device device) {
        switch (device == null ? Device.DEVICE_TYPE_UNKNOWN : device.getType()) {
            case Device.DEVICE_TYPE_WATCH: return "watch";
            case Device.DEVICE_TYPE_FITNESS_BAND: return "band";
            case Device.DEVICE_TYPE_RING: return "ring";
            case Device.DEVICE_TYPE_PHONE: return "phone";
            default: return "";
        }
    }

    private static <T extends Record> List<T> read(Context context, ReadRecordsRequestUsingFilters<T> request) throws Failed {
        Reply<ReadRecordsResponse<T>> reply = new Reply<>();
        ask(() -> manager(context).readRecords(request, DIRECT, reply));
        return reply.await().getRecords();
    }

    /** Some refusals do not go through the answer: they are thrown at once. */
    private static void ask(Runnable question) throws Failed {
        try {
            question.run();
        } catch (RuntimeException e) {
            throw new Failed(e instanceof HealthConnectException ? ((HealthConnectException) e).getErrorCode() : 0, e);
        }
    }

    private static HealthConnectManager manager(Context context) {
        HealthConnectManager found = context.getSystemService(HealthConnectManager.class);
        if (found == null) throw new IllegalStateException("This phone has no Health Connect");
        return found;
    }

    private static final class Reply<T> implements OutcomeReceiver<T, HealthConnectException> {
        private final CompletableFuture<T> future = new CompletableFuture<>();

        @Override public void onResult(T result) { future.complete(result); }

        @Override public void onError(HealthConnectException error) {
            future.completeExceptionally(error);
        }

        T await() throws Failed {
            try {
                return future.get(5, TimeUnit.SECONDS);
            } catch (ExecutionException e) {
                throw new Failed(e.getCause() instanceof HealthConnectException
                    ? ((HealthConnectException) e.getCause()).getErrorCode() : 0, e);
            } catch (InterruptedException | TimeoutException e) {
                throw new Failed(0, e);
            }
        }
    }
}
