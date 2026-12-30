const { LANGUAGES, START_RATING } = require('codedex-shared/contracts');

const logger = require('../config/logger');
const { rate, withSharedRanks } = require('../utils/rating');
const { score, toOrder } = require('../utils/score');
const { findMatches } = require('../utils/similarity');

/** A submission from the last moment may still be on its way to the database. */
const GRACE_MS = 3000;

const REMIND_BEFORE_MS = 15 * 60 * 1000;

/** What happens around a contest, in the background. Everything can be started again after a crash. */
class ContestJobs {
    constructor({ contestRepository, standingsService, fetchProblemDetails, publishReserved, queueCompare, queueRatings, sendNotifications, sendCoins }) {
        this.contestRepository = contestRepository;
        this.standingsService = standingsService;
        this.fetchProblemDetails = fetchProblemDetails;
        this.publishReserved = publishReserved;
        this.queueCompare = queueCompare;
        this.queueRatings = queueRatings;
        this.sendNotifications = sendNotifications;
        this.sendCoins = sendCoins;
    }

    /** Looks what there is to do. Runs every few seconds. */
    async tick() {
        for(const contest of await this.contestRepository.findStarting(new Date(Date.now() + REMIND_BEFORE_MS))) {
            try {
                await this.#remind(contest);
            } catch(error) {
                logger.error({ err: error, contestId: String(contest._id) }, 'could not remind of a contest');
            }
        }
        for(const contest of await this.contestRepository.findEnded(new Date(Date.now() - GRACE_MS))) {
            try {
                await this.#finish(contest);
            } catch(error) {
                logger.error({ err: error, contestId: String(contest._id) }, 'could not finish a contest'); // the next tick tries again
            }
        }
        // Normally they are in the queue already, and adding them again has no effect
        for(const { _id, comparedAt, ratings } of await this.contestRepository.findUnfinishedWork()) {
            if(!comparedAt) await this.queueCompare(String(_id));
            if(ratings === 'running') await this.queueRatings(String(_id));
        }
    }

    async #remind({ _id, title, startsAt }) {
        const key = `contest-soon:${_id}:${startsAt.getTime()}`;
        const content = { kind: 'contest-soon', contestId: String(_id), title, startsAt: startsAt.toISOString() };
        await this.sendNotifications([{ key, userIds: await this.contestRepository.getParticipantIds(_id), content }]);
        await this.contestRepository.updateContest(_id, {}, { remindedFor: startsAt });
    }

    async #finish(contest) {
        if(await this.contestRepository.hasUnjudged(contest._id)) return;
        await this.standingsService.recalculate(contest);
        await this.publishReserved(contest.problems.map(({ problemId }) => problemId));
        // Unless it was extended in the last moment
        const finished = await this.contestRepository.updateContest(contest._id, { endsAt: contest.endsAt }, { finishedAt: new Date() });
        if(finished) logger.info({ contestId: String(contest._id) }, 'finished a contest');
    }

    /** Looks for solutions that are alike. People decide what to do about them. */
    async compare(contestId) {
        const contest = await this.contestRepository.getContest(contestId);
        if(!contest || contest.comparedAt) return;
        const participants = await this.contestRepository.findParticipants(contestId);
        const nameOf = new Map(participants.map(({ userId, username }) => [userId, username]));
        const ids = participants.map(({ _id }) => String(_id));
        let count = 0;
        for(const { problemId } of contest.problems) {
            const { codeStubs } = await this.fetchProblemDetails(problemId);
            for(const language of LANGUAGES) {
                const solutions = await this.contestRepository.getSolutions(contestId, ids, problemId, language);
                const starter = codeStubs.find(stub => stub.language === language)?.userSnippet;
                const matches = await findMatches(solutions.map(({ code }) => code), language, starter);
                await this.contestRepository.addMatches(matches.map(({ first, second, similarity }) => {
                    const pair = [solutions[first], solutions[second]];
                    return {
                        contestId: contest._id, problemId, language, similarity, status: 'open', disqualify: [], userIds: pair.map(({ userId }) => userId),
                        users: pair.map(({ userId, submissionId }) => ({ userId, username: nameOf.get(userId), submissionId }))
                    };
                }));
                count += matches.length;
            }
        }
        await this.contestRepository.updateContest(contestId, {}, { comparedAt: new Date() });
        logger.info({ contestId, count }, 'compared the solutions of a contest');
    }

    /** Only one contest at a time, because each one starts from the ratings that the last one left. */
    async rate(contestId) {
        const contest = await this.contestRepository.getContest(contestId);
        if(contest?.ratings !== 'running') return;
        if(!contest.hasRatingChanges) {
            await this.contestRepository.replaceChanges(contestId, await this.#calculate(contest));
            await this.contestRepository.updateContest(contestId, {}, { hasRatingChanges: true });
        }
        const changes = await this.contestRepository.getChanges(contestId);
        await this.contestRepository.applyChanges(changes);
        await this.sendNotifications(changes.map(({ userId, title, rank, before, after }) => ({
            key: `rating:${contestId}`, userIds: [userId], content: { kind: 'rating', contestId: String(contestId), title, rank, before, after }
        })));
        await this.sendCoins(changes.map(({ userId, title, rank }) => (
            { userId, reason: { kind: 'contest', contestId: String(contestId), title, rank, participants: changes.length } }
        )));
        await this.contestRepository.updateContest(contestId, {}, { ratings: 'done' });
        logger.info({ contestId }, 'changed the ratings after a contest');
    }

    async #calculate(contest) {
        const participants = (await this.contestRepository.findParticipants(contest._id)).filter(({ results, disqualified }) => results.length > 0 && !disqualified);
        const known = new Map((await this.contestRepository.getRatings(participants.map(({ userId }) => userId))).map(({ _id, rating }) => [_id, rating]));
        const ranked = withSharedRanks(participants
            .map(({ userId, username, results }) => ({ userId, username, order: toOrder(score(contest, results)), rating: known.get(userId) ?? START_RATING }))
            .sort((a, b) => b.order - a.order));
        const after = rate(ranked.map(({ userId, sharedRank, rating }) => ({ userId, rank: sharedRank, rating })));
        return ranked.map(({ userId, username, rank, rating }) => ({
            contestId: contest._id, title: contest.title, at: contest.startsAt, userId, username, rank, before: rating, after: after.get(userId)
        }));
    }
}

module.exports = ContestJobs;
