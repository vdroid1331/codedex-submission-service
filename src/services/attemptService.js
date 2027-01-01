const { startOfDay, toDay } = require('codedex-shared/contracts');
const { BadRequestError, checkOpen, ConflictError, NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Answers to questions without code. Each user only has their own, also admins: some are about their life. */
class AttemptService {
    /**
     * @param checkAnswers asks the problem service, which has the keys
     * @param showQuestions the same questions for a user, with the review if they have answered
     * @param interviews the InterviewService, for designs that were made in an interview
     */
    constructor({ attemptRepository, assessmentRepository, checkAnswers, showQuestions, readSettings, interviews }) {
        Object.assign(this, { attemptRepository, assessmentRepository, checkAnswers, showQuestions, readSettings, interviews });
    }

    /** `day` is the one of the question. After midnight, there is still time to answer the one of yesterday. */
    async add(user, { problemId, answer, day = toDay(), interviewId }) {
        checkOpen(await this.readSettings(), 'submissions', user);
        const now = new Date();
        if(day !== toDay(now) && day !== toDay(now.getTime() - DAY_MS)) throw new ConflictError('This question has other numbers by now. Load it again.');
        if(interviewId) await this.interviews.checkEntry(user, { problemId, interviewId });
        const [checked] = await this.checkAnswers({ userId: user.id, answers: [{ problemId, answer: withoutDrawing(answer) }], day });
        if(checked.isOutdated) throw new ConflictError('This question was changed in the meantime. Load it again.');
        const [attempt] = await this.#toAttempts(user.id, [{ ...checked, answer }], day);
        // Nothing is left to find out after a right answer, and written ones are compared with the model
        const isRevealed = checked.isRight !== false;
        const created = await this.attemptRepository.create({ ...attempt, ...(isRevealed && { revealedAt: now }) });
        // Now the user sees the model answer, so there is nothing more to ask
        if(interviewId) await this.interviews.finish(interviewId, String(created._id));
        return this.#describe(created);
    }

    /** What a timed test leaves behind. It can be called again. */
    async addAssessment({ _id, userId, startedAt, endsAt }, checked) {
        const assessmentId = String(_id);
        const attempts = await this.#toAttempts(userId, checked, toDay(startedAt));
        await this.attemptRepository.addMissing(attempts.map(attempt => ({ ...attempt, assessmentId, createdAt: endsAt, revealedAt: new Date() })));
    }

    async #toAttempts(userId, checked, day) {
        const ids = checked.map(({ problemId }) => problemId);
        const since = startOfDay(day);
        const seen = new Set((await Promise.all([this.attemptRepository, this.assessmentRepository].map(repository => repository.getRevealed(userId, ids, since)))).flat());
        return checked.map(({ problemId, kind, answer, isRight, checklist, estimates }) => ({
            userId, problemId, kind, day, answer, isRight, isSolve: isRight === true && !seen.has(problemId),
            ...(checklist && { checklist: checklist.map(text => ({ text, isTicked: false })) }), ...(estimates && { estimates })
        }));
    }

    async list(user, { problemId, page, limit }) {
        const { attempts, total } = await this.attemptRepository.list({ userId: user.id, problemId, skip: (page - 1) * limit, limit });
        return { attempts: attempts.map(toSummary), pagination: toPagination(page, limit, total) };
    }

    async get(user, id) {
        return this.#describe(await this.#read(user, id));
    }

    /** For those who give up. A right answer on the same day doesn't count any more. */
    async reveal(user, id) {
        await this.#read(user, id);
        await this.attemptRepository.reveal(id, new Date());
        return this.get(user, id);
    }

    async saveChecklist(user, id, { ticked }) {
        const { checklist } = await this.#read(user, id);
        if(!checklist) throw new BadRequestError('This answer has no checklist');
        await this.attemptRepository.setChecklist(id, checklist.map(({ text }, i) => ({ text, isTicked: ticked.includes(i) })));
        return this.get(user, id);
    }

    async #read(user, id) {
        const attempt = await this.attemptRepository.get(user.id, id);
        if(!attempt) throw new NotFoundError('Answer', id);
        return attempt;
    }

    async #describe(attempt) {
        const { userId, problemId, answer, checklist, estimates, isSolve, revealedAt, createdAt, day = toDay(createdAt) } = attempt;
        const [{ description, question, review }] = await this.showQuestions({ userId, ids: [problemId], hasReview: Boolean(revealedAt), day });
        return { ...toSummary(attempt), answer, isSolve, ...(question?.day && { asked: { description, question } }), ...(review && { review }), ...(checklist && { checklist }), ...(estimates && { estimates }) };
    }
}

/** It can be big, and nobody checks it. */
function withoutDrawing(answer) {
    if(answer.type !== 'design') return answer;
    const { drawing, ...rest } = answer; // eslint-disable-line no-unused-vars
    return rest;
}

function toSummary({ _id, problemId, createdAt, isRight, revealedAt, assessmentId, checklist }) {
    return {
        id: String(_id), problemId, createdAt: createdAt.toISOString(), isRight, isRevealed: Boolean(revealedAt), assessmentId,
        ...(checklist && { ticked: checklist.filter(({ isTicked }) => isTicked).length, points: checklist.length })
    };
}

module.exports = AttemptService;
