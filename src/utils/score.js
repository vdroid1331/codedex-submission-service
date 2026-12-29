const { MINUTE_MS } = require('./contestTime');

/** Compile errors cost nothing, and neither does a broken judge. */
const NO_TRY = ['CE', 'IE'];

/** From judged submissions, in the order they were sent. What comes after the first accepted one doesn't count. */
function toResults(submissions) {
    const results = new Map();
    for(const { problemId, status, contestMs } of submissions) {
        if(NO_TRY.includes(status)) continue;
        const result = results.get(problemId) ?? { problemId, wrong: [] };
        results.set(problemId, result);
        if(result.solvedAt !== undefined) continue;
        if(status === 'AC') result.solvedAt = contestMs;
        else result.wrong.push(contestMs);
    }
    return [...results.values()];
}

/**
 * Points, and the penalty in seconds: the time of the last solved problem, and some minutes for
 * each wrong try on a solved one. `until` leaves out what came later.
 */
function score({ problems, penaltyMinutes }, results, until = Infinity) {
    let points = 0, last = 0, wrongTries = 0;
    const shown = {};
    for(const { problemId, solvedAt, wrong } of results) {
        const isSolved = solvedAt != null && solvedAt < until;
        const tries = wrong.filter(ms => ms < until).length;
        const hidden = wrong.length - tries + (solvedAt != null && !isSolved ? 1 : 0);
        if(isSolved || tries > 0 || hidden > 0) {
            shown[problemId] = { ...(isSolved && { solvedAt: Math.floor(solvedAt / 1000) }), wrong: tries, ...(hidden > 0 && { hidden }) };
        }
        if(!isSolved) continue;
        points += problems.find(problem => problem.problemId === problemId)?.points ?? 0;
        last = Math.max(last, solvedAt);
        wrongTries += tries;
    }
    return { points, penalty: Math.floor((last + wrongTries * penaltyMinutes * MINUTE_MS) / 1000), results: shown };
}

/** One number to sort by: more points first, then a smaller penalty, which always stays far below this. */
const PENALTY_ROOM = 1e8;
const toOrder = ({ points, penalty }) => points * PENALTY_ROOM - penalty;

module.exports = { score, toOrder, toResults };
