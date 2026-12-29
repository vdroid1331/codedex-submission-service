const DAY_MS = 24 * 60 * 60 * 1000;
const toNumber = day => Date.parse(day) / DAY_MS;

/**
 * Days in a row, from sorted days such as 2026-12-29. The current streak is still there if the
 * last day was yesterday, because today isn't over. A flight west can make "today" a day earlier.
 */
function toStreaks(days, today) {
    let longestStreak = 0;
    let length = 0;
    let previous = NaN;
    for(const day of days.map(toNumber)) {
        length = day === previous + 1 ? length + 1 : 1;
        longestStreak = Math.max(longestStreak, length);
        previous = day;
    }
    return { currentStreak: previous >= toNumber(today) - 1 ? length : 0, longestStreak };
}

module.exports = toStreaks;
