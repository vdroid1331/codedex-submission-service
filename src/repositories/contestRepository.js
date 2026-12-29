const { isJudged, SUBMISSION_STATUSES } = require('codedex-shared/contracts');
const { Types } = require('mongoose');

const Contest = require('../models/contestModel');
const Match = require('../models/matchModel');
const Participant = require('../models/participantModel');
const { Rating, RatingChange } = require('../models/ratingModel');
const Submission = require('../models/submissionModel');

const DUPLICATE_KEY = 11000; // MongoDB's code for breaking a unique index
const JUDGED = SUBMISSION_STATUSES.filter(isJudged);
const LISTS = {
    // What runs or comes next is first
    current: { filter: { isPublished: true, finishedAt: { $exists: false } }, sort: { startsAt: 1, _id: 1 } },
    past: { filter: { isPublished: true, finishedAt: { $exists: true } }, sort: { startsAt: -1, _id: -1 } },
    admin: { filter: {}, sort: { startsAt: -1, _id: -1 } }
};

const page = async (model, filter, sort, { skip, limit }) => {
    const [items, total] = await Promise.all([model.find(filter).sort(sort).skip(skip).limit(limit).lean(), model.countDocuments(filter)]);
    return { items, total };
};

class ContestRepository {

    // Contests

    listContests(list, range) {
        const { filter, sort } = LISTS[list];
        return page(Contest, filter, sort, range);
    }

    getContest(id) {
        return Contest.findById(id).lean();
    }

    newId() {
        return new Types.ObjectId();
    }

    createContest(contest) {
        return Contest.create(contest);
    }

    /** Returns null if this isn't the current version anymore. */
    saveContest(id, version, changes) {
        return Contest.findOneAndUpdate({ _id: id, version }, { $set: changes, $inc: { version: 1 } }, { returnDocument: 'after', runValidators: true }).lean();
    }

    /** Returns null if `condition` isn't true anymore. These changes don't get in the way of someone who edits the contest. */
    updateContest(id, condition, changes) {
        return Contest.findOneAndUpdate({ _id: id, ...condition }, changes, { returnDocument: 'after' }).lean();
    }

    /** Only a draft. */
    async deleteContest(id) {
        const { deletedCount } = await Contest.deleteOne({ _id: id, isPublished: false });
        if(deletedCount > 0) await Participant.deleteMany({ contestId: id });
        return deletedCount > 0;
    }

    /** Those that start before `until`, and whose participants don't know that yet. */
    findStarting(until) {
        return Contest.find({ isPublished: true, startsAt: { $gt: new Date(), $lte: until }, $expr: { $ne: ['$startsAt', '$remindedFor'] } }).lean();
    }

    /** Those that are over by the clock, but not finished. */
    findEnded(before) {
        return Contest.find({ isPublished: true, finishedAt: { $exists: false }, endsAt: { $lt: before } }).lean();
    }

    /** Those with work that should be in the queue. */
    findUnfinishedWork() {
        return Contest.find({ finishedAt: { $exists: true }, $or: [{ comparedAt: { $exists: false } }, { ratings: 'running' }] }).lean();
    }

    /** Where results are still secret. */
    async getOpenIds() {
        return (await Contest.find({ isPublished: true, finishedAt: { $exists: false }, startsAt: { $lte: new Date() } }).select('_id').lean()).map(({ _id }) => String(_id));
    }

    /** The ids of the problems in those. */
    getOpenProblemIds() {
        return Contest.distinct('problems.problemId', { isPublished: true, finishedAt: { $exists: false }, startsAt: { $lte: new Date() } });
    }

    /** Also those that are over. */
    findStartedWith(problemId, now) {
        return Contest.find({ isPublished: true, startsAt: { $lte: now }, 'problems.problemId': problemId }).lean();
    }

    findRunningWith(problemId, now) {
        return Contest.find({ isPublished: true, startsAt: { $lte: now }, endsAt: { $gt: now }, 'problems.problemId': problemId }).lean();
    }

    // Participants

    getParticipant(id) {
        return Participant.findById(id).lean();
    }

    findParticipant(contestId, userId, kind) {
        return Participant.findOne({ contestId, userId, kind }).lean();
    }

    findParticipants(contestId, userIds) {
        return Participant.find({ contestId, kind: 'official', ...(userIds && { userId: { $in: userIds } }) }).lean();
    }

    getParticipantIds(contestId) {
        return Participant.distinct('userId', { contestId, kind: 'official' });
    }

    /** Twice has no effect. */
    async register(contestId, { id: userId, username }) {
        try {
            await Participant.updateOne({ contestId, userId, kind: 'official' }, { $setOnInsert: { username } }, { upsert: true });
        } catch(error) {
            if(error.code !== DUPLICATE_KEY) throw error; // two clicks at once
        }
    }

    async unregister(contestId, userId) {
        await Participant.deleteOne({ contestId, userId, kind: 'official' });
    }

