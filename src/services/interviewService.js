const { designToText, FREE_INTERVIEW_DAYS, FREE_INTERVIEWS, isJudged, scoreInterview } = require('codedex-shared/contracts');
const { BadRequestError, ConflictError, ForbiddenError, hasPermission, NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_TRY = ['CE', 'IE']; // the code was never run

const isPremium = user => hasPermission(user, 'premium:use');

/** Practice interviews: problems the user hasn't solved yet, and a clock. */
class InterviewService {
    /**
     * @param pickProblems asks the problem service for problems
     * @param getSolved the ids of the problems a user has solved, or answered if nothing judges them
     * @param getSecretProblems the ids of those in contests that aren't over
     * @param checkNotInContest throws if this problem has to be submitted in a contest
     * @param showQuestions asks the problem service for questions without code, with the model answer
     * @param getAttempt an answer to one of those
     */
    constructor({ interviewRepository, pickProblems, getSolved, getSecretProblems, checkNotInContest, showQuestions, getAttempt }) {
        this.interviewRepository = interviewRepository;
        this.pickProblems = pickProblems;
        this.getSolved = getSolved;
        this.getSecretProblems = getSecretProblems;
        this.checkNotInContest = checkNotInContest;
        this.showQuestions = showQuestions;
        this.getAttempt = getAttempt;
    }

    async start(user, { kind, minutes, count: wanted, difficulty, company }) {
        const count = kind === 'design' ? 1 : wanted; // one takes the whole time
        if(company && !isPremium(user)) throw new ForbiddenError('Interviews of a company are part of premium');
        const now = new Date();
        await this.interviewRepository.closeExpired(user.id, now);
        const { left, runningId } = await this.getAllowance(user, now);
        if(runningId) throw new ConflictError('Your last interview is still running');
        if(left === 0) throw new ForbiddenError(`Without premium, you can start ${FREE_INTERVIEWS} interviews in ${FREE_INTERVIEW_DAYS} days`);

        const [solved, exclude] = await Promise.all([this.getSolved(user.id), this.getSecretProblems()]);
        const problems = await this.pickProblems({ kind, count, difficulty, company, solved, exclude });
        if(problems.length < count) {
            throw new BadRequestError(problems.length === 0 ? 'No problem matches. Choose something else.' : `Only ${problems.length} of the problems match. Choose fewer, or something else.`);
        }
        const startedAt = new Date();
        const interview = await this.interviewRepository.create({
            userId: user.id, kind, minutes, difficulty, company, problems, startedAt, endsAt: new Date(startedAt.getTime() + minutes * 60 * 1000)
        });
        if(!interview) throw new ConflictError('Your last interview is still running');
        return toDetails(interview, []);
    }

    /** How many more the user can start, and which one is running. */
    async getAllowance(user, now = new Date()) {
        const [running, used] = await Promise.all([
            this.interviewRepository.getRunning(user.id, now),
            isPremium(user) ? undefined : this.interviewRepository.countSince(user.id, new Date(now - FREE_INTERVIEW_DAYS * DAY_MS))
        ]);
        return { ...(used !== undefined && { left: Math.max(FREE_INTERVIEWS - used, 0) }), ...(running && { runningId: String(running._id) }) };
    }

    async list(user, { page, limit }) {
        const { interviews, total } = await this.interviewRepository.list(user.id, { skip: (page - 1) * limit, limit });
        const submissions = Map.groupBy(await this.interviewRepository.getSubmissions(interviews.map(({ _id }) => _id)), ({ interviewId }) => interviewId);
        return {
            interviews: interviews.map(interview => toSummary(interview, toResults(interview, submissions.get(String(interview._id)) ?? []))),
            pagination: toPagination(page, limit, total)
        };
    }

    async get(user, id) {
        const interview = await this.#read(user, id);
        return toDetails(interview, await this.interviewRepository.getSubmissions([id]));
    }

    /** For the AI interviewer: how it goes, with the user's best code for each problem, or their design. */
    async getSource(userId, id) {
        const interview = await this.#read({ id: userId }, id);
        if(interview.kind === 'design') return this.#getDesign(interview);
        const submissions = await this.interviewRepository.getSubmissions([id], { hasCode: true });
        return {
            ...toProgress(interview), waiting: countWaiting(submissions),
            problems: toBest(interview, submissions).map(({ problemId, tries, solvedAt, best }) => ({
                problemId, tries, solvedAt, ...(best && { best: { language: best.language, code: best.code, status: best.status, passed: best.passed, total: best.total } })
            }))
        };
    }

    async #getDesign(interview) {
        const { userId, problems: [{ problemId }], attemptId } = interview;
        const [[{ question, review }], attempt] = await Promise.all([this.showQuestions({ userId, ids: [problemId], hasReview: true }), attemptId && this.getAttempt(userId, attemptId)]);
        return {
            ...toProgress(interview), waiting: 0,
            problems: [{ problemId, tries: attempt ? 1 : 0, model: review.explanation, ...(attempt && { design: designToText(attempt.answer, question.estimates) }) }]
        };
    }

    /** With the answer to an interview about system design. */
    async finish(id, attemptId) {
        await this.interviewRepository.finish(id, attemptId, new Date());
    }

    async end(user, id) {
        await this.#read(user, id);
        await this.interviewRepository.end(id, new Date());
        return this.get(user, id);
    }

    /** What a submission has to be saved with to count for an interview. Throws if it can't count. */
    async checkEntry(user, { problemId, contestId, interviewId }, { isRun = false } = {}) {
        if(contestId) throw new BadRequestError('Code can count for a contest or an interview, but not for both');
        const interview = await this.#read(user, interviewId);
        if(!interview.problems.some(problem => problem.problemId === problemId)) throw new NotFoundError('Problem', problemId);
        if(!isRunning(interview)) throw new ConflictError('This interview is over. You can still solve its problems on their own page.');
        if(!isRun) await this.checkNotInContest(user, problemId);
        return { interviewId };
    }

    async #read(user, id) {
        const interview = await this.interviewRepository.get(user.id, id);
        if(!interview) throw new NotFoundError('Interview', id);
        return interview;
    }
}

