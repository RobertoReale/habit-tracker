package io.github.habittracker;

import java.util.List;
import java.util.Set;

/** Which question of the reminder comes next. */
final class NextQuestion {
    private NextQuestion() {}

    /**
     * @param all  every question, in order
     * @param done those already answered
     * @param last the one just answered or skipped, or "" at the start: those before it do not come back
     * @return its place in `all`, or -1 when there are no more
     */
    static int after(List<String> all, Set<String> done, String last) {
        for (int i = all.indexOf(last) + 1; i < all.size(); i++) {
            if (!done.contains(all.get(i))) return i;
        }
        return -1;
    }
}