    /** A new one each time, so that submissions of an earlier virtual contest don't count. */
    async startVirtual(contestId, { id: userId, username }, startedAt) {
        await Participant.deleteOne({ contestId, userId, kind: 'virtual' });
        try {
            return (await Participant.create({ contestId, userId, username, kind: 'virtual', startedAt })).toObject();
        } catch(error) {
            if(error.code !== DUPLICATE_KEY) throw error;
            return this.findParticipant(contestId, userId, 'virtual');
        }
    }

    async countParticipants(contestIds) {
        const counts = await Participant.aggregate([{ $match: { contestId: { $in: contestIds }, kind: 'official' } }, { $group: { _id: '$contestId', count: { $sum: 1 } } }]);
        return new Map(counts.map(({ _id, count }) => [String(_id), count]));
    }

    /** Which of these contests the user is in. */
    async getRegistered(contestIds, userId) {
        const found = await Participant.find({ contestId: { $in: contestIds }, userId, kind: 'official' }).select('contestId').lean();
        return new Set(found.map(({ contestId }) => String(contestId)));
    }

    /** Returns null if somebody else saved newer results in the meantime. */
    saveResults(id, version, results) {
        return Participant.findOneAndUpdate({ _id: id, version }, { results, version: version + 1 }, { returnDocument: 'after' }).lean();
    }

    async setDisqualified(contestId, userId, reason) {
        await Participant.updateOne({ contestId, userId, kind: 'official' }, reason ? { disqualified: reason } : { $unset: { disqualified: 1 } });
    }

    // Submissions

    getJudged(participantId) {
        return Submission.find({ participantId: String(participantId), status: { $in: JUDGED } }).select('problemId status contestMs').sort({ contestMs: 1, _id: 1 }).lean();
    }

    countTries(participantId, problemId) {
        return Submission.countDocuments({ participantId: String(participantId), problemId });
    }

    hasUnjudged(contestId) {
        return Submission.exists({ contestId: String(contestId), status: { $nin: JUDGED } });
    }

    /** The last accepted submission of each of these participants: [{ userId, submissionId, code }]. */
    async getSolutions(contestId, participantIds, problemId, language) {
        return Submission.aggregate([
            { $match: { contestId: String(contestId), participantId: { $in: participantIds }, problemId, language, status: 'AC' } },
            { $sort: { _id: 1 } },
            { $group: { _id: '$userId', submissionId: { $last: { $toString: '$_id' } }, code: { $last: '$code' } } },
            { $project: { _id: 0, userId: '$_id', submissionId: 1, code: 1 } },
            { $sort: { userId: 1 } }
        ]);
    }

    getCodes(ids) {
        return Submission.find({ _id: { $in: ids } }).select('code createdAt').lean();
    }

    // Matches between solutions

    /** Those that are there already stay as they are, with what was decided. */
    async addMatches(matches) {
        if(matches.length === 0) return;
        await Match.bulkWrite(matches.map(({ contestId, problemId, language, userIds, ...rest }) => ({
            updateOne: { filter: { contestId, problemId, language, userIds }, update: { $setOnInsert: rest }, upsert: true }
        })));
    }

    listMatches(contestId, status, range) {
        return page(Match, { contestId, ...(status && { status }) }, { similarity: -1, _id: 1 }, range);
    }

    getMatch(contestId, id) {
        return Match.findOne({ _id: id, contestId }).lean();
    }

    saveDecision(id, decision) {
        return Match.findOneAndUpdate({ _id: id }, decision, { returnDocument: 'after' }).lean();
    }

    countOpenMatches(contestId) {
        return Match.countDocuments({ contestId, status: 'open' });
    }

    /** A match that this user was disqualified for, if there is one. */
    findDisqualifying(contestId, userId) {
        return Match.findOne({ contestId, disqualify: userId }).lean();
    }

    // Ratings

    listRatings(range) {
        return page(Rating, {}, { rating: -1, _id: 1 }, range);
    }

    countBetter(rating) {
        return Rating.countDocuments({ rating: { $gt: rating } });
    }

    getRatings(userIds) {
        return Rating.find({ _id: { $in: userIds } }).lean();
    }

    listChanges(userId, range) {
        return page(RatingChange, { userId }, { _id: -1 }, range);
    }

    getChanges(contestId, userIds) {
        return RatingChange.find({ contestId, ...(userIds && { userId: { $in: userIds } }) }).lean();
    }

    async replaceChanges(contestId, changes) {
        await RatingChange.deleteMany({ contestId });
        await RatingChange.insertMany(changes);
    }

    /** Has the same effect if it is done again. */
    async applyChanges(changes) {
        if(changes.length === 0) return;
        const counts = await RatingChange.aggregate([{ $match: { userId: { $in: changes.map(({ userId }) => userId) } } }, { $group: { _id: '$userId', count: { $sum: 1 } } }]);
        const contests = new Map(counts.map(({ _id, count }) => [_id, count]));
        await Rating.bulkWrite(changes.map(({ userId, username, after }) => ({
            updateOne: { filter: { _id: userId }, update: { $set: { username, rating: after, contests: contests.get(userId) }, $max: { best: after } }, upsert: true }
        })));
    }
}

module.exports = ContestRepository;
