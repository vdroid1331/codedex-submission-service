const Interview = require('../models/interviewModel');
const Submission = require('../models/submissionModel');

const DUPLICATE_KEY = 11000; // MongoDB's code for breaking a unique index

class InterviewRepository {
    /** Returns null if the user has an open one already. */
    async create(interview) {
        try {
            return (await Interview.create({ ...interview, isOpen: true })).toObject();
        } catch(error) {
            if(error.code === DUPLICATE_KEY) return null;
            throw error;
        }
    }

    /** Null for those of others. */
    get(userId, id) {
        return Interview.findOne({ _id: id, userId }).lean();
    }

    getRunning(userId, now) {
        return Interview.findOne({ userId, isOpen: true, endsAt: { $gt: now } }).lean();
    }

    async closeExpired(userId, now) {
        await Interview.updateOne({ userId, isOpen: true, endsAt: { $lte: now } }, { isOpen: false });
    }

    async end(id, now) {
        await Interview.updateOne({ _id: id, isOpen: true, endsAt: { $gt: now } }, { isOpen: false, endsAt: now });
    }

    /** The first answer counts. */
    async finish(id, attemptId, now) {
        await Interview.updateOne({ _id: id, attemptId: { $exists: false } }, { attemptId });
        await this.end(id, now);
    }

    countSince(userId, since) {
        return Interview.countDocuments({ userId, startedAt: { $gt: since } });
    }

    async list(userId, { skip, limit }) {
        const [interviews, total] = await Promise.all([
            Interview.find({ userId }).sort({ startedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Interview.countDocuments({ userId })
        ]);
        return { interviews, total };
    }

    /** What was submitted in these interviews, oldest first. */
    getSubmissions(ids, { hasCode = false } = {}) {
        return Submission.find({ interviewId: { $in: ids.map(String) } }).select(`interviewId problemId language status passed total createdAt${hasCode ? ' code' : ''}`).sort({ _id: 1 }).lean();
    }
}

module.exports = InterviewRepository;
