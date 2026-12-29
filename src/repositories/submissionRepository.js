const { isJudged, SUBMISSION_STATUSES } = require('codedex-shared/contracts');

const Submission = require('../models/submissionModel');

const UNJUDGED = SUBMISSION_STATUSES.filter(status => !isJudged(status));

class SubmissionRepository {
    constructor() {
        this.submissionModel = Submission;
    }

    async createSubmission(submission) {
        const response = await this.submissionModel.create(submission);
        return response;
    }

    async getSubmission(id) {
        return this.submissionModel.findById(id);
    }

    /** One page, newest first (ids of MongoDB start with the time), and how many there are in all. */
    async listSubmissions({ userId, problemId, status, language, skip, limit }) {
        const filter = { userId };
        if(problemId) filter.problemId = problemId;
        if(status) filter.status = status;
        if(language) filter.language = language;
        const [submissions, total] = await Promise.all([
            this.submissionModel.find(filter).select('-code -message').sort({ _id: -1 }).skip(skip).limit(limit),
            this.submissionModel.countDocuments(filter)
        ]);
        return { submissions, total };
    }

    /** One entry for each problem the user submitted code for. `solvedAt` is null without an accepted submission. */
    async getProblems(userId) {
        return this.submissionModel.aggregate([
            { $match: { userId } },
            { $group: { _id: '$problemId', solvedAt: { $min: { $cond: [{ $eq: ['$status', 'AC'] }, '$createdAt', null] } } } }
        ]);
    }

    /** How many submissions there were on each day (UTC), oldest first. */
    async countPerDay(userId, since) {
        return this.submissionModel.aggregate([
            { $match: { userId, createdAt: { $gte: since } } },
            { $group: { _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d' } }, count: { $sum: 1 } } },
            { $sort: { _id: 1 } }
        ]);
    }

    async markRunning(id) {
        await this.submissionModel.updateOne({ _id: id, status: 'PENDING' }, { status: 'RUNNING' });
    }

    /** Submissions without a verdict that nothing has happened to since `before`, oldest first. */
    async findStuck(before) {
        return this.submissionModel.find({ status: { $in: UNJUDGED }, updatedAt: { $lt: before } }).sort({ updatedAt: 1 }).limit(100);
    }

    async countRecovery(id) {
        await this.submissionModel.updateOne({ _id: id }, { $inc: { recoveries: 1 } });
    }

    /** Returns null if there is no such submission, or if it already has a verdict. */
    async saveResult(id, { status, passed, total, timeMs, message }) {
        return this.submissionModel.findOneAndUpdate(
            { _id: id, status: { $in: UNJUDGED } },
            { status, passed, total, timeMs, message, judgedAt: new Date() },
            { returnDocument: 'after', runValidators: true }
        );
    }
}

module.exports = SubmissionRepository;
