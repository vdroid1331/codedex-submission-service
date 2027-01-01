const { STORY_PARTS } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

/** Something a user has lived through, to tell in an interview. */
const storySchema = new mongoose.Schema({
    userId: { type: String, required: true },
    title: { type: String, required: true },
    ...Object.fromEntries(STORY_PARTS.map(part => [part, { type: String, default: '' }])),
    // The questions that it answers
    problemIds: { type: [String], default: [] }
}, { timestamps: true });

storySchema.index({ userId: 1, updatedAt: -1, _id: -1 });
storySchema.index({ userId: 1, problemIds: 1 });

module.exports = mongoose.model('Story', storySchema);
