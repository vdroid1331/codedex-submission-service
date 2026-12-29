const toPagination = require('../utils/toPagination');

/** What the admin panel shows about submissions. */
class AdminService {
    constructor({ adminRepository, countWaiting }) {
        this.adminRepository = adminRepository;
        this.countWaiting = countWaiting;
    }

    async listSubmissions({ page, limit, ...query }) {
        const { submissions, total } = await this.adminRepository.listSubmissions(query, { skip: (page - 1) * limit, limit });
        return {
            submissions: submissions.map(({ id, userId, problemId, language, status, passed, total, timeMs, createdAt, rejudgeId }) => ({
                submissionId: id, userId, problemId, language, status, passed, total, timeMs, createdAt: createdAt.toISOString(), isRejudging: Boolean(rejudgeId)
            })),
            pagination: toPagination(page, limit, total)
        };
    }

    async getStats() {
        const [stats, waiting] = await Promise.all([this.adminRepository.getStats(Date.now()), this.countWaiting()]);
        return { ...stats, waiting };
    }
}

module.exports = AdminService;
