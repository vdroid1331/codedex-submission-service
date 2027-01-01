const { FREE_INTERVIEW_DAYS, FREE_LOOPS, scoreLoop, scoreLoopRound } = require('codedex-shared/contracts');
const { BadRequestError, ConflictError, ForbiddenError, hasPermission, NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

const DAY_MS = 24 * 60 * 60 * 1000;

const isPremium = user => hasPermission(user, 'premium:use');

/** Interview loops: several rounds, one after the other, on one day or on many. Each is a timed test, an interview, or both at once. */
class LoopService {
    /** @param fetchLoop asks the problem service for the rounds of a loop */
    constructor({ loopRunRepository, interviewRepository, assessmentRepository, interviewService, assessmentService, fetchLoop }) {
        Object.assign(this, { loopRunRepository, interviewRepository, assessmentRepository, interviewService, assessmentService, fetchLoop });
    }

    /** The clock only runs once a round is started. */
    async start(user, { slug, company }) {
        const loop = await this.fetchLoop(slug);
        if(company && loop.company) throw new BadRequestError('This loop already is one of a company');
        if((company || loop.company) && !isPremium(user)) throw new ForbiddenError('Loops of a company are part of premium');
        const { left } = await this.getAllowance(user);
        if(left === 0) throw new ForbiddenError(`Without premium, you can start ${FREE_LOOPS} loop in ${FREE_INTERVIEW_DAYS} days`);
        const run = await this.loopRunRepository.create({
            userId: user.id, slug, title: company ? `${loop.title} at ${company}` : loop.title, role: loop.role, company: company ?? loop.company,
            isGeneral: Boolean(company), rounds: loop.rounds.map(round => ({ round })), startedAt: new Date()
        });
        if(!run) throw new ConflictError('End your last loop first');
        return this.#describe(user, run);
    }

    async getAllowance(user) {
        if(isPremium(user)) return {};
        return { left: Math.max(FREE_LOOPS - await this.loopRunRepository.countSince(user.id, new Date(Date.now() - FREE_INTERVIEW_DAYS * DAY_MS)), 0) };
    }

    async list(user, { page, limit }) {
        const { runs, total } = await this.loopRunRepository.list(user.id, { skip: (page - 1) * limit, limit });
        return { runs: runs.map(toSummary), pagination: toPagination(page, limit, total) };
    }

    async get(user, id) {
        return this.#describe(user, await this.#read(user, id));
    }

    /** Starts the next round. Questions and problems of one round share the clock. */
    async startRound(user, id, index) {
        const { run, isLast } = await this.#readNext(user, id, index);
        const { title, minutes, questions, problems: wanted } = run.rounds[index].round;
        // First everything that can fail because of what the user has done or what is missing
        const ids = questions && await this.assessmentService.pickForLoop(user, questions);
        const problems = wanted && await this.interviewService.pickForLoop(user, wanted, run.company);

        const startedAt = new Date();
        const created = {};
        try {
            if(ids) created.assessmentId = await this.assessmentService.startForLoop(user, { loopRunId: id, title: `${run.title}: ${title}`.slice(0, 120), minutes, ids, startedAt });
            if(problems) created.interviewId = await this.interviewService.startForLoop(user, wanted, { loopRunId: id, minutes, problems, startedAt });
            if(!await this.loopRunRepository.takeRound(id, index, { startedAt, ...created }, { isLast })) throw new ConflictError('This round has already started');
        } catch(error) {
            // Nothing of a round that doesn't start may stay, as its clock would run
            if(created.assessmentId) await this.assessmentRepository.delete(created.assessmentId);
            if(created.interviewId) await this.interviewRepository.delete(created.interviewId);
            throw error;
        }
        return this.get(user, id);
    }

    async skipRound(user, id, index) {
        const { isLast } = await this.#readNext(user, id, index);
        if(!await this.loopRunRepository.takeRound(id, index, { isSkipped: true }, { isLast })) throw new ConflictError('This round has already started');
        return this.get(user, id);
    }

    /** What is left is skipped. A round that is running goes on. */
    async end(user, id) {
        await this.#read(user, id);
        await this.loopRunRepository.end(id);
        return this.get(user, id);
    }

    async #readNext(user, id, index) {
        const run = await this.#read(user, id);
        if(index >= run.rounds.length) throw new NotFoundError('Round', index + 1);
        const { next } = await this.#describe(user, run);
        if(next !== index) throw new ConflictError(next === undefined ? 'Another round is still running, or this loop is over' : `Round ${next + 1} comes next`);
        return { run, isLast: index === run.rounds.length - 1 };
    }

    async #read(user, id) {
        const run = await this.loopRunRepository.get(user.id, id);
        if(!run) throw new NotFoundError('Loop', id);
        return run;
    }

    async #describe(user, run) {
        const idsOf = name => run.rounds.flatMap(round => round[name] ?? []);
        const [tests, interviews] = await Promise.all([
            this.assessmentService.getResults(user, idsOf('assessmentId')), this.interviewService.getResults(user, idsOf('interviewId'))
        ]);
        const rounds = run.rounds.map(({ round, startedAt, assessmentId, interviewId, isSkipped }) => {
            const [test, interview] = [tests.get(assessmentId), interviews.get(interviewId)];
            const state = !startedAt ? (isSkipped || !run.isOpen ? 'skipped' : 'waiting') : test?.isRunning || interview?.isRunning ? 'running' : 'done';
            return { ...round, state, startedAt: startedAt?.toISOString(), test, interview, ...(state === 'done' && { score: scoreLoopRound({ test, interview }) }) };
        });
        const isRunning = rounds.some(({ state }) => state === 'running');
        const next = isRunning ? -1 : rounds.findIndex(({ state }) => state === 'waiting');
        return { ...toSummary(run), rounds, ...(next !== -1 && { next }), ...(!isRunning && next === -1 && { score: scoreLoop(rounds) }) };
    }
}

function toSummary({ _id, slug, title, role, company, isGeneral, startedAt, isOpen, rounds }) {
    return {
        id: String(_id), slug, title, role, company, isGeneral, startedAt: startedAt.toISOString(), isOpen, roundCount: rounds.length,
        startedCount: rounds.filter(({ startedAt, isSkipped }) => startedAt || isSkipped).length
    };
}

module.exports = LoopService;
