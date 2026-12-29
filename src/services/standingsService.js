const { freezeAt, isFrozen, labelOf, lengthOf } = require('../utils/contestTime');
const { score, toOrder, toResults } = require('../utils/score');
const toPagination = require('../utils/toPagination');

const KEPT_SECONDS = 30 * 24 * 60 * 60;
const MAX_ATTEMPTS = 10;
/** Everything, and what everyone sees while standings are frozen */
const BOARDS = ['live', 'public'];
const keyOf = (contestId, board) => `contest:${contestId}:${board}`;

/**
 * Who is where in a contest. The results of each participant are in MongoDB. Redis only keeps the
 * order, in a sorted set, and can be filled again at any time.
 */
class StandingsService {
    constructor({ contestRepository, redis }) {
        this.contestRepository = contestRepository;
        this.redis = redis;
    }

    /**
     * Call this after every verdict in a contest. It starts from all submissions of the participant,
     * so it doesn't matter if it happens twice, or if a verdict has changed.
     */
    async update(participantId) {
        const participant = await this.#saveResults(participantId);
        if(!participant || participant.kind !== 'official') return;
        const contest = await this.contestRepository.getContest(participant.contestId);
        if(!contest) return;
        if(await this.redis.exists(keyOf(contest._id, 'live')) === 0) return this.rebuild(contest);
        const changes = this.redis.multi();
        for(const board of BOARDS) {
            if(isListed(participant)) changes.zadd(keyOf(contest._id, board), orderOf(contest, participant, board), participant.userId);
            else changes.zrem(keyOf(contest._id, board), participant.userId);
        }
        await changes.exec();
    }

    async #saveResults(participantId) {
        for(let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            // In this order: if a newer verdict comes in between, saving fails, and we start again
            const participant = await this.contestRepository.getParticipant(participantId);
            if(!participant) return null; // a virtual contest that was started again
            const results = toResults(await this.contestRepository.getJudged(participantId));
            const saved = await this.contestRepository.saveResults(participantId, participant.version, results);
            if(saved) return saved;
        }
        throw new Error(`Could not save the results of participant ${participantId}`);
    }

    /** Once more from all submissions, at the end of a contest. */
    async recalculate(contest) {
        for(const { _id } of await this.contestRepository.findParticipants(contest._id)) await this.#saveResults(_id);
        await this.rebuild(contest);
    }

    /** Fills Redis from MongoDB. */
    async rebuild(contest) {
        const participants = (await this.contestRepository.findParticipants(contest._id)).filter(isListed);
        const changes = this.redis.multi();
        for(const board of BOARDS) {
            const key = keyOf(contest._id, board);
            changes.del(key);
            for(let i = 0; i < participants.length; i += 1000) {
                changes.zadd(key, ...participants.slice(i, i + 1000).flatMap(participant => [orderOf(contest, participant, board), participant.userId]));
            }
            changes.expire(key, KEPT_SECONDS);
        }
        await changes.exec();
    }

    async read(contest, { page, limit }, userId) {
        const frozen = isFrozen(contest);
        const key = keyOf(contest._id, frozen ? 'public' : 'live');
        if(await this.redis.exists(key) === 0) await this.rebuild(contest);

        const skip = (page - 1) * limit;
        const [userIds, total, ownOrder] = await Promise.all([
            this.redis.zrevrange(key, skip, skip + limit - 1), this.redis.zcard(key), userId ? this.redis.zscore(key, userId) : null
        ]);
        const wanted = [...new Set([...userIds, ...(ownOrder === null ? [] : [userId])])];
        const [participants, changes] = await Promise.all([
            this.contestRepository.findParticipants(contest._id, wanted),
            contest.ratings === 'done' ? this.contestRepository.getChanges(contest._id, wanted) : []
        ]);
        const participantOf = new Map(participants.map(participant => [participant.userId, participant]));
        const changeOf = new Map(changes.map(change => [change.userId, change]));

        // Those with the same order share a rank, also across pages
        const found = wanted.length > 0 ? await this.redis.zmscore(key, ...wanted) : [];
        const orders = new Map(wanted.map((id, i) => [id, found[i]]));
        const ranks = new Map();
        for(const order of new Set(orders.values())) if(order !== null) ranks.set(order, 1 + await this.redis.zcount(key, `(${order}`, '+inf'));

        const toRow = id => {
            const { username, results } = participantOf.get(id);
            const change = changeOf.get(id);
            return {
                rank: ranks.get(orders.get(id)), userId: id, username, ...score(contest, results, frozen ? freezeAt(contest) : undefined),
                ...(change && { rating: { before: change.before, after: change.after } })
            };
        };
        const isKnown = id => participantOf.has(id) && orders.get(id) !== null;
        return {
            standings: {
                rows: userIds.filter(isKnown).map(toRow), isFrozen: frozen, problems: toColumns(contest),
                ...(ownOrder !== null && isKnown(userId) && { me: toRow(userId) })
            },
            pagination: toPagination(page, limit, total)
        };
    }

    /** As they were when the contest had run for as long as this virtual one does now. */
    async readVirtual(contest, participant, { page, limit }) {
        const elapsed = Math.min(Date.now() - participant.startedAt.getTime(), lengthOf(contest));
        const official = (await this.contestRepository.findParticipants(contest._id)).filter(isListed);
        const rows = [...official, participant].map(each => {
            const isVirtual = each === participant;
            const shown = score(contest, each.results, isVirtual ? undefined : elapsed);
            // Nobody should learn from the past what is about to happen
            for(const [problemId, result] of Object.entries(shown.results)) {
                delete result.hidden;
                if(result.solvedAt === undefined && result.wrong === 0) delete shown.results[problemId];
            }
            return { userId: each.userId, username: each.username, ...shown, ...(isVirtual && { isVirtual }) };
        }).sort((a, b) => toOrder(b) - toOrder(a) || (a.userId < b.userId ? -1 : 1));
        rows.forEach((row, i) => {
            row.rank = i > 0 && toOrder(row) === toOrder(rows[i - 1]) ? rows[i - 1].rank : i + 1;
        });
        return {
            standings: { rows: rows.slice((page - 1) * limit, page * limit), isFrozen: false, problems: toColumns(contest), me: rows.find(({ isVirtual }) => isVirtual) },
            pagination: toPagination(page, limit, rows.length)
        };
    }
}

/** Everyone who tried something. */
const isListed = ({ results, disqualified }) => results.length > 0 && !disqualified;
const orderOf = (contest, { results }, board) => toOrder(score(contest, results, board === 'public' ? freezeAt(contest) : undefined));
const toColumns = ({ problems }) => problems.map(({ problemId, points }, i) => ({ problemId, points, label: labelOf(i) }));

module.exports = StandingsService;
