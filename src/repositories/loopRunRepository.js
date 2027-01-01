const LoopRun = require('../models/loopRunModel');

const DUPLICATE_KEY = 11000; // MongoDB's code for breaking a unique index

class LoopRunRepository {
    /** Returns null if the user has an open one already. */
    async create(run) {
        try {
            return (await LoopRun.create({ ...run, isOpen: true })).toObject();
        } catch(error) {
            if(error.code === DUPLICATE_KEY) return null;
            throw error;
        }
    }

    /** Null for those of others. */
    get(userId, id) {
        return LoopRun.findOne({ _id: id, userId }).lean();
    }

    /** Takes the round at `index`, once. The last one closes the run. Returns whether it was still free. */
    async takeRound(id, index, fields, { isLast }) {
        const changes = Object.fromEntries(Object.entries(fields).map(([name, value]) => [`rounds.${index}.${name}`, value]));
        const { modifiedCount } = await LoopRun.updateOne(
            { _id: id, isOpen: true, [`rounds.${index}.startedAt`]: { $exists: false }, [`rounds.${index}.isSkipped`]: { $exists: false } },
            { $set: { ...changes, ...(isLast && { isOpen: false }) } }
        );
        return modifiedCount > 0;
    }

    async end(id) {
        await LoopRun.updateOne({ _id: id }, { isOpen: false });
    }

    countSince(userId, since) {
        return LoopRun.countDocuments({ userId, startedAt: { $gt: since } });
    }

    async list(userId, { skip, limit }) {
        const [runs, total] = await Promise.all([
            LoopRun.find({ userId }).sort({ startedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), LoopRun.countDocuments({ userId })
        ]);
        return { runs, total };
    }
}

module.exports = LoopRunRepository;
