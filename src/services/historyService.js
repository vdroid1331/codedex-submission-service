const { ConflictError, NotFoundError } = require('codedex-shared/server');

const { mayRead } = require('../utils/access');
const { dayIn, toTimeZone } = require('../utils/day');
const rank = require('../utils/ranking');
const { findMissedDays, toStreaks } = require('../utils/streaks');
const toPagination = require('../utils/toPagination');

const ACCEPTANCE_TTL_MS = 60 * 1000;
const MAX_REMEMBERED = 10000;
const YEAR_MS = 366 * 24 * 60 * 60 * 1000;

/** What a user has submitted so far. */
class HistoryService {
    constructor({ submissionRepository, getOpenContests, fetchFilledDays }) {
        this.submissionRepository = submissionRepository;
        this.getOpenContests = getOpenContests;
        this.fetchFilledDays = fetchFilledDays;
        this.acceptance = new Map();
    }

    /** How many submissions of these problems were accepted. Counted again after a minute, because every list of problems asks. */
    async getAcceptance(problemIds) {
        const now = Date.now();
        const old = problemIds.filter(id => !(this.acceptance.get(id)?.until > now));
        if(old.length > 0) {
            const counts = new Map((await this.submissionRepository.getAcceptance(old)).map(({ _id, accepted, total }) => [_id, { accepted, total }]));
            if(this.acceptance.size > MAX_REMEMBERED) this.acceptance.clear();
            for(const id of old) this.acceptance.set(id, { until: now + ACCEPTANCE_TTL_MS, counts: counts.get(id) });
        }
        // Another request can have emptied it while this one was counting
        return Object.fromEntries(problemIds.map(id => [id, this.acceptance.get(id)?.counts]).filter(([, counts]) => counts));
    }

    /** Pages start at 1. */
    async list(userId, { page, limit, ...filter }) {
        const { submissions, total } = await this.submissionRepository.listSubmissions({ userId, ...filter, skip: (page - 1) * limit, limit });
        return { submissions: submissions.map(toSummary), pagination: toPagination(page, limit, total) };
    }

    /** The ids of the problems the user has solved, and of those they only tried. */
    async getProgress(userId) {
        const problems = await this.submissionRepository.getProblems(userId);
        const idsOf = isSolved => problems.filter(({ solvedAt }) => Boolean(solvedAt) === isSolved).map(({ _id }) => _id);
        return { solved: idsOf(true), attempted: idsOf(false) };
    }

    /** What everyone can see on the page of a user. The problems they solved come in pages, the last one first. */
    async getActivity(userId, { page, limit }) {
        // Or everyone could look up what the frozen standings of a contest hide
        const exceptContests = await this.getOpenContests();
        const [days, problems, accepted, timeZone, filled] = await Promise.all([
            this.submissionRepository.countPerDay(userId, new Date(Date.now() - YEAR_MS)),
            this.submissionRepository.getProblems(userId, { exceptContests }),
            this.submissionRepository.getAccepted(userId),
            this.submissionRepository.getTimeZone(userId),
            this.fetchFilledDays(userId)
        ]);
        const today = dayIn(toTimeZone(timeZone));
        const kept = [...new Set([...accepted.days, ...filled])].sort();
        const solved = problems
            .filter(({ solvedAt }) => solvedAt)
            // By id at the same time, or a problem could be on two pages
            .sort((a, b) => b.solvedAt - a.solvedAt || a._id.localeCompare(b._id))
            .map(({ _id, solvedAt }) => ({ problemId: _id, solvedAt: solvedAt.toISOString() }));
        return {
            activity: {
                today,
                stats: { solved: solved.length, ...toStreaks(kept, today), languages: accepted.languages },
                missedDays: accepted.days.length > 0 ? findMissedDays(kept, today) : [],
                days: days.map(({ _id, count }) => ({ date: _id, count })),
                solved: solved.slice((page - 1) * limit, page * limit)
            },
            pagination: toPagination(page, limit, solved.length)
        };
    }

    /** How an accepted submission compares with the best ones of other users, in the same language. */
    async getRanking(user, submissionId) {
        const submission = await this.submissionRepository.getSubmission(submissionId);
        if(!submission || !mayRead(user, submission.userId)) throw new NotFoundError('Submission', submissionId);
        if(submission.status !== 'AC') return { others: 0 };
        if(submission.contestId && (await this.getOpenContests()).includes(submission.contestId)) {
            throw new ConflictError('This is a secret until the contest is over'); // it tells how many others solved it
        }
        return rank(submission, await this.submissionRepository.getBest(submission));
    }
}

function toSummary({ id, problemId, contestId, interviewId, language, status, passed, total, timeMs, memoryKb, createdAt }) {
    return { submissionId: id, problemId, language, status, passed, total, timeMs, memoryKb, createdAt: createdAt.toISOString(), contestId, interviewId };
}

module.exports = HistoryService;
