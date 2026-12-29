const { MAX_CONTEST_TRIES } = require('codedex-shared/contracts');
const { BadRequestError, ConflictError, ForbiddenError, hasPermission, NotFoundError } = require('codedex-shared/server');

const { labelOf, phaseOf, virtualEnd } = require('../utils/contestTime');
const toPagination = require('../utils/toPagination');

/** With any of these, somebody could look up problems or solutions of others. */
const KNOWS_TOO_MUCH = ['contest:manage', 'problem:update:any', 'submission:read:any'];

/** Contests as participants and visitors see them. */
class ContestService {
    constructor({ contestRepository, standingsService, fetchContestProblem }) {
        this.contestRepository = contestRepository;
        this.standingsService = standingsService;
        this.fetchContestProblem = fetchContestProblem;
    }

    async list(user, { list, page, limit }) {
        const { items, total } = await this.contestRepository.listContests(list, { skip: (page - 1) * limit, limit });
        const ids = items.map(({ _id }) => _id);
        const [counts, registered] = await Promise.all([
            this.contestRepository.countParticipants(ids), user && this.contestRepository.getRegistered(ids, user.id)
        ]);
        return {
            contests: items.map(contest => ({
                ...toSummary(contest, counts.get(String(contest._id))), ...(registered && { isRegistered: registered.has(String(contest._id)) })
            })),
            pagination: toPagination(page, limit, total)
        };
    }

    async get(user, id) {
        const contest = await this.#read(id);
        const [counts, official, virtual] = await Promise.all([
            this.contestRepository.countParticipants([contest._id]),
            user && this.contestRepository.findParticipant(id, user.id, 'official'),
            user && this.contestRepository.findParticipant(id, user.id, 'virtual')
        ]);
        return {
            ...toSummary(contest, counts.get(id)),
            ...(user && { isRegistered: Boolean(official) }),
            now: new Date().toISOString(),
            description: contest.description, freezeMinutes: contest.freezeMinutes, penaltyMinutes: contest.penaltyMinutes,
            announcements: contest.announcements.map(({ text, at }) => ({ text, at: at.toISOString() })).reverse(),
            isRatingDone: contest.ratings === 'done',
            ...(maySeeProblems(user, contest, official) && { problems: toProblems(contest, [official, virtual]) }),
            ...(virtual && { virtual: { startedAt: virtual.startedAt.toISOString(), endsAt: virtualEnd(contest, virtual).toISOString() } }),
            ...(official?.disqualified && { disqualified: official.disqualified })
        };
    }

    /** Also while it runs. The time is the same for everyone. */
    async register(user, id) {
        const contest = await this.#read(id);
        if(!['upcoming', 'running'].includes(phaseOf(contest))) throw new ConflictError('This contest is over');
        if(KNOWS_TOO_MUCH.some(permission => hasPermission(user, permission))) {
            throw new ForbiddenError('Your role lets you see problems or solutions of others, so you can\'t take part. Once it is over, you can start a virtual contest.');
        }
        if(contest.problems.some(({ authorId }) => authorId === user.id)) throw new ForbiddenError('You wrote a problem of this contest, so you can\'t take part');
        checkName(user);
        await this.contestRepository.register(id, user);
        return this.get(user, id);
    }

    async unregister(user, id) {
        if(phaseOf(await this.#read(id)) !== 'upcoming') throw new ConflictError('This contest has already started');
        await this.contestRepository.unregister(id, user.id);
        return this.get(user, id);
    }

    /** Takes part in a past contest, with its time starting now. */
    async startVirtual(user, id) {
        const contest = await this.#read(id);
        if(phaseOf(contest) !== 'finished') throw new ConflictError('You can start a virtual contest once the real one is over');
        checkName(user);
        const before = await this.contestRepository.findParticipant(id, user.id, 'virtual');
        if(before && virtualEnd(contest, before) > new Date()) throw new ConflictError('Your virtual contest is still running');
        await this.contestRepository.startVirtual(id, user, new Date());
        return this.get(user, id);
    }

    /** The statement. Nobody else has it before the contest is over. */
    async getProblem(user, id, problemId) {
        const contest = await this.#read(id);
        findProblem(contest, problemId);
        const phase = phaseOf(contest);
        if(phase === 'upcoming') throw new ForbiddenError('This contest has not started yet');
        const official = await this.contestRepository.findParticipant(id, user.id, 'official');
        if(!maySeeProblems(user, contest, official)) throw new ForbiddenError('Register for this contest to see its problems');
        return (await this.fetchContestProblem(problemId)).problem;
    }

    /**
     * What a submission has to be saved with to count for a contest, or nothing. Throws if it can't
     * count. Only the time on this server matters.
     */
    async checkEntry(user, { problemId, contestId }, { isRun = false } = {}) {
        const now = new Date();
        if(!contestId) {
            if(!isRun) await this.#checkNotInContest(user, problemId, now);
            return undefined;
        }
        const contest = await this.#read(contestId);
        findProblem(contest, problemId);
        const phase = phaseOf(contest, now.getTime());
        if(phase === 'upcoming') throw new ConflictError('This contest has not started yet');
        if(phase === 'finishing') throw new ConflictError('This contest is over');

        const isRunning = phase === 'running';
        const participant = await this.contestRepository.findParticipant(contestId, user.id, isRunning ? 'official' : 'virtual');
        if(isRunning && !participant) throw new ForbiddenError('Register for this contest first');
        if(!isRunning && !(participant && now < virtualEnd(contest, participant))) {
            throw new ConflictError('This contest is over. You can still solve its problems on their own page.');
        }
        if(!isRun && await this.contestRepository.countTries(participant._id, problemId) >= MAX_CONTEST_TRIES) {
            throw new ConflictError(`You have used all ${MAX_CONTEST_TRIES} tries for this problem`);
        }
        return { contestId, participantId: String(participant._id), contestMs: now - (isRunning ? contest.startsAt : participant.startedAt) };
    }

    /** Otherwise, trying a problem on its own page first would save the penalty. */
    async #checkNotInContest(user, problemId, now) {
        for(const { _id, title } of await this.contestRepository.findRunningWith(problemId, now)) {
            if(await this.contestRepository.findParticipant(_id, user.id, 'official')) {
                throw new ConflictError(`This problem is part of "${title}", which you are in. Submit it there.`);
            }
        }
    }

    async getStandings(user, id, { virtual, ...paging }) {
        const contest = await this.#read(id);
        if(phaseOf(contest) === 'upcoming') return { standings: { rows: [], isFrozen: false, problems: [] }, pagination: toPagination(paging.page, paging.limit, 0) };
        if(!virtual) return this.standingsService.read(contest, paging, user?.id);
        const participant = user && await this.contestRepository.findParticipant(id, user.id, 'virtual');
        if(!participant) throw new BadRequestError('You have not started a virtual contest');
        return this.standingsService.readVirtual(contest, participant, paging);
    }

    /** Drafts look as if they didn't exist. */
    async #read(id) {
        const contest = await this.contestRepository.getContest(id);
        if(!contest?.isPublished) throw new NotFoundError('Contest', id);
        return contest;
    }
}

/** Tokens from before version 1.5 have no name. They run out after 15 minutes. */
function checkName({ username }) {
    if(!username) throw new BadRequestError('Please log in again');
}

function findProblem({ problems }, problemId) {
    if(!problems.some(problem => problem.problemId === problemId)) throw new NotFoundError('Problem', problemId);
}

function maySeeProblems(user, contest, official) {
    const phase = phaseOf(contest);
    if(phase === 'upcoming') return false;
    return phase !== 'running' || Boolean(official) || (user !== undefined && hasPermission(user, 'contest:manage'));
}

function toSummary(contest, participantCount = 0) {
    const { _id, title, startsAt, endsAt, durationMinutes, isRated, problems } = contest;
    return {
        id: String(_id), title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), durationMinutes, isRated,
        phase: phaseOf(contest), problemCount: problems.length, participantCount
    };
}

function toProblems({ problems }, participants = []) {
    const results = participants.flatMap(participant => participant?.results ?? []);
    return problems.map(({ problemId, points, title, slug, difficulty }, i) => {
        const own = results.filter(result => result.problemId === problemId);
        const progress = own.some(({ solvedAt }) => solvedAt != null) ? 'solved' : own.length > 0 ? 'attempted' : undefined;
        return { problemId, label: labelOf(i), title, slug, difficulty, points, ...(progress && { progress }) };
    });
}

module.exports = { ContestService, toProblems, toSummary };
