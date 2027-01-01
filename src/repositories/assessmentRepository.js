const Assessment = require('../models/assessmentModel');

const DUPLICATE_KEY = 11000; // MongoDB's code for breaking a unique index

class AssessmentRepository {
    /** Returns null if the user has an open one already. */
    async create(assessment) {
        try {
            return (await Assessment.create({ ...assessment, isOpen: true })).toObject();
        } catch(error) {
            if(error.code === DUPLICATE_KEY) return null;
            throw error;
        }
    }

    /** Null for those of others. */
    get(userId, id) {
        return Assessment.findOne({ _id: id, userId }).lean();
    }

    getMany(userId, ids) {
        return Assessment.find({ _id: { $in: ids }, userId }).lean();
    }

    /** Only if the round it was made for could not start. */
    async delete(id) {
        await Assessment.deleteOne({ _id: id });
    }

    getRunning(userId, now) {
        return Assessment.findOne({ userId, isOpen: true, endsAt: { $gt: now } }).lean();
    }

    /** Whose time is over, or which was ended, but whose answers nobody has checked yet. */
    findUnmarked(userId, now) {
        return Assessment.find({ userId, markedAt: { $exists: false }, $or: [{ isOpen: false }, { endsAt: { $lte: now } }] }).lean();
    }

    /** Returns whether it was still possible. */
    async saveAnswer(userId, id, { problemId, answer, isFlagged }, now) {
        const changes = answer ? { $set: { 'questions.$.answer': answer, 'questions.$.isFlagged': isFlagged } } : { $set: { 'questions.$.isFlagged': isFlagged }, $unset: { 'questions.$.answer': 1 } };
        const { matchedCount } = await Assessment.updateOne({ _id: id, userId, isOpen: true, endsAt: { $gt: now }, 'questions.problemId': problemId }, changes);
        return matchedCount > 0;
    }

    /** From here on, no answer changes any more. Returns it as it is then. */
    async close(id, now) {
        await Assessment.updateOne({ _id: id, isOpen: true }, [{ $set: { isOpen: false, endsAt: { $min: ['$endsAt', now] } } }], { updatePipeline: true });
        return Assessment.findById(id).lean();
    }

    async saveMarks(id, { questions, score, markedAt }) {
        await Assessment.updateOne({ _id: id, markedAt: { $exists: false } }, { questions, score, markedAt });
    }

    async list(userId, { skip, limit }) {
        const [assessments, total] = await Promise.all([
            Assessment.find({ userId }).sort({ startedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Assessment.countDocuments({ userId })
        ]);
        return { assessments, total };
    }

    /** Which of these problems were in a test that the user could look through since then. */
    async getRevealed(userId, problemIds, since) {
        const found = await Assessment.distinct('questions.problemId', { userId, markedAt: { $gte: since }, 'questions.problemId': { $in: problemIds } });
        return found.filter(id => problemIds.includes(id));
    }
}

module.exports = AssessmentRepository;
