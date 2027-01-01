// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_SETTINGS } = require('codedex-shared/contracts');

test('interview loops', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const mongoose = require('mongoose');

    const Assessment = require('../models/assessmentModel');
    const Interview = require('../models/interviewModel');
    const LoopRun = require('../models/loopRunModel');
    const Submission = require('../models/submissionModel');
    const AssessmentRepository = require('../repositories/assessmentRepository');
    const InterviewRepository = require('../repositories/interviewRepository');
    const LoopRunRepository = require('../repositories/loopRunRepository');
    const AssessmentService = require('./assessmentService');
    const InterviewService = require('./interviewService');
    const LoopService = require('./loopService');

    const ids = ['a', 'b', 'c', 'd', 'e', 'f'].map(letter => letter.repeat(24));
    const ANN = { id: 'ann', permissions: ['submission:create'] };
    const BOB = { id: 'bob', permissions: ['submission:create'] };
    const PAM = { id: 'pam', permissions: ['submission:create', 'premium:use'] };
    const LOOP = { slug: 'sde-1', title: 'SDE 1', role: 'SDE 1', rounds: [
        { title: 'Assessment', text: '', minutes: 90, questions: [{ tag: 'Aptitude', count: 2 }, { tag: 'Logic', count: 2 }], problems: { kind: 'coding', count: 2, difficulty: 'easy' } },
        { title: 'HR', text: '', minutes: 30, problems: { kind: 'talk', count: 1 } },
        { title: 'Design', text: '', minutes: 60, problems: { kind: 'design', count: 1 } }
    ] };
    const LOOPS = { 'sde-1': LOOP, 'acme-sde-1': { ...LOOP, slug: 'acme-sde-1', title: 'Acme SDE 1', company: 'Acme' } };

    let asked, hasProblems;
    const interviewRepository = new InterviewRepository();
    const assessmentRepository = new AssessmentRepository();
    const interviewService = new InterviewService({
        interviewRepository, getSolved: async () => [], getSecretProblems: async () => [ids[5]], checkNotInContest: async () => {},
        // One of each company, and two at most
        pickProblems: async wanted => {
            asked.push(wanted);
            return !hasProblems ? [] : ids.filter(id => !wanted.exclude.includes(id)).slice(0, Math.min(wanted.count, wanted.company ? 1 : 2)).map(problemId => ({ problemId, title: problemId, difficulty: 'easy' }));
        }
    });
    const assessmentService = new AssessmentService({
        assessmentRepository, readSettings: async () => DEFAULT_SETTINGS, getSolved: async () => [], addAttempts: async () => {},
        pickQuestions: async ({ count, exclude }) => ({ ids: ids.filter(id => !exclude.includes(id)).slice(0, count) }),
        checkAnswers: async ({ answers }) => answers.map(({ problemId, answer }) => ({ problemId, kind: 'choice', isOutdated: false, isRight: answer.value === 1 }))
    });
    const loops = new LoopService({ loopRunRepository: new LoopRunRepository(), interviewRepository, assessmentRepository, interviewService, assessmentService, fetchLoop: async slug => LOOPS[slug] });
    const states = ({ rounds }) => rounds.map(({ state }) => state);

    t.before(() => mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_loops_test' }));
    t.beforeEach(async () => {
        [asked, hasProblems] = [[], true];
        await mongoose.connection.dropDatabase();
        await Promise.all([Assessment, Interview, LoopRun, Submission].map(model => model.syncIndexes()));
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    await t.test('the rounds come one after the other, and the report follows from them', async () => {
        const { id, next, startedCount, left } = await loops.start(ANN, { slug: 'sde-1' });
        assert.deepStrictEqual([next, startedCount, left], [0, 0, undefined]);
        await assert.rejects(loops.startRound(ANN, id, 1), { statusCode: 409, message: /Round 1 comes next/ });
        await assert.rejects(loops.startRound(ANN, id, 9), { statusCode: 404 });
        await assert.rejects(loops.startRound(BOB, id, 0), { statusCode: 404 });

        const first = await loops.startRound(ANN, id, 0);
        assert.deepStrictEqual([states(first), first.next, first.startedCount], [['running', 'waiting', 'waiting'], undefined, 1]);
        const { test: exam, interview } = first.rounds[0];
        assert.deepStrictEqual([exam.questionCount, interview.problemCount], [4, 2], 'no question twice');
        const [savedTest, savedInterview] = await Promise.all([Assessment.findById(exam.id).lean(), Interview.findById(interview.id).lean()]);
        assert.deepStrictEqual([savedTest.endsAt, savedTest.loopRunId, savedTest.listTitle], [savedInterview.endsAt, id, 'SDE 1: Assessment'], 'one clock');
        await assert.rejects(loops.startRound(ANN, id, 1), { statusCode: 409 });

        await assessmentService.saveAnswer(ANN, exam.id, { problemId: ids[0], answer: { type: 'number', value: 1 }, isFlagged: false });
        await Submission.create({ userId: 'ann', problemId: ids[0], language: 'C', code: 'x', status: 'AC', passed: 1, total: 1, interviewId: interview.id });
        await assessmentRepository.close(exam.id, new Date());
        assert.deepStrictEqual(states(await loops.get(ANN, id)), ['running', 'waiting', 'waiting'], 'the code goes on');
        await interviewService.end(ANN, interview.id);
        const between = await loops.get(ANN, id);
        assert.deepStrictEqual([states(between), between.next, between.rounds[0].score, 'score' in between], [['done', 'waiting', 'waiting'], 1, Math.round((25 + 50) / 2), false]);

        const talk = (await loops.startRound(ANN, id, 1)).rounds[1].interview;
        await interviewService.finish(talk.id, ids[0], { attemptId: 'sent' });
        const over = await loops.skipRound(ANN, id, 2);
        assert.deepStrictEqual([states(over), over.isOpen, over.rounds[1].score, over.score], [['done', 'done', 'skipped'], false, undefined, 38]);
        const { runs, pagination } = await loops.list(ANN, { page: 1, limit: 10 });
        assert.deepStrictEqual([runs[0].startedCount, pagination.total], [3, 1]);
        assert.deepStrictEqual(await interviewService.getAllowance(ANN), { left: 3 }, 'rounds are not interviews of their own');
    });

    await t.test('one is free, companies are for premium, and only one is open', async () => {
        const [first, second] = await Promise.allSettled([1, 2].map(() => loops.start(ANN, { slug: 'sde-1' })));
        assert.deepStrictEqual([first, second].map(({ status, reason }) => reason?.statusCode ?? status).sort(), [409, 'fulfilled']);
        const { id } = (first.value ?? second.value);
        assert.deepStrictEqual(states(await loops.end(ANN, id)), ['skipped', 'skipped', 'skipped']);
        await assert.rejects(loops.startRound(ANN, id, 0), { statusCode: 409 });
        await assert.rejects(loops.start(ANN, { slug: 'sde-1' }), { statusCode: 403 });
        await LoopRun.updateMany({}, { startedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) });
        assert.deepStrictEqual(await loops.getAllowance(ANN), { left: 1 });
        await assert.rejects(loops.start(ANN, { slug: 'acme-sde-1' }), { statusCode: 403 });
        await assert.rejects(loops.start(ANN, { slug: 'sde-1', company: 'Tiny' }), { statusCode: 403 });
        await assert.rejects(loops.start(PAM, { slug: 'acme-sde-1', company: 'Tiny' }), { statusCode: 400 });
        const general = await loops.start(PAM, { slug: 'sde-1', company: 'Tiny' });
        assert.deepStrictEqual([general.title, general.company, general.isGeneral], ['SDE 1 at Tiny', 'Tiny', true]);
        await assert.rejects(loops.start(PAM, { slug: 'acme-sde-1' }), { statusCode: 409 });
    });

    await t.test('others fill up what a company has too few of', async () => {
        const { id } = await loops.start(PAM, { slug: 'acme-sde-1' });
        const { rounds } = await loops.startRound(PAM, id, 0);
        assert.strictEqual(rounds[0].interview.problemCount, 2);
        assert.deepStrictEqual(asked.map(({ company, difficulty, count, exclude }) => [company, difficulty, count, exclude.length]), [['Acme', 'easy', 2, 1], [undefined, 'easy', 1, 2]]);
    });

    await t.test('a round that can\'t start leaves nothing behind', async () => {
        const { id } = await loops.start(ANN, { slug: 'sde-1' });
        hasProblems = false;
        await assert.rejects(loops.startRound(ANN, id, 0), { statusCode: 400, message: /skip it/ });
        assert.deepStrictEqual([await Assessment.countDocuments(), (await loops.get(ANN, id)).next], [0, 0]);

        hasProblems = true;
        const starts = await Promise.allSettled([1, 2, 3].map(() => loops.startRound(ANN, id, 0)));
        assert.strictEqual(starts.filter(({ status }) => status === 'fulfilled').length, 1);
        assert.deepStrictEqual([await Assessment.countDocuments(), await Interview.countDocuments()], [1, 1]);
        const { rounds: [{ test: exam, interview }] } = await loops.get(ANN, id);
        assert.ok(exam && interview);

        await interviewService.end(ANN, interview.id);
        await assessmentService.end(ANN, exam.id).catch(() => {}); // the questions themselves aren't here
        const own = await interviewService.start(ANN, { kind: 'talk', minutes: 30, count: 1 });
        await assert.rejects(loops.startRound(ANN, id, 1), { statusCode: 409, message: /still running/ });
        await interviewService.end(ANN, own.id);
        assert.strictEqual((await loops.startRound(ANN, id, 1)).rounds[1].state, 'running');
    });
});
