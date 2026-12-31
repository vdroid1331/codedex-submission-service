const { TIME_ZONE } = require('codedex-shared/contracts');

const Attempt = require('../models/attemptModel');

const DUPLICATE_KEY = 11000; // MongoDB's code for breaking a unique index
const DAY = { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: TIME_ZONE } };

class AttemptRepository {
    async create(attempt) {
        return (await Attempt.create(attempt)).toObject();
    }

    /** Those of a timed test. The ones that are there already stay as they are. */
    async addMissing(attempts) {
        try {
            await Attempt.insertMany(attempts, { ordered: false });
        } catch(error) {
            if(error.code !== DUPLICATE_KEY) throw error;
        }
    }

    /** Null for those of others. */
    get(userId, id) {
        return Attempt.findOne({ _id: id, userId }).lean();
    }

    async list({ userId, problemId, skip, limit }) {
        const filter = { userId, ...(problemId && { problemId }) };
        const [attempts, total] = await Promise.all([
            Attempt.find(filter).select('-answer').sort({ _id: -1 }).skip(skip).limit(limit).lean(), Attempt.countDocuments(filter)
        ]);
        return { attempts, total };
    }

    async reveal(id, now) {
        await Attempt.updateOne({ _id: id, revealedAt: { $exists: false } }, { revealedAt: now });
    }

    async setChecklist(id, checklist) {
        await Attempt.updateOne({ _id: id }, { checklist });
    }

    /** Which of these problems the user has seen the answer of since then. */
    getRevealed(userId, problemIds, since) {
        return Attempt.distinct('problemId', { userId, problemId: { $in: problemIds }, revealedAt: { $gte: since } });
    }

    /** One entry for each problem the user has answered: [{ _id: problemId, isSolved, isWritten }]. */
    getProblems(userId) {
        return Attempt.aggregate([
            { $match: { userId } }, { $group: { _id: '$problemId', isSolved: { $max: '$isSolve' }, isWritten: { $max: { $eq: ['$kind', 'written'] } } } }
        ]);
    }

    /** For each day with answers: [{ _id: day, count, solved }]. */
    countPerDay(userId) {
        return Attempt.aggregate([{ $match: { userId } }, { $group: { _id: DAY, count: { $sum: 1 }, solved: { $sum: { $cond: ['$isSolve', 1, 0] } } } }]);
    }
}

module.exports = AttemptRepository;
