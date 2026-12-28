const Submission = require('../models/submissionModel');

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

    async saveResult(id, { status, passed, total, timeMs, message }) {
        return this.submissionModel.findByIdAndUpdate(
            id,
            { status, passed, total, timeMs, message },
            { new: true, runValidators: true }
        );
    }
}

module.exports = SubmissionRepository;
