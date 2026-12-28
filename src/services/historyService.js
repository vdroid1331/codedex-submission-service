const YEAR_MS = 366 * 24 * 60 * 60 * 1000;

/** What a user has submitted so far. */
class HistoryService {
    constructor({ submissionRepository }) {
        this.submissionRepository = submissionRepository;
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
        const [days, problems] = await Promise.all([
            this.submissionRepository.countPerDay(userId, new Date(Date.now() - YEAR_MS)),
            this.submissionRepository.getProblems(userId)
        ]);
        const solved = problems
            .filter(({ solvedAt }) => solvedAt)
            // By id at the same time, or a problem could be on two pages
            .sort((a, b) => b.solvedAt - a.solvedAt || a._id.localeCompare(b._id))
            .map(({ _id, solvedAt }) => ({ problemId: _id, solvedAt: solvedAt.toISOString() }));
        return {
            activity: {
                days: days.map(({ _id, count }) => ({ date: _id, count })),
                solved: solved.slice((page - 1) * limit, page * limit)
            },
            pagination: toPagination(page, limit, solved.length)
        };
    }
}

const toPagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

function toSummary({ id, problemId, language, status, passed, total, timeMs, createdAt }) {
    return { submissionId: id, problemId, language, status, passed, total, timeMs, createdAt: createdAt.toISOString() };
}

module.exports = HistoryService;
