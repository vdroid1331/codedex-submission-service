const { DIFFICULTIES, INTERVIEW_KINDS } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

/** One practice interview. Its results follow from the submissions, so they aren't here. */
const interviewSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    kind: { type: String, enum: INTERVIEW_KINDS, required: true },
    minutes: { type: Number, required: true },
    difficulty: { type: String, enum: DIFFICULTIES },
    company: String,
    problems: [{
        _id: false,
        problemId: { type: String, required: true }, title: { type: String, required: true }, slug: String, difficulty: { type: String, enum: DIFFICULTIES, required: true },
        // Without code: the answer that counts, and when it was sent
        attemptId: String, answeredAt: Date
    }],
    // Of designs from before 2027, which had it here
    attemptId: String,
    // The loop it is a round of
    loopRunId: String,
    startedAt: { type: Date, required: true },
    // When the user ended it, or when the time is over
    endsAt: { type: Date, required: true },
    // Until the user ends it or starts another one. It can be true after `endsAt`
    isOpen: { type: Boolean, required: true }
});

// One at a time, also with two clicks at once
interviewSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
interviewSchema.index({ userId: 1, startedAt: -1 });

module.exports = mongoose.model('Interview', interviewSchema);
