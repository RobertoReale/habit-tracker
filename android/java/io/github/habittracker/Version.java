package io.github.habittracker;

/** The numbers of the releases, like 1.5.0. No Android here, so it is tested on the PC. */
final class Version {
    private Version() {}

    /** The one at the end of the address of a release (…/releases/tag/v1.5.0), or "" if there is none. */
    static String inAddress(String url) {
        String last = url == null ? "" : url.substring(url.lastIndexOf('/') + 1);
        return last.matches("v\\d+(\\.\\d+){1,3}") ? last.substring(1) : "";
    }

    static boolean isNewer(String one, String other) {
        String[] a = one.split("\\.");
        String[] b = other.split("\\.");
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int difference = Integer.compare(part(a, i), part(b, i));
            if (difference != 0) return difference > 0;
        }
        return false;
    }

    private static int part(String[] parts, int i) {
        return i < parts.length && parts[i].matches("\\d{1,8}") ? Integer.parseInt(parts[i]) : 0;
    }
}
