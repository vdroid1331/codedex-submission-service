const { VERDICTS } = require('codedex-shared/contracts');
const { Types } = require('mongoose');

const Rejudge = require('../models/rejudgeModel');
const Submission = require('../models/submissionModel');

const HOUR_MS = 60 * 60 * 1000;

/** Ids start with the time, so this finds submissions by date with the index that is always there. */
const idAt = date => Types.ObjectId.createFromTime(Math.floor(date.getTime() / 1000));

function toFilter({ userId, problemId, status, language, from, to }) {
    const filter = {};
    if(userId) filter.userId = userId;
    if(problemId) filter.problemId = problemId;
    if(status) filter.status = status;
    if(language) filter.language = language;
    if(from || to) filter._id = { ...(from && { $gte: idAt(new Date(from)) }), ...(to && { $lt: idAt(new Date(to)) }) };
    return filter;
}

/** Of a rejudge. Without a verdict, there is nothing to judge again. */
const toRejudgeFilter = ({ submissionId, problemId, status, language }) => ({
    ...toFilter({ problemId, language }), status: status ?? { $in: VERDICTS }, ...(submissionId && { _id: submissionId })
});

class AdminRepository {

    async listSubmissions(query, { skip, limit }) {
        const filter = toFilter(query);
        const [submissions, total] = await Promise.all([
            Submission.find(filter).select('-code -message').sort({ _id: -1 }).skip(skip).limit(limit),
            Submission.countDocuments(filter)
        ]);
        return { submissions, total };
    }

    getSubmission(id) {
        return Submission.findById(id);
    }

    countForRejudge(query) {
        return Submission.countDocuments(toRejudgeFilter(query));
    }

    createRejudge(data) {
        return Rejudge.create(data);
    }

    getRejudge(id) {
        return Rejudge.findById(id);
    }

    async listRejudges({ skip, limit }) {
        const [rejudges, total] = await Promise.all([Rejudge.find().sort({ _id: -1 }).skip(skip).limit(limit), Rejudge.countDocuments()]);
        return { rejudges, total };
    }

    /** Those made after the rejudge was asked for already use the new tests. */
    nextForRejudge(rejudge, limit) {
        const filter = toRejudgeFilter(rejudge);
        if(!rejudge.submissionId) filter._id = { $lte: rejudge._id, ...(rejudge.lastId && { $gt: rejudge.lastId }) };
        else if(rejudge.lastId) return [];
        return Submission.find(filter).sort({ _id: 1 }).limit(limit);
    }

    async markForRejudge(ids, rejudgeId) {
        await Submission.updateMany({ _id: { $in: ids } }, { rejudgeId });
    }

    async updateRejudge(id, update) {
        await Rejudge.updateOne({ _id: id }, update);
    }

    /** Returns the submission as it was before, or null if this result was already saved or is out of date. */
    saveNewVerdict(id, rejudgeId, result) {
        // Only accepted ones have a memory, so that of the old verdict may have to go
        const hasNoMemory = result.status && result.memoryKb === undefined;
        const $unset = { rejudgeId: 1, ...(hasNoMemory && { memoryKb: 1 }) };
        return Submission.findOneAndUpdate({ _id: id, rejudgeId }, { ...result, $unset }, { returnDocument: 'before', runValidators: true });
    }

    async getStats(now) {
        const day = { _id: { $gte: idAt(new Date(now - 24 * HOUR_MS)) } };
        const week = { _id: { $gte: idAt(new Date(now - 7 * 24 * HOUR_MS)) } };
        const countUsers = async filter => (await Submission.aggregate([{ $match: filter }, { $group: { _id: '$userId' } }, { $count: 'count' }]))[0]?.count ?? 0;
        const [hours, verdicts, times, users, weekUsers] = await Promise.all([
            Submission.aggregate([{ $match: day }, { $group: { _id: { $dateTrunc: { date: '$createdAt', unit: 'hour' } }, count: { $sum: 1 } } }]),
            Submission.aggregate([{ $match: { ...day, status: { $in: VERDICTS } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
            Submission.aggregate([
                { $match: { ...day, judgedAt: { $exists: true } } },
                { $group: { _id: null, p95: { $percentile: { input: { $subtract: ['$judgedAt', '$createdAt'] }, p: [0.95], method: 'approximate' } } } }
            ]),
            countUsers(day),
            countUsers(week)
        ]);
        const counts = new Map(hours.map(({ _id, count }) => [_id.getTime(), count]));
        const thisHour = Math.floor(now / HOUR_MS) * HOUR_MS;
        return {
            perHour: Array.from({ length: 24 }, (_, i) => {
                const hour = thisHour - (23 - i) * HOUR_MS;
                return { hour: new Date(hour).toISOString(), count: counts.get(hour) ?? 0 };
            }),
            verdicts: Object.fromEntries(verdicts.map(({ _id, count }) => [_id, count])),
            activeUsers: { day: users, week: weekUsers },
            p95Ms: times[0]?.p95[0] ?? undefined
        };
    }
}

module.exports = AdminRepository;
