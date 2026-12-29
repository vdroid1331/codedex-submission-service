/** How likely it is that someone with rating `a` ends up before someone with rating `b`. */
const winChance = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

/**
 * New ratings after a contest, like on Codeforces: everyone moves halfway to the rating that fits
 * how they did. Takes [{ userId, rank, rating }] and returns a Map of new ratings by userId.
 */
function rate(entries) {
    // Many have the same rating, so this is much faster than comparing everyone with everyone
    const counts = new Map();
    for(const { rating } of entries) counts.set(rating, (counts.get(rating) ?? 0) + 1);

    /** The place that someone with this rating would be expected on, among all others. */
    const expectedPlace = (rating, own) => {
        let place = 1 - winChance(own, rating);
        for(const [other, count] of counts) place += count * winChance(other, rating);
        return place;
    };

    const deltas = entries.length < 2 ? entries.map(() => 0) : entries.map(({ rank, rating }) => {
        const target = Math.sqrt(rank * expectedPlace(rating, rating));
        let low = 1, high = 8000;
        while(high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            if(expectedPlace(middle, rating) < target) high = middle;
            else low = middle;
        }
        return (low - rating) / 2;
    });
    // Or ratings would drift up or down over time
    const drift = deltas.reduce((sum, delta) => sum + delta, 0) / Math.max(entries.length, 1);
    return new Map(entries.map(({ userId, rating }, i) => [userId, Math.max(Math.round(rating + deltas[i] - drift), 1)]));
}

/** Adds the rank. Those with the same order share the middle one, so that nobody wins by a coin flip. */
function withSharedRanks(sorted) {
    const ranked = [];
    for(let start = 0; start < sorted.length;) {
        let end = start;
        while(end < sorted.length && sorted[end].order === sorted[start].order) end++;
        for(let i = start; i < end; i++) ranked.push({ ...sorted[i], rank: start + 1, sharedRank: (start + 1 + end) / 2 });
        start = end;
    }
    return ranked;
}

module.exports = { rate, withSharedRanks };
