const { LANGUAGES, MATCH_STATUSES } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

/** Two solutions of a contest that look alike. */
const matchSchema = new mongoose.Schema({
    contestId: { type: mongoose.Schema.Types.ObjectId, required: true },
    problemId: { type: String, required: true },
    language: { type: String, enum: LANGUAGES, required: true },
    similarity: { type: Number, required: true },
    /** In the order of their ids */
    userIds: [String],
    users: [{ _id: false, userId: String, username: String, submissionId: String }],
    status: { type: String, enum: MATCH_STATUSES, default: 'open' },
    disqualify: [String],
    reason: String,
    decidedBy: String,
    decidedAt: Date
});

matchSchema.index({ contestId: 1, problemId: 1, userIds: 1 });
matchSchema.index({ contestId: 1, status: 1, similarity: -1 });

module.exports = mongoose.model('Match', matchSchema);
