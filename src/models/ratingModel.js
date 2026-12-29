const mongoose = require('mongoose');

/** The current rating of a user, whose id it has. */
const ratingSchema = new mongoose.Schema({
    _id: String,
    username: { type: String, required: true },
    rating: { type: Number, required: true },
    best: { type: Number, required: true },
    contests: { type: Number, required: true }
});
ratingSchema.index({ rating: -1, _id: 1 });

const ratingChangeSchema = new mongoose.Schema({
    contestId: { type: mongoose.Schema.Types.ObjectId, required: true },
    title: String,
    /** When the contest was */
    at: { type: Date, required: true },
    userId: { type: String, required: true },
    username: String,
    rank: Number,
    before: Number,
    after: Number
});
ratingChangeSchema.index({ contestId: 1, userId: 1 }, { unique: true });
ratingChangeSchema.index({ userId: 1, _id: -1 });

module.exports = { Rating: mongoose.model('Rating', ratingSchema), RatingChange: mongoose.model('RatingChange', ratingChangeSchema) };
