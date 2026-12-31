// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_SETTINGS } = require('codedex-shared/contracts');

test('questions without code', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const mongoose = require('mongoose');

    const Assessment = require('../models/assessmentModel');
    const Attempt = require('../models/attemptModel');
    const AssessmentRepository = require('../repositories/assessmentRepository');
    const AttemptRepository = require('../repositories/attemptRepository');
    const SubmissionRepository = require('../repositories/submissionRepository');
    const AssessmentService = require('./assessmentService');
    const AttemptService = require('./attemptService');
    const HistoryService = require('./historyService');

    const [A, B, C, W] = ['a', 'b', 'c', 'd'].map(letter => letter.repeat(24));
    const [ANN, BOB] = ['ann', 'bob'].map(id => ({ id, permissions: ['submission:create'] }));
    const [RIGHT, WRONG, OLD] = [1, 2, 3].map(value => ({ type: 'number', value }));
    const TEXT = { type: 'written', text: 'Because' };
    const DAY_MS = 24 * 60 * 60 * 1000;

    let settings, isDown, picked;
    // Stands in for the problem service: 1 is right, and 3 was an answer to an older question
    const checkAnswers = async ({ answers }) => {
        if(isDown) throw Object.assign(new Error('down'), { statusCode: 503 });
        return answers.map(({ problemId, answer }) => problemId === W ? { problemId, kind: 'written', isOutdated: false, checklist: ['one', 'two'] }
            : answer.value === 3 ? { problemId, kind: 'choice', isOutdated: true } : { problemId, kind: 'choice', isOutdated: false, isRight: answer.value === 1 });
    };
    const showQuestions = async ({ ids, hasReview }) => ids.map(problemId => ({ problemId, title: problemId[0], ...(hasReview && { review: { explanation: 'why' } }) }));
    const attemptRepository = new AttemptRepository();
    const assessmentRepository = new AssessmentRepository();
    const readSettings = async () => settings;
    const history = new HistoryService({ submissionRepository: new SubmissionRepository(), attemptRepository, getOpenContests: async () => [], fetchFilledDays: async () => [] });
    const attempts = new AttemptService({ attemptRepository, assessmentRepository, checkAnswers, showQuestions, readSettings });
    const tests = new AssessmentService({
        assessmentRepository, checkAnswers, showQuestions, readSettings,
        pickQuestions: async wanted => (picked = wanted, { ids: [A, B, C].slice(0, wanted.count) }),
        getSolved: async userId => (await history.getProgress(userId)).solved,
        addAttempts: (...args) => attempts.addAssessment(...args)
    });
    const answer = (problemId, answer, user = ANN) => attempts.add(user, { problemId, answer });
    const START = { count: 3, minutes: 10, marking: { right: 4, wrong: 1 } };

    t.before(() => mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_answers_test' }));
    t.beforeEach(async () => {
        [settings, isDown] = [DEFAULT_SETTINGS, false];
        await mongoose.connection.dropDatabase();
        await Promise.all([Assessment, Attempt].map(model => model.syncIndexes()));
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    await t.test('a wrong answer says no more than that, and the next one can be right', async () => {
        const wrong = await answer(A, WRONG);
        assert.deepStrictEqual([wrong.isRight, wrong.isRevealed, wrong.review], [false, false, undefined]);
        assert.deepStrictEqual(await history.getProgress('ann'), { solved: [], attempted: [A], done: [] });
        const right = await answer(A, RIGHT);
        assert.deepStrictEqual([right.isRight, right.isSolve, right.review], [true, true, { explanation: 'why' }]);
        assert.deepStrictEqual(await history.getProgress('ann'), { solved: [A], attempted: [], done: [] });
        await assert.rejects(answer(A, OLD), { statusCode: 409 });
    });

    await t.test('after a look at the answer, a right one counts from the next day on', async () => {
        const { id } = await answer(A, WRONG);
        assert.strictEqual((await attempts.reveal(ANN, id)).review.explanation, 'why');
        assert.strictEqual((await answer(A, RIGHT)).isSolve, false);
        assert.deepStrictEqual((await history.getProgress('ann')).attempted, [A]);
        assert.strictEqual((await answer(A, RIGHT, BOB)).isSolve, true, 'others have not seen it');
        await Attempt.collection.updateMany({ userId: 'ann' }, { $set: { revealedAt: new Date(Date.now() - DAY_MS) } });
        assert.strictEqual((await answer(A, RIGHT)).isSolve, true);
    });

    await t.test('a written answer is done, not solved, and brings no day of a streak', async () => {
        const sent = await answer(W, TEXT);
        assert.deepStrictEqual([sent.isRight, sent.isSolve, sent.review.explanation, sent.checklist.map(({ isTicked }) => isTicked)], [undefined, false, 'why', [false, false]]);
        const { checklist, ticked, points } = await attempts.saveChecklist(ANN, sent.id, { ticked: [1, 7] });
        assert.deepStrictEqual([checklist.map(({ isTicked }) => isTicked), ticked, points], [[false, true], 1, 2]);
        assert.deepStrictEqual(await history.getProgress('ann'), { solved: [], attempted: [], done: [W] });
        const activity = async () => (await history.getActivity('ann', { page: 1, limit: 10 })).activity;
        const { stats, solved, days } = await activity();
        assert.deepStrictEqual([stats.currentStreak, solved, days.map(({ count }) => count)], [0, [], [1]]);
        await answer(A, RIGHT);
        const after = await activity();
        assert.deepStrictEqual([after.stats.currentStreak, after.solved, after.days.map(({ count }) => count)], [1, [], [2]]);
        await assert.rejects(attempts.saveChecklist(ANN, (await answer(A, WRONG)).id, { ticked: [] }), { statusCode: 400 });
    });

    await t.test('answers belong to one user, and come in pages', async () => {
        const { id } = await answer(A, WRONG);
        await answer(B, WRONG);
        await answer(A, RIGHT);
        const calls = [attempts.get(BOB, id), attempts.reveal(BOB, id), attempts.saveChecklist(BOB, id, { ticked: [] })];
        await Promise.all(calls.map(call => assert.rejects(call, { statusCode: 404 })));
        const page = await attempts.list(ANN, { problemId: A, page: 2, limit: 1 });
        assert.deepStrictEqual([page.attempts.map(attempt => [attempt.id, attempt.answer]), page.pagination.total], [[[id, undefined]], 2]);
        settings = { ...DEFAULT_SETTINGS, submissions: false };
        await assert.rejects(answer(A, RIGHT), { statusCode: 503 });
        await assert.rejects(tests.start(ANN, START), { statusCode: 503 });
    });

    await t.test('a timed test keeps its results to itself until it is over', async () => {
        const { id, questions, isRunning } = await tests.start(ANN, START);
        assert.deepStrictEqual([isRunning, questions.map(({ review }) => review)], [true, [undefined, undefined, undefined]]);
        await assert.rejects(tests.start(ANN, START), { statusCode: 409 });
        assert.deepStrictEqual(await tests.getRunning(ANN), { runningId: id });
        await tests.saveAnswer(ANN, id, { problemId: A, answer: WRONG, isFlagged: true });
        await tests.saveAnswer(ANN, id, { problemId: A, answer: RIGHT, isFlagged: false });
        await tests.saveAnswer(ANN, id, { problemId: B, answer: WRONG, isFlagged: false });
        await tests.saveAnswer(ANN, id, { problemId: C, answer: RIGHT, isFlagged: false });
        await tests.saveAnswer(ANN, id, { problemId: C, answer: null, isFlagged: true });
        await assert.rejects(tests.saveAnswer(ANN, id, { problemId: W, answer: RIGHT, isFlagged: false }), { statusCode: 404 });
        const running = await tests.get(ANN, id);
        assert.deepStrictEqual(running.questions.map(({ answer, isFlagged, isRight }) => [answer?.value, isFlagged, isRight]), [[1, false, undefined], [2, false, undefined], [undefined, true, undefined]]);
        assert.strictEqual(running.score, undefined);
        for(const call of ['get', 'end']) await assert.rejects(tests[call](BOB, id), { statusCode: 404 });

        // Two clicks at once mark it once
        const [ended] = await Promise.all([tests.end(ANN, id), tests.end(ANN, id)]);
        assert.deepStrictEqual([ended.isRunning, ended.score], [false, { marks: 3, maxMarks: 12, right: 1, wrong: 1, skipped: 1 }]);
        assert.deepStrictEqual(ended.questions.map(({ isRight, review }) => [isRight, review.explanation]), [[true, 'why'], [false, 'why'], [undefined, 'why']]);
        assert.strictEqual(await Attempt.countDocuments(), 2);
        assert.deepStrictEqual(await history.getProgress('ann'), { solved: [A], attempted: [B], done: [] });
        await assert.rejects(tests.saveAnswer(ANN, id, { problemId: A, answer: WRONG, isFlagged: false }), { statusCode: 409 });

        // Its review showed the answers, also of what was skipped
        assert.deepStrictEqual([(await answer(C, RIGHT)).isSolve, (await answer(B, RIGHT)).isSolve], [false, false]);
        await tests.start(ANN, START);
        assert.deepStrictEqual(picked.solved, [A]);
    });

    await t.test('a test whose time ran out is marked when somebody looks, also after a failure', async () => {
        const { id } = await tests.start(ANN, START);
        await tests.saveAnswer(ANN, id, { problemId: A, answer: RIGHT, isFlagged: false });
        await tests.saveAnswer(ANN, id, { problemId: B, answer: OLD, isFlagged: false });
        const endsAt = new Date(Date.now() - 1000);
        await Assessment.updateOne({ _id: id }, { endsAt });
        await assert.rejects(tests.saveAnswer(ANN, id, { problemId: B, answer: RIGHT, isFlagged: false }), { statusCode: 409 });
        isDown = true;
        await assert.rejects(tests.get(ANN, id), { statusCode: 503 });
        isDown = false;
        const { assessments, pagination } = await tests.list(ANN, { page: 1, limit: 10 });
        assert.deepStrictEqual([assessments[0].score.marks, assessments[0].score.wrong, pagination.total], [3, 1, 1]);
        assert.strictEqual(new Date(assessments[0].endsAt).getTime(), endsAt.getTime());
        assert.deepStrictEqual(await tests.getRunning(ANN), {});

        // Nothing answered
        const empty = await tests.start(ANN, START);
        assert.deepStrictEqual((await tests.end(ANN, empty.id)).score, { marks: 0, maxMarks: 12, right: 0, wrong: 0, skipped: 3 });
    });

    await t.test('too few questions are named, and nothing starts', async () => {
        await assert.rejects(tests.start(ANN, { ...START, count: 5 }), { statusCode: 400, message: /Only 3/ });
        assert.strictEqual(await Assessment.countDocuments(), 0);
    });
});
