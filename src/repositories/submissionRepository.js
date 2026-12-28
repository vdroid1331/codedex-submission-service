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
            { status, passed, total, timeMs, message },
            { returnDocument: 'after', runValidators: true }
        );
    }
}

module.exports = SubmissionRepository;
