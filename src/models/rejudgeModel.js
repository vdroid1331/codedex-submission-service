const { LANGUAGES, VERDICTS } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

/** One request to judge submissions again: one of them, or many of a problem. */
const rejudgeSchema = new mongoose.Schema({
    problemId: { type: String, required: true },
    /** For only one */
    submissionId: String,
    status: { type: String, enum: VERDICTS },
    language: { type: String, enum: LANGUAGES },
    actorId: { type: String, required: true },
    total: { type: Number, required: true },
    /** The last submission that was queued, to go on from there after a restart */
    lastId: mongoose.Schema.Types.ObjectId,
    done: { type: Number, default: 0 },
    /** Those with another verdict than before */
    changed: { type: Number, default: 0 },
    /** The judge couldn't run them, so their old verdict stays */
    failed: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Rejudge', rejudgeSchema);
