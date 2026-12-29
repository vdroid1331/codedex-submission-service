/** Browsers send theirs. An unknown one becomes UTC, because the submission matters more. */
function toTimeZone(name) {
    try {
        return new Intl.DateTimeFormat('en', { timeZone: name || 'UTC' }).resolvedOptions().timeZone;
    } catch {
        return 'UTC';
    }
}

/** Which day it is there, such as 2026-12-29. */
function dayIn(timeZone, date = new Date()) {
    const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const read = type => parts.find(part => part.type === type).value;
    return `${read('year')}-${read('month')}-${read('day')}`;
}

module.exports = { dayIn, toTimeZone };
