const { scoreAssessment, toDay } = require('codedex-shared/contracts');
const { BadRequestError, checkOpen, ConflictError, NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

/** Timed tests: questions that can be marked, and one clock. */
class AssessmentService {
    /**
     * @param pickQuestions asks the problem service for questions
     * @param checkAnswers and showQuestions: see AttemptService
     * @param getSolved the ids of the problems a user has solved
     * @param addAttempts saves the answers of a test that is over, so that they count like others
     */
    constructor({ assessmentRepository, pickQuestions, checkAnswers, showQuestions, getSolved, addAttempts, readSettings }) {
        Object.assign(this, { assessmentRepository, pickQuestions, checkAnswers, showQuestions, getSolved, addAttempts, readSettings });
    }

    async start(user, { count, minutes, marking, tag, difficulty, listId }) {
        checkOpen(await this.readSettings(), 'submissions', user);
        await this.#markAll(user.id);
        if(await this.assessmentRepository.getRunning(user.id, new Date())) throw new ConflictError('Your last test is still running');

        const solved = await this.getSolved(user.id);
        const { ids, listTitle } = await this.pickQuestions({ userId: user.id, count, tag, difficulty, listId, solved });
        if(ids.length < count) {
            throw new BadRequestError(ids.length === 0 ? 'No question matches. Choose something else.' : `Only ${ids.length} of the questions match. Choose fewer, or something else.`);
        }
        return this.#describe(await this.#create(user, { minutes, marking, tag, difficulty, listTitle, ids }, new Date()));
    }

    /** Questions for a round of a loop, one topic after the other. There can be fewer than it wants. */
    async pickForLoop(user, parts) {
        checkOpen(await this.readSettings(), 'submissions', user);
        await this.#markAll(user.id);
        if(await this.assessmentRepository.getRunning(user.id, new Date())) throw new ConflictError('End the test that is still running first');
        const solved = await this.getSolved(user.id);
        const picked = [];
        // Some questions have two of the topics, so each has to know what was taken before
        for(const { tag, count } of parts) picked.push(...(await this.pickQuestions({ userId: user.id, count, tag, solved, exclude: picked })).ids);
        if(picked.length === 0) throw new BadRequestError('There is no question for this round yet. You can skip it.');
        return picked;
    }

    /** Wrong answers cost nothing in a loop. Returns the id. */
    async startForLoop(user, { loopRunId, title, minutes, ids, startedAt }) {
        return String((await this.#create(user, { loopRunId, minutes, marking: { right: 1, wrong: 0 }, listTitle: title, ids }, startedAt))._id);
    }

    async #create(user, { ids, ...fields }, startedAt) {
        const assessment = await this.assessmentRepository.create({
            ...fields, userId: user.id, questions: ids.map(problemId => ({ problemId })), startedAt, endsAt: new Date(startedAt.getTime() + fields.minutes * 60 * 1000)
        });
        if(!assessment) throw new ConflictError('Your last test is still running');
        return assessment;
    }

    /** By their id, with the score of those that are over. */
    async getResults(user, ids) {
        await this.#markAll(user.id);
        return new Map((await this.assessmentRepository.getMany(user.id, ids)).map(assessment => {
            const { id, isRunning, questionCount, score } = toSummary(assessment);
            return [id, { id, isRunning, questionCount, score }];
        }));
    }

    /** Which one is running, if any. */
    async getRunning(user) {
        const running = await this.assessmentRepository.getRunning(user.id, new Date());
        return running ? { runningId: String(running._id) } : {};
    }

    async list(user, { page, limit }) {
        await this.#markAll(user.id);
        const { assessments, total } = await this.assessmentRepository.list(user.id, { skip: (page - 1) * limit, limit });
        return { assessments: assessments.map(toSummary), pagination: toPagination(page, limit, total) };
    }

    async get(user, id) {
        const assessment = await this.#read(user, id);
        return this.#describe(isRunning(assessment) ? assessment : await this.#mark(assessment));
    }

    async saveAnswer(user, id, answer) {
        if(await this.assessmentRepository.saveAnswer(user.id, id, answer, new Date())) return;
        const assessment = await this.#read(user, id);
        if(!assessment.questions.some(({ problemId }) => problemId === answer.problemId)) throw new NotFoundError('Question', answer.problemId);
        throw new ConflictError('This test is over, so its answers can\'t be changed any more');
    }

    async end(user, id) {
        return this.#describe(await this.#mark(await this.#read(user, id)));
    }

    /** Tests end while nobody looks. Their answers are checked the next time somebody does. */
    async #markAll(userId) {
        for(const assessment of await this.assessmentRepository.findUnmarked(userId, new Date())) await this.#mark(assessment);
    }

    /** Checks the answers, once. If something fails on the way, the next call starts over. */
    async #mark(assessment) {
        if(assessment.markedAt) return assessment;
        const closed = await this.assessmentRepository.close(assessment._id, new Date());
        if(closed.markedAt) return closed; // another request was faster
        const answered = closed.questions.filter(({ answer }) => answer).map(({ problemId, answer }) => ({ problemId, answer }));
        const checked = answered.length === 0 ? [] : (await this.checkAnswers({ userId: closed.userId, answers: answered, day: toDay(closed.startedAt) }))
            // A question that was changed during the test: no option of now was chosen
            .map((result, i) => ({ ...result, answer: answered[i].answer, isRight: result.isRight ?? false }));
        const results = new Map(checked.map(({ problemId, isRight }) => [problemId, isRight]));
        const questions = closed.questions.map(question => ({ ...question, isRight: results.get(question.problemId) }));
        if(checked.length > 0) await this.addAttempts(closed, checked);
        await this.assessmentRepository.saveMarks(closed._id, { questions, score: scoreAssessment(questions, closed.marking), markedAt: new Date() });
        return this.assessmentRepository.get(closed.userId, closed._id);
    }

    async #read(user, id) {
        const assessment = await this.assessmentRepository.get(user.id, id);
        if(!assessment) throw new NotFoundError('Test', id);
        return assessment;
    }

    async #describe(assessment) {
        const { userId, questions, startedAt } = assessment;
        const summary = toSummary(assessment);
        const shown = await this.showQuestions({ userId, ids: questions.map(({ problemId }) => problemId), hasReview: !summary.isRunning, day: toDay(startedAt) });
        return {
            ...summary, now: new Date().toISOString(),
            questions: questions.map(({ answer, isFlagged, isRight }, i) => ({ ...shown[i], answer, isFlagged, isRight }))
        };
    }
}

const isRunning = ({ isOpen, endsAt }) => isOpen && endsAt > new Date();

function toSummary(assessment) {
    const { _id, minutes, marking, tag, difficulty, listTitle, loopRunId, startedAt, endsAt, questions, score } = assessment;
    return {
        id: String(_id), minutes, marking, tag, difficulty, listTitle, loopRunId, startedAt: startedAt.toISOString(), endsAt: endsAt.toISOString(),
        isRunning: isRunning(assessment), questionCount: questions.length, score
    };
}

module.exports = AssessmentService;
