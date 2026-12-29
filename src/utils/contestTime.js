const MINUTE_MS = 60 * 1000;

/** Always from the server's clock. */
function phaseOf({ startsAt, endsAt, finishedAt }, now = Date.now()) {
    if(finishedAt) return 'finished';
    if(now < startsAt.getTime()) return 'upcoming';
    return now < endsAt.getTime() ? 'running' : 'finishing';
}

const lengthOf = ({ durationMinutes }) => durationMinutes * MINUTE_MS;
/** In milliseconds after the start. */
const freezeAt = contest => contest.freezeMinutes > 0 ? lengthOf(contest) - contest.freezeMinutes * MINUTE_MS : Infinity;
/** Until everything is judged, so that the last minutes stay exciting. */
const isFrozen = (contest, now = Date.now()) =>
    ['running', 'finishing'].includes(phaseOf(contest, now)) && now - contest.startsAt.getTime() >= freezeAt(contest);

/** When a virtual contest ends. */
const virtualEnd = (contest, { startedAt }) => new Date(startedAt.getTime() + lengthOf(contest));

const labelOf = index => String.fromCharCode(65 + index);

module.exports = { freezeAt, isFrozen, labelOf, lengthOf, MINUTE_MS, phaseOf, virtualEnd };
