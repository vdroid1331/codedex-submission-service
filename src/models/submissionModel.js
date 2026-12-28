const { LANGUAGES, SUBMISSION_STATUSES } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

const submissionSchema = new mongoose.Schema({
    userId: {
        type: String,
        required: [true, "User id for the submission is missing"],
    },
    problemId: {
        type: String,
        required: [true, "Problem id for the submission is missing"],
    },
    code: {
        type: String,
        required: [true, "Code for the submission is missing"],
    },
    language: {
        type: String,
        enum: LANGUAGES,
        required: [true, "Language for the submission is missing"],
    },
    status: {
        type: String,
        enum: SUBMISSION_STATUSES,
        default: "PENDING"
    },
    passed: Number,
    total: Number,
    timeMs: Number,
    message: String,
    // How often it had to be queued again
    recoveries: {
        type: Number,
        default: 0
    }
}, { timestamps: true });

// Finds the few submissions that are not judged yet
submissionSchema.index({ status: 1, updatedAt: 1 });

const Submission = mongoose.model('Submission', submissionSchema);
module.exports = Submission;