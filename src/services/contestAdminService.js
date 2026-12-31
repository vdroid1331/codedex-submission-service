const { MAX_ANNOUNCEMENTS } = require('codedex-shared/contracts');
const { BadRequestError, ConflictError, NotFoundError } = require('codedex-shared/server');
const { isDeepStrictEqual } = require('util');

const { labelOf, MINUTE_MS, phaseOf } = require('../utils/contestTime');
const { findSharedLines } = require('../utils/similarity');
const toPagination = require('../utils/toPagination');
const { toProblems, toSummary } = require('./contestService');

const DEFAULT_START_MS = 7 * 24 * 60 * MINUTE_MS;

/** What organizers do. Every change is written to the audit log first. */
class ContestAdminService {
    constructor({ contestRepository, standingsService, fetchContestProblem, queueRatings, audit, notify }) {
        this.contestRepository = contestRepository;
        this.standingsService = standingsService;
        this.fetchContestProblem = fetchContestProblem;
        this.queueRatings = queueRatings;
        this.audit = audit;
        this.notify = notify;
    }

    async list({ page, limit }) {
        const { items, total } = await this.contestRepository.listContests('admin', { skip: (page - 1) * limit, limit });
        const counts = await this.contestRepository.countParticipants(items.map(({ _id }) => _id));
        return {
            contests: items.map(contest => ({ ...toSummary(contest, counts.get(String(contest._id))), isPublished: contest.isPublished })),
            pagination: toPagination(page, limit, total)
        };
    }

    async get(id) {
        const contest = await this.#read(id);
        const [counts, openMatches] = await Promise.all([this.contestRepository.countParticipants([contest._id]), this.contestRepository.countOpenMatches(id)]);
        const { version, description, freezeMinutes, penaltyMinutes, isPublished, announcements, comparedAt, ratings } = contest;
        return {
            ...toSummary(contest, counts.get(id)), version, description, freezeMinutes, penaltyMinutes, isPublished,
            problems: toProblems(contest).map((problem, i) => ({ ...problem, isReserved: Boolean(contest.problems[i].isReserved) })),
            announcements: announcements.map(({ text, at }) => ({ text, at: at.toISOString() })).reverse(),
            missing: findMissing(contest),
            isCompared: Boolean(comparedAt), openMatches, ratings
        };
    }

    async create(user, { title }) {
        // Next week, at a full hour
        const startsAt = new Date(Math.ceil((Date.now() + DEFAULT_START_MS) / (60 * MINUTE_MS)) * 60 * MINUTE_MS);
        const contest = { _id: this.contestRepository.newId(), title, startsAt, endsAt: new Date(startsAt.getTime() + 90 * MINUTE_MS), durationMinutes: 90 };
        await this.audit({ actorId: user.id, action: 'contest.create', target: `contest:${contest._id}`, after: { title }, ip: user.ip });
        const { id } = await this.contestRepository.createContest(contest);
        return this.get(id);
    }

    async save(user, id, { baseVersion, problems: items, startsAt: startText, ...fields }) {
        const contest = await this.#open(id, baseVersion);
        const startsAt = new Date(startText);
        const endsAt = new Date(startsAt.getTime() + fields.durationMinutes * MINUTE_MS);
        const hasStarted = contest.isPublished && phaseOf(contest) !== 'upcoming';
        if(hasStarted) checkOnlyExtended(contest, { ...fields, startsAt, problems: items });

        const problems = hasStarted ? contest.problems : await this.#describeProblems(items);
        const next = { ...contest, ...fields, startsAt, endsAt, problems };
        if(contest.isPublished && !hasStarted) checkComplete(next);

        const before = {}, after = {};
        for(const name of ['title', 'description', 'startsAt', 'durationMinutes', 'freezeMinutes', 'penaltyMinutes', 'isRated']) {
            if(!isDeepStrictEqual(contest[name], next[name])) [before[name], after[name]] = [clip(contest[name]), clip(next[name])];
        }
        const listOf = list => list.map(({ problemId, points }) => ({ problemId, points }));
        if(!isDeepStrictEqual(listOf(contest.problems), listOf(problems))) [before.problems, after.problems] = [listOf(contest.problems), listOf(problems)];

        await this.audit({ actorId: user.id, action: 'contest.save', target: `contest:${id}`, before, after, ip: user.ip });
        const saved = await this.contestRepository.saveContest(id, baseVersion, { ...fields, startsAt, endsAt, problems });
        if(!saved) throw tooLate();
        if(hasStarted) await this.standingsService.rebuild(saved); // the freeze has moved with the end
        return this.get(id);
    }

