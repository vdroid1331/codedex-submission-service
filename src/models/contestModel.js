const { DIFFICULTIES } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

const contestSchema = new mongoose.Schema({
    title: { type: String, required: true },
    description: { type: String, default: '' },
    startsAt: { type: Date, required: true },
    /** Follows from the two others, for queries */
    endsAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true },
    freezeMinutes: { type: Number, default: 0 },
    penaltyMinutes: { type: Number, default: 5 },
    isRated: { type: Boolean, default: true },
    /** With a copy of what lists show, from when the contest was last saved */
    problems: [{
        _id: false, problemId: { type: String, required: true }, points: { type: Number, required: true },
        title: String, slug: String, difficulty: { type: String, enum: DIFFICULTIES }, authorId: String, isReserved: Boolean
    }],
    announcements: [{ _id: false, text: String, at: Date }],
    isPublished: { type: Boolean, default: false },
    /** Goes up with each change, so that two people can't overwrite each other */
    version: { type: Number, default: 1 },
    /** The start that participants were reminded of. It can still be moved */
    remindedFor: Date,
    /** Everything is judged, and the standings are final */
    finishedAt: Date,
    /** Solutions were compared with each other */
    comparedAt: Date,
    ratings: { type: String, enum: ['none', 'running', 'done'], default: 'none' },
    /** The new ratings were calculated, and only have to be copied to the users */
    hasRatingChanges: { type: Boolean, default: false }
}, { timestamps: true });

contestSchema.index({ isPublished: 1, finishedAt: 1, startsAt: 1 });

module.exports = mongoose.model('Contest', contestSchema);
