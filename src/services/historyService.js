const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const RECENTLY_SOLVED = 10;

/** What a user has submitted so far. */
class HistoryService {
    constructor({ submissionRepository }) {
        this.submissionRepository = submissionRepository;
    }

    /** One page. `next` is where the following one starts, or null. */
    async list(userId, { limit, ...filter }) {
        // One more than asked for shows whether there are others
        const found = await this.submissionRepository.listSubmissions({ userId, ...filter, limit: limit + 1 });
        const page = found.slice(0, limit);
        return { submissions: page.map(toSummary), next: found.length > limit ? page.at(-1).id : null };
    }

    /** The ids of the problems the user has solved, and of those they only tried. */
    async getProgress(userId) {
        const problems = await this.submissionRepository.getProblems(userId);
        const idsOf = isSolved => problems.filter(({ solvedAt }) => Boolean(solvedAt) === isSolved).map(({ _id }) => _id);
        return { solved: idsOf(true), attempted: idsOf(false) };
    }

    /** What everyone can see on the page of a user. */
    async getActivity(userId) {
        const [days, problems] = await Promise.all([
            this.submissionRepository.countPerDay(userId, new Date(Date.now() - YEAR_MS)),
            this.submissionRepository.getProblems(userId)
        ]);
        return {
            days: days.map(({ _id, count }) => ({ date: _id, count })),
            solved: problems
                .filter(({ solvedAt }) => solvedAt)
                .sort((a, b) => b.solvedAt - a.solvedAt)
                .slice(0, RECENTLY_SOLVED)
                .map(({ _id, solvedAt }) => ({ problemId: _id, solvedAt: solvedAt.toISOString() }))
        };
    }
}

function toSummary({ id, problemId, language, status, passed, total, timeMs, createdAt }) {
    return { submissionId: id, problemId, language, status, passed, total, timeMs, createdAt: createdAt.toISOString() };
}

module.exports = HistoryService;
