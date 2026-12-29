const { MIN_RANKED_USERS } = require('codedex-shared/contracts');

const BUCKETS = 20;
/** Steps that are easy to read, for milliseconds and KB */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];

/** `best` has one entry for each user. Everyone counts once, however often they submitted. */
function rank({ userId, timeMs, memoryKb }, best) {
    const others = best.filter(({ _id }) => _id !== userId);
    const compare = (value, values) => {
        const known = values.filter(Number.isFinite);
        return Number.isFinite(value) && known.length >= MIN_RANKED_USERS ? compareWith(value, known) : undefined;
    };
    return {
        others: others.length,
        time: compare(timeMs, others.map(other => other.timeMs)),
        memory: compare(memoryKb, others.map(other => other.memoryKb))
    };
}

function compareWith(value, others) {
    const sorted = [...others, value].sort((a, b) => a - b);
    const lowest = sorted[0];
    // A few very slow ones would squeeze all the rest into one bar, so the last bar has them all
    const highest = Math.max(sorted[Math.floor((sorted.length - 1) * 0.95)], value);
    const step = STEPS.find(step => (highest - lowest) / step < BUCKETS - 1) ?? Math.ceil((highest - lowest) / (BUCKETS - 2));
    const start = Math.floor(lowest / step) * step;
    const buckets = Array.from({ length: Math.floor((highest - start) / step) + 1 }, (_, i) => ({ from: start + i * step, count: 0 }));
    for(const other of others) buckets[Math.min(Math.floor((other - start) / step), buckets.length - 1)].count++;
    return { value, percent: Math.floor((others.filter(other => other > value).length / others.length) * 100), buckets, step };
}

module.exports = rank;
