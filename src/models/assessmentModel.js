const { DIFFICULTIES } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

/** One timed test, with its questions and what the user has answered so far. */
const assessmentSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    minutes: { type: Number, required: true },
    marking: { _id: false, right: { type: Number, required: true }, wrong: { type: Number, required: true } },
    tag: String,
    difficulty: { type: String, enum: DIFFICULTIES },
    // Of the study plan, or of the round of a loop
    listTitle: String,
    loopRunId: String,
    questions: [{
        _id: false,
        problemId: { type: String, required: true }, answer: mongoose.Schema.Types.Mixed, isFlagged: { type: Boolean, default: false },
        // Once it is marked, and only with an answer
        isRight: Boolean
    }],
    startedAt: { type: Date, required: true },
    // When the user ended it, or when the time is over
    endsAt: { type: Date, required: true },
    // Until the user ends it, or somebody looks at it after `endsAt`
    isOpen: { type: Boolean, required: true },
    // Missing until the answers are checked. After that, nothing changes any more
    markedAt: Date,
    // An AssessmentScore of codedex-shared
    score: mongoose.Schema.Types.Mixed
});

// One at a time, also with two clicks at once
assessmentSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
assessmentSchema.index({ userId: 1, startedAt: -1 });

module.exports = mongoose.model('Assessment', assessmentSchema);
