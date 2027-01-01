const Story = require('../models/storyModel');

/** Every method needs the user, so that nobody gets to see a story of somebody else. */
class StoryRepository {
    async create(userId, story) {
        return (await Story.create({ ...story, userId })).toObject();
    }

    count(userId) {
        return Story.countDocuments({ userId });
    }

    get(userId, id) {
        return Story.findOne({ _id: id, userId }).lean();
    }

    /** Those changed last come first. */
    async list({ userId, problemId, skip, limit }) {
        const filter = { userId, ...(problemId && { problemIds: problemId }) };
        const [stories, total] = await Promise.all([Story.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Story.countDocuments(filter)]);
        return { stories, total };
    }

    save(userId, id, story) {
        return Story.findOneAndUpdate({ _id: id, userId }, { $set: story }, { returnDocument: 'after' }).lean();
    }

    async delete(userId, id) {
        return (await Story.deleteOne({ _id: id, userId })).deletedCount === 1;
    }
}

module.exports = StoryRepository;