    async setPublished(user, id, { baseVersion, isPublished }) {
        const contest = await this.#open(id, baseVersion);
        let changes = { isPublished };
        if(isPublished) {
            // They could have been archived since they were added
            const problems = await this.#describeProblems(contest.problems);
            checkComplete({ ...contest, problems });
            changes = { isPublished, problems };
        } else if(contest.isPublished && phaseOf(contest) !== 'upcoming') {
            throw new ConflictError('This contest has started, so it can\'t be hidden anymore');
        }
        await this.audit({
            actorId: user.id, action: isPublished ? 'contest.publish' : 'contest.unpublish', target: `contest:${id}`,
            before: { isPublished: contest.isPublished }, after: { isPublished }, ip: user.ip
        });
        if(!await this.contestRepository.saveContest(id, baseVersion, changes)) throw tooLate();
        return this.get(id);
    }

    async delete(user, id) {
        const { title, isPublished } = await this.#read(id);
        if(isPublished) throw new ConflictError('Only a draft can be deleted');
        await this.audit({ actorId: user.id, action: 'contest.delete', target: `contest:${id}`, before: { title }, ip: user.ip });
        if(!await this.contestRepository.deleteContest(id)) throw tooLate();
    }

    async announce(user, id, { text }) {
        const contest = await this.#read(id);
        if(!contest.isPublished || contest.finishedAt) throw new ConflictError('Only a contest that is coming or running can have announcements');
        const full = new ConflictError(`A contest can have at most ${MAX_ANNOUNCEMENTS} announcements`);
        if(contest.announcements.length >= MAX_ANNOUNCEMENTS) throw full;
        await this.audit({ actorId: user.id, action: 'contest.announce', target: `contest:${id}`, after: { text }, ip: user.ip });
        const isFree = { [`announcements.${MAX_ANNOUNCEMENTS - 1}`]: { $exists: false } };
        if(!await this.contestRepository.updateContest(id, isFree, { $push: { announcements: { text, at: new Date() } } })) throw full;
        this.notify(this.contestRepository.getParticipantIds(id), { kind: 'announcement', contestId: id, title: contest.title, text });
        return this.get(id);
    }

    async listMatches(id, { status, page, limit }) {
        const contest = await this.#read(id);
        const { items, total } = await this.contestRepository.listMatches(id, status, { skip: (page - 1) * limit, limit });
        return { matches: this.#describeMatches(contest, items), pagination: toPagination(page, limit, total) };
    }

    async getMatch(id, matchId) {
        const contest = await this.#read(id);
        const match = await this.#readMatch(id, matchId);
        const ids = match.users.map(({ submissionId }) => submissionId);
        const found = await this.contestRepository.getCodes(ids);
        const submissions = ids.map(id => found.find(({ _id }) => String(_id) === id));
        const lines = findSharedLines(submissions.map(submission => submission?.code ?? ''), match.language);
        return {
            ...this.#describeMatches(contest, [match])[0],
            solutions: submissions.map((submission, i) => ({ code: submission?.code ?? '', lines: lines[i], submittedAt: submission?.createdAt.toISOString() ?? '' }))
        };
    }

    /** For the AI service: only the code, so that nobody's name gets to a model. */
    async getMatchSource(id, matchId) {
        const { problemId, language, similarity, solutions } = await this.getMatch(id, matchId);
        return { problemId, language, similarity, codes: solutions.map(({ code }) => code) };
    }

    /** Can be decided again, until the ratings depend on it. */
    async decideMatch(user, id, matchId, { disqualify, reason }) {
        const contest = await this.#read(id);
        const match = await this.#readMatch(id, matchId);
        if(contest.ratings !== 'none') throw new ConflictError('The ratings were already changed, so this can\'t be decided anymore');
        if(!disqualify.every(userId => match.userIds.includes(userId))) throw new BadRequestError('Only the two users of this match can be disqualified');

        const status = disqualify.length > 0 ? 'confirmed' : 'cleared';
        await this.audit({
            actorId: user.id, action: `contest.${status === 'confirmed' ? 'disqualify' : 'clear-match'}`, target: `contest:${id}`,
            before: { status: match.status, disqualify: match.disqualify }, after: { match: matchId, users: match.users.map(({ username }) => username), disqualify, ...(reason && { reason }) }, ip: user.ip
        });
        await this.contestRepository.saveDecision(matchId, { status, disqualify, reason, decidedBy: user.username ?? user.id, decidedAt: new Date() });
        for(const userId of match.userIds) {
            // There can be other matches with the same user
            const other = await this.contestRepository.findDisqualifying(id, userId);
            const before = await this.contestRepository.findParticipant(id, userId, 'official');
            await this.contestRepository.setDisqualified(id, userId, other?.reason);
            if(Boolean(before?.disqualified) !== Boolean(other)) {
                this.notify([userId], { kind: 'disqualified', contestId: id, title: contest.title, ...(other && { reason: other.reason }) });
            }
        }
        await this.standingsService.rebuild(contest);
        return this.getMatch(id, matchId);
    }

    /** Changes the ratings, in the background. Only after a person has looked at all matches. */
    async startRatings(user, id) {
        const contest = await this.#read(id);
        if(!contest.isRated) throw new ConflictError('This contest doesn\'t count for ratings');
        if(!contest.finishedAt || !contest.comparedAt) throw new ConflictError('The results are not final yet');
        if(contest.ratings !== 'none') throw new ConflictError('The ratings were already changed');
        const open = await this.contestRepository.countOpenMatches(id);
        if(open > 0) throw new ConflictError(`Decide about the ${open} open ${open === 1 ? 'match' : 'matches'} first`);
        await this.audit({ actorId: user.id, action: 'contest.rate', target: `contest:${id}`, ip: user.ip });
        if(!await this.contestRepository.updateContest(id, { ratings: 'none' }, { ratings: 'running' })) throw new ConflictError('The ratings were already changed');
        await this.queueRatings(id);
        return this.get(id);
    }

    #describeMatches(contest, matches) {
        return matches.map(({ _id, problemId, language, similarity, users, status, disqualify, reason, decidedBy, decidedAt }) => ({
            id: String(_id), problemId, label: labelOf(contest.problems.findIndex(problem => problem.problemId === problemId)), language,
            similarity: Math.round(similarity * 100), status,
            users: users.map(({ userId, username, submissionId }) => ({ userId, username, submissionId, isDisqualified: disqualify.includes(userId) })),
            ...(decidedAt && { reason, decidedBy, decidedAt: decidedAt.toISOString() })
        }));
    }

