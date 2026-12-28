const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const RECENTLY_SOLVED = 10;

/** What a user has submitted so far. */
class HistoryService {
    constructor({ submissionRepository }) {
        this.submissionRepository = submissionRepository;
    }

    /** Pages start at 1. */
    async list(userId, { page, limit, ...filter }) {
        const { submissions, total } = await this.submissionRepository.listSubmissions({ userId, ...filter, skip: (page - 1) * limit, limit });
        return { submissions: submissions.map(toSummary), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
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
