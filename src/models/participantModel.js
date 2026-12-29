const mongoose = require('mongoose');

/** Someone in a contest: at its real time, or later in a virtual one. */
const participantSchema = new mongoose.Schema({
    contestId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    kind: { type: String, enum: ['official', 'virtual'], required: true },
    /** Of a virtual one */
    startedAt: Date,
    /**
     * Calculated from the submissions. All times are milliseconds after the start. `wrong` are the
     * tries before the problem was solved. With the times, standings of any moment can be shown.
     */
    results: [{ _id: false, problemId: String, solvedAt: Number, wrong: [Number] }],
    /** Goes up when results are saved, so that older ones can't replace newer ones */
    version: { type: Number, default: 0 },
    /** Why this user is not in the standings */
    disqualified: String
}, { timestamps: true });

participantSchema.index({ contestId: 1, kind: 1, userId: 1 }, { unique: true });
participantSchema.index({ userId: 1, contestId: 1 });

module.exports = mongoose.model('Participant', participantSchema);
