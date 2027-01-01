const mongoose = require('mongoose');

/** One way through an interview loop. The results are in the tests and interviews of its rounds. */
const loopRunSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    slug: { type: String, required: true },
    title: { type: String, required: true },
    role: String,
    company: String,
    isGeneral: { type: Boolean, required: true },
    // As they were at the start, so that an update of the loop doesn't change a run
    rounds: [{
        _id: false,
        // A LoopRound of codedex-shared
        round: { type: mongoose.Schema.Types.Mixed, required: true },
        startedAt: Date, assessmentId: String, interviewId: String, isSkipped: Boolean
    }],
    startedAt: { type: Date, required: true },
    // Until the last round has started, or the user ends it
    isOpen: { type: Boolean, required: true }
});

// One at a time, also with two clicks at once
loopRunSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
loopRunSchema.index({ userId: 1, startedAt: -1 });

module.exports = mongoose.model('LoopRun', loopRunSchema);
