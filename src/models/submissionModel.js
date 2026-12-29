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
    memoryKb: Number,
    // Where the user was when they submitted it, and which day it was there. Missing before version 1.5
    timeZone: String,
    day: String,
    message: String,
    // When the first verdict came
    judgedAt: Date,
    // Set while it is judged again. The verdict above counts until then
    rejudgeId: String,
    // Only for contests: who it counts for, and how many milliseconds after the start it was
    contestId: String,
    participantId: String,
    contestMs: Number,
    // Only for practice interviews
    interviewId: String,
    // How often it had to be queued again
    recoveries: {
        type: Number,
        default: 0
    }
}, { timestamps: true });

// Finds the few submissions that are not judged yet
submissionSchema.index({ status: 1, updatedAt: 1 });

// The history of a user, newest first, for one problem or all of them
submissionSchema.index({ userId: 1, _id: -1 });
submissionSchema.index({ userId: 1, problemId: 1, _id: -1 });

// The accepted ones of a problem, to compare with
submissionSchema.index({ problemId: 1, language: 1, status: 1 });

// The results of a participant, and what still has to be judged before a contest is over
submissionSchema.index({ participantId: 1, problemId: 1 }, { partialFilterExpression: { participantId: { $exists: true } } });
submissionSchema.index({ contestId: 1, status: 1 }, { partialFilterExpression: { contestId: { $exists: true } } });

submissionSchema.index({ interviewId: 1 }, { partialFilterExpression: { interviewId: { $exists: true } } });

// All of a problem, for admins
submissionSchema.index({ problemId: 1, _id: -1 });

const Submission = mongoose.model('Submission', submissionSchema);
module.exports = Submission;