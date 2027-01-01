// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

test('interviews', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const mongoose = require('mongoose');

    const Interview = require('../models/interviewModel');
    const Submission = require('../models/submissionModel');
    const InterviewRepository = require('../repositories/interviewRepository');
    const InterviewService = require('./interviewService');

    const [A, B] = ['a', 'b'].map(letter => letter.repeat(24));
    const [ANN, BOB] = ['ann', 'bob'].map(id => ({ id, permissions: ['submission:create'] }));
    const PREMIUM = { id: 'pam', permissions: ['submission:create', 'premium:use'] };
    const WANTED = { kind: 'coding', minutes: 45, count: 2 };
    const problems = [{ problemId: A, title: 'First', slug: 'first', difficulty: 'easy' }, { problemId: B, title: 'Second', difficulty: 'hard' }];
    let asked, inContest;
    const service = new InterviewService({
        interviewRepository: new InterviewRepository(),
        pickProblems: async wanted => (asked = wanted, problems.slice(0, wanted.company === 'Tiny' ? 1 : wanted.count)),
        getSolved: async () => ['solved'], getSecretProblems: async () => ['secret'],
        checkNotInContest: async () => { if(inContest) throw new Error('in a contest'); },
        showQuestions: async () => [{ question: { type: 'design', estimates: [{ text: 'Writes?', unit: 'per second' }] }, review: { explanation: 'model' } }],
        getAttempt: async (userId, id) => userId === 'ann' && id === 'sent' ? { answer: { type: 'design', texts: { api: 'POST /links' }, estimates: [40] } } : null
    });

    t.before(() => mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_interviews_test' }));
    t.beforeEach(async () => {
        inContest = false;
        await mongoose.connection.dropDatabase();
        await Promise.all([Interview, Submission].map(model => model.syncIndexes()));
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    /** Moves the start, so that the interview has run for so many minutes. */
    const goTo = (id, minute) => Interview.updateOne({ _id: id }, [
        { $set: { startedAt: new Date(Date.now() - minute * 60000) } }, { $set: { endsAt: { $add: ['$startedAt', { $multiply: ['$minutes', 60000] }] } } }
    ], { updatePipeline: true });
    const submit = async (id, problemId, status, passed) => Submission.create({
        userId: 'ann', problemId, language: 'C', code: 'x', status, passed, total: 10, ...await service.checkEntry(ANN, { problemId, interviewId: id })
    });

    await t.test('takes problems that are new to the user, and only one runs at a time', async () => {
        const starts = await Promise.allSettled([1, 2, 3].map(() => service.start(ANN, WANTED)));
        assert.deepStrictEqual(starts.map(({ status, reason }) => reason?.statusCode ?? status).sort(), [409, 409, 'fulfilled']);
        assert.deepStrictEqual([asked.solved, asked.exclude], [['solved'], ['secret']]);
        const { id } = starts.find(({ value }) => value).value;
        assert.deepStrictEqual(await service.getAllowance(ANN), { left: 2, runningId: id });
        assert.strictEqual((await service.start(BOB, WANTED)).isRunning, true);

        await goTo(id, 46);
        assert.deepStrictEqual(await service.getAllowance(ANN), { left: 2 });
        assert.strictEqual((await service.start(ANN, WANTED)).isRunning, true, 'the time of the first one is over');
    });

    await t.test('some are free, and companies are for premium', async () => {
        for(let i = 0; i < 3; i++) await service.end(ANN, (await service.start(ANN, WANTED)).id);
        assert.deepStrictEqual(await service.getAllowance(ANN), { left: 0 });
        await assert.rejects(service.start(ANN, WANTED), { statusCode: 403 });
        await Interview.updateMany({}, { startedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) });
        assert.deepStrictEqual(await service.getAllowance(ANN), { left: 3 });
        await assert.rejects(service.start(ANN, { ...WANTED, company: 'Acme' }), { statusCode: 403 });

        for(let i = 0; i < 4; i++) await service.end(PREMIUM, (await service.start(PREMIUM, { ...WANTED, company: 'Acme' })).id);
        assert.deepStrictEqual(await service.getAllowance(PREMIUM), {});
        await assert.rejects(service.start(PREMIUM, { ...WANTED, company: 'Tiny' }), { statusCode: 400, message: /Only 1/ });
    });

    await t.test('only what is submitted in time, to its problems and by its user counts', async () => {
        const { id } = await service.start(ANN, WANTED);
        const entry = { problemId: A, interviewId: id };
        assert.deepStrictEqual(await service.checkEntry(ANN, entry), { interviewId: id });
        await assert.rejects(service.checkEntry(BOB, entry), { statusCode: 404 });
        await assert.rejects(service.get(BOB, id), { statusCode: 404 });
        await assert.rejects(service.end(BOB, id), { statusCode: 404 });
        await assert.rejects(service.checkEntry(ANN, { ...entry, problemId: 'c'.repeat(24) }), { statusCode: 404 });
        await assert.rejects(service.checkEntry(ANN, { ...entry, contestId: A }), { statusCode: 400 });
        inContest = true;
        await assert.rejects(service.checkEntry(ANN, entry), /in a contest/);
        assert.ok(await service.checkEntry(ANN, entry, { isRun: true }));
        inContest = false;
        await service.end(ANN, id);
        await assert.rejects(service.checkEntry(ANN, entry), { statusCode: 409 });
    });

    await t.test('an interview about system design has one problem, and ends with an answer', async () => {
        const { id, problemCount, score } = await service.start(ANN, { ...WANTED, kind: 'design' });
        assert.deepStrictEqual([problemCount, asked.kind, asked.count, score], [1, 'design', 1, undefined]);
        const before = await service.getSource('ann', id);
        assert.deepStrictEqual([before.kind, before.isRunning, before.problems], ['design', true, [{ problemId: A, tries: 0, model: 'model' }]]);

        await service.finish(id, A, { attemptId: 'sent' });
        await service.finish(id, A, { attemptId: 'late' });
        const over = await service.get(ANN, id);
        assert.deepStrictEqual([over.isRunning, over.solvedCount, over.problems[0].attemptId, 'score' in over], [false, 1, 'sent', false]);
        const after = await service.getSource('ann', id);
        assert.deepStrictEqual([after.isRunning, after.problems[0].design], [false, 'Estimates:\nWrites? 40 per second\n\nAPI:\nPOST /links']);
        await assert.rejects(service.checkEntry(ANN, { problemId: A, interviewId: id }), { statusCode: 409 });
    });

    await t.test('a talk ends with its last answer, and a page with a right one', async () => {
        const talk = await service.start(ANN, { ...WANTED, kind: 'talk' });
        await service.finish(talk.id, B, { attemptId: 'one' });
        const half = await service.get(ANN, talk.id);
        assert.deepStrictEqual([half.isRunning, half.solvedCount, half.problems.map(({ attemptId }) => attemptId)], [true, 1, [undefined, 'one']]);
        await service.finish(talk.id, A, { attemptId: 'two' });
        const over = await service.get(ANN, talk.id);
        assert.deepStrictEqual([over.isRunning, over.solvedCount, 'score' in over], [false, 2, false]);

        const page = await service.start(ANN, { ...WANTED, kind: 'page', count: 1 });
        await goTo(page.id, 9);
        await service.finish(page.id, A, { attemptId: 'wrong', isRight: false });
        assert.strictEqual((await service.get(ANN, page.id)).isRunning, true);
        await service.finish(page.id, A, { attemptId: 'right', isRight: true });
        const { isRunning, score, problems: [{ attemptId }] } = await service.get(ANN, page.id);
        assert.deepStrictEqual([isRunning, score, attemptId], [false, 96, 'right']);
        await assert.rejects(service.getSource('ann', page.id), { statusCode: 409 });
    });

    await t.test('the report follows from the submissions', async () => {
        const { id } = await service.start(ANN, WANTED);
        await goTo(id, 9);
        await submit(id, A, 'CE', 0);
        await submit(id, A, 'WA', 7);
        await submit(id, A, 'AC', 10);
        await submit(id, A, 'WA', 1); // after it was solved
        await submit(id, B, 'TLE', 5);
        await submit(id, B, 'WA', 2);
        const waiting = await submit(id, B, 'PENDING');
        const running = await service.get(ANN, id);
        assert.deepStrictEqual([running.waiting, running.score, running.solvedCount], [1, undefined, 1]);

        const { problems: [first, second] } = running;
        assert.deepStrictEqual([first.tries, first.passed, first.language], [2, 10, 'C']);
        assert.ok(Math.abs(first.solvedAt - 9 * 60) <= 2, first.solvedAt);
        assert.deepStrictEqual([second.tries, second.passed, second.solvedAt], [2, 5, undefined]);

        const source = await service.getSource('ann', id);
        assert.deepStrictEqual([source.isRunning, source.waiting, source.minutes], [true, 1, 45]);
        assert.ok(Math.abs(source.secondsUsed - 9 * 60) <= 2, source.secondsUsed);
        assert.deepStrictEqual(source.problems.map(({ tries, best }) => [tries, best.status, best.passed, best.code]), [[2, 'AC', 10, 'x'], [2, 'TLE', 5, 'x']]);
        await assert.rejects(service.getSource('bob', id), { statusCode: 404 });

        await Submission.deleteOne({ _id: waiting._id });
        const over = await service.end(ANN, id);
        assert.strictEqual(over.score, Math.round((70 + 20 * 0.8 + 5 + 15) / 2));
        const endedAt = over.endsAt;
        assert.strictEqual((await service.end(ANN, id)).endsAt, endedAt, 'the end does not move');
        const { interviews, pagination } = await service.list(ANN, { page: 1, limit: 10 });
        assert.deepStrictEqual([interviews.length, interviews[0].solvedCount, pagination.total], [1, 1, 1]);
    });
});