    async #readMatch(id, matchId) {
        const match = await this.contestRepository.getMatch(id, matchId);
        if(!match) throw new NotFoundError('Match', matchId);
        return match;
    }

    /** With what lists show. Fails if a problem isn't ready for users. */
    #describeProblems(items) {
        return Promise.all(items.map(async ({ problemId, points }) => {
            try {
                return { problemId, points, ...(await this.fetchContestProblem(problemId)).info };
            } catch(error) {
                if(error instanceof NotFoundError) throw new BadRequestError(`Problem ${problemId} is no problem with code that is published or reserved for a contest`);
                throw error;
            }
        }));
    }

    async #read(id) {
        const contest = await this.contestRepository.getContest(id);
        if(!contest) throw new NotFoundError('Contest', id);
        return contest;
    }

    async #open(id, baseVersion) {
        const contest = await this.#read(id);
        if(contest.version !== baseVersion) throw tooLate();
        return contest;
    }
}

const tooLate = () => new ConflictError('Somebody else changed this contest in the meantime. Load it again to go on.');
const clip = value => typeof value === 'string' && value.length > 300 ? `${value.slice(0, 300)}…` : value;

function findMissing({ problems, startsAt, isPublished }) {
    if(isPublished) return [];
    return [...(problems.length === 0 ? ['Add a problem'] : []), ...(startsAt <= new Date() ? ['Choose a start in the future'] : [])];
}

function checkComplete(contest) {
    const missing = findMissing({ ...contest, isPublished: false });
    if(missing.length > 0) throw new ConflictError(`This contest isn't ready: ${missing.join('. ')}`, { missing });
}

/** It has to stay fair for those who are in it: only the texts can change, and there can be more time. */
function checkOnlyExtended(contest, next) {
    const listOf = ({ problems }) => problems.map(({ problemId, points }) => [problemId, points]);
    const isSame = ['freezeMinutes', 'penaltyMinutes', 'isRated'].every(name => contest[name] === next[name])
        && contest.startsAt.getTime() === next.startsAt.getTime() && isDeepStrictEqual(listOf(contest), listOf(next));
    if(!isSame) throw new ConflictError('This contest has started. Only its title, its description and a later end can be changed.');
    if(next.durationMinutes < contest.durationMinutes) throw new ConflictError('A contest that has started can\'t be made shorter');
    if(next.durationMinutes > contest.durationMinutes && phaseOf(contest) !== 'running') throw new ConflictError('This contest is already over');
}

module.exports = ContestAdminService;