const isRunning = ({ isOpen, endsAt }) => isOpen && endsAt > new Date();

const toProgress = interview => ({
    kind: interview.kind, minutes: interview.minutes, isRunning: isRunning(interview),
    secondsUsed: Math.round((Math.min(Date.now(), interview.endsAt) - interview.startedAt) / 1000)
});

const countWaiting = submissions => submissions.filter(({ status }) => !isJudged(status)).length;

/** How each problem went, with the submission that counts: the accepted one, or else the best. */
function toBest({ problems, startedAt }, submissions) {
    return problems.map(({ problemId, title, slug, difficulty }) => {
        const own = submissions.filter(({ problemId: id, status }) => id === problemId && isJudged(status) && !NO_TRY.includes(status));
        const solved = own.findIndex(({ status }) => status === 'AC');
        const tries = solved === -1 ? own : own.slice(0, solved + 1);
        const best = solved === -1 ? own.toSorted((a, b) => share(b) - share(a))[0] : own[solved];
        return {
            problemId, title, slug, difficulty, tries: tries.length,
            ...(solved !== -1 && { solvedAt: Math.round((own[solved].createdAt - startedAt) / 1000) }), best
        };
    });
}

const toResults = (interview, submissions) => toBest(interview, submissions).map(({ best, ...result }) =>
    ({ ...result, ...(best && { passed: best.passed, total: best.total, language: best.language }), ...(interview.attemptId && { attemptId: interview.attemptId }) }));

const share = ({ passed = 0, total = 0 }) => total > 0 ? passed / total : 0;

function toSummary(interview, results) {
    const { _id, kind, minutes, difficulty, company, startedAt, endsAt, problems } = interview;
    return {
        id: String(_id), kind, minutes, difficulty, company, startedAt: startedAt.toISOString(), endsAt: endsAt.toISOString(),
        isRunning: isRunning(interview), problemCount: problems.length, solvedCount: results.filter(({ solvedAt, attemptId }) => solvedAt !== undefined || attemptId).length
    };
}

function toDetails(interview, submissions) {
    const problems = toResults(interview, submissions);
    const summary = toSummary(interview, problems);
    return {
        ...summary, now: new Date().toISOString(), problems, waiting: countWaiting(submissions),
        ...(!summary.isRunning && interview.kind !== 'design' && { score: scoreInterview({ minutes: interview.minutes, problems }) })
    };
}

module.exports = InterviewService;
