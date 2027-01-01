const mongoose = require('mongoose');

/** One answer to a question that the judge doesn't run. The problem service has checked it. */
const attemptSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    problemId: { type: String, required: true },
    kind: { type: String, enum: ['choice', 'written', 'page'], required: true },
    // Of the question, because some have other numbers every day
    day: String,
    // An Answer of codedex-shared
    answer: { type: mongoose.Schema.Types.Mixed, required: true },
    // Written answers have no verdict
    isRight: Boolean,
    // Whether the problem counts as solved with it: right, and not on a day on which the user saw the answer
    isSolve: { type: Boolean, required: true },
    // When the user got to see the right answer
    revealedAt: Date,
    // As it was when the answer was sent
    checklist: { type: [{ _id: false, text: String, isTicked: Boolean }], default: undefined },
    // Of a design: which estimates are close enough
    estimates: { type: [Boolean], default: undefined },
    // If it was in a timed test
    assessmentId: String
}, { timestamps: { createdAt: true, updatedAt: false } });

attemptSchema.index({ userId: 1, problemId: 1, _id: -1 });
attemptSchema.index({ userId: 1, createdAt: 1 });
// Marking a test again adds nothing
attemptSchema.index({ assessmentId: 1, problemId: 1 }, { unique: true, partialFilterExpression: { assessmentId: { $exists: true } } });

module.exports = mongoose.model('Attempt', attemptSchema);
