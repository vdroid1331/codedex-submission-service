// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

const { SUBMISSION_QUEUE, submissionJobSchema, WORKER_KEY } = require('codedex-shared/contracts');

test('the admin panel for submissions', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const { Worker } = require('bullmq');
    const mongoose = require('mongoose');

    const redis = require('../config/redisConfig');
    const Rejudge = require('../models/rejudgeModel');
    const Submission = require('../models/submissionModel');
    const { addRejudgeJobs, addSubmissionJob } = require('../producers/submissionQueueProducer');
    const submissionQueue = require('../queues/submissionQueue');
    const AdminRepository = require('../repositories/adminRepository');
    const SubmissionRepository = require('../repositories/submissionRepository');
    const AdminService = require('./adminService');
    const QueueService = require('./queueService');
    const RejudgeService = require('./rejudgeService');

    const ADMIN = { id: 'admin', permissions: [] };
    const PROBLEM_ID = 'a'.repeat(24);
    const PROBLEM = { codeStubs: [{ language: 'CPP' }], version: 'v2' };
    const adminRepository = new AdminRepository();
    const entries = [];
    const audit = async ({ action }) => entries.push(action);
    const queued = [];
    const rejudgeService = new RejudgeService({
        queueDailyCheck: async () => {},
        adminRepository, fetchProblemDetails: async () => PROBLEM, addSubmissionJobs: addRejudgeJobs, queueRejudge: async id => queued.push(id), audit
    });
    const retries = [];
    const queueService = new QueueService({ queues: { [SUBMISSION_QUEUE]: submissionQueue }, redis, rejudgeService, queueRetryAll: async data => retries.push(data), audit });
    const adminService = new AdminService({ adminRepository, countWaiting: () => queueService.countWaiting() });

    t.before(() => mongoose.connect(process.env.ATLAS_DB_URL));
    t.beforeEach(async () => {
        await mongoose.connection.dropDatabase();
        await redis.flushdb();
        for(const list of [entries, queued, retries]) list.length = 0;
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await submissionQueue.close();
        await redis.quit();
    });

    const add = (fields = {}) => Submission.create({ userId: 'ann', problemId: PROBLEM_ID, language: 'CPP', code: 'code', status: 'WA', ...fields });
    const jobs = () => submissionQueue.getJobs(['prioritized', 'waiting'], 0, -1, true);
    const verdict = (submission, rejudgeId, status) =>
        rejudgeService.complete({ submissionId: submission.id, rejudgeId, verdict: status, passed: 1, total: 2, timeMs: 3, message: 'new' });
    /** Makes the first job in the queue fail for good. */
    async function failNext() {
        const worker = new Worker(SUBMISSION_QUEUE, null, { connection: redis });
        const job = await worker.getNextJob('token');
        await job.moveToFailed(Object.assign(new Error('broken'), { name: 'UnrecoverableError' }), 'token', false);
        await worker.close();
    }

    await t.test('judges all submissions of a problem again, and keeps old verdicts until then', async () => {
        const submissions = [await add(), await add({ status: 'AC', memoryKb: 9 }), await add(), await add({ status: 'PENDING' }), await add({ language: 'JAVA' }), await add({ problemId: 'b'.repeat(24) })];
        assert.strictEqual(await rejudgeService.count({ problemId: PROBLEM_ID }), 4);
        await assert.rejects(rejudgeService.rejudgeMany(ADMIN, { problemId: PROBLEM_ID, expected: 3 }), { statusCode: 409 });
        const { id } = await rejudgeService.rejudgeMany(ADMIN, { problemId: PROBLEM_ID, expected: 4 });
        assert.deepStrictEqual([entries, queued], [['submission.rejudge-many'], [id]]);
        await rejudgeService.run(id);
        await rejudgeService.run(id); // as after a restart

        const added = await jobs();
        assert.deepStrictEqual(added.map(({ data }) => data.submissionId), submissions.slice(0, 3).map(submission => submission.id));
        const job = submissionJobSchema.parse(added[0].data);
        assert.deepStrictEqual([job.rejudgeId, job.problemVersion], [id, 'v2']);
        assert.strictEqual((await Submission.findById(submissions[1].id)).status, 'AC');

        await verdict(submissions[0], id, 'AC');
        await verdict(submissions[0], id, 'WA'); // the same job again
        await verdict(submissions[1], id, 'TLE');
        assert.strictEqual((await Submission.findById(submissions[1].id)).memoryKb, undefined);
        await verdict(submissions[2], id, 'IE');
        const saved = await Submission.find({ _id: { $in: submissions.slice(0, 3).map(({ _id }) => _id) } }).sort({ _id: 1 });
        assert.deepStrictEqual(saved.map(({ status, rejudgeId }) => [status, rejudgeId]), [['AC', undefined], ['TLE', undefined], ['WA', undefined]]);
        const { rejudges: [batch] } = await rejudgeService.list({ page: 1, limit: 20 });
        // Java isn't there anymore, and the judge failed once
        assert.deepStrictEqual([batch.total, batch.done, batch.changed, batch.failed], [4, 4, 2, 2]);
    });

    await t.test('a submission of a user goes before one that is judged again', async () => {
        const old = await add();
        const { id } = await rejudgeService.rejudgeOne(ADMIN, old.id);
        await rejudgeService.run(id);
        const fresh = await add({ status: 'PENDING' });
        await addSubmissionJob({ submissionId: fresh.id, userId: 'ann', language: 'CPP', code: 'code', problemId: PROBLEM_ID });
        const worker = new Worker(SUBMISSION_QUEUE, null, { connection: redis });
        assert.strictEqual((await worker.getNextJob('token')).id, fresh.id);
        await worker.close();
        await assert.rejects(rejudgeService.rejudgeOne(ADMIN, fresh.id), { statusCode: 409 });
    });

    await t.test('a failed submission is judged again when its job is retried', async () => {
        const submissions = [await add({ status: 'IE' }), await add({ status: 'IE' })];
        for(const { id } of submissions) {
            await addSubmissionJob({ submissionId: id, userId: 'ann', language: 'CPP', code: 'secret code', problemId: PROBLEM_ID });
            await failNext();
        }
        const failed = await queueService.listFailed(SUBMISSION_QUEUE, { page: 1, limit: 1 });
        assert.deepStrictEqual([failed.pagination.total, failed.jobs.length, failed.jobs[0].error], [2, 1, 'broken']);
        assert.ok(!JSON.stringify(failed).includes('secret code'));

        await queueService.retry(ADMIN, SUBMISSION_QUEUE, submissions[0].id);
        assert.strictEqual(queued.length, 1);
        assert.deepStrictEqual(await queueService.retryAll(ADMIN, SUBMISSION_QUEUE), { total: 1 });
        await queueService.retryAllNow({ ...retries[0], before: Date.now() + 1000 });
        assert.deepStrictEqual([queued.length, (await queueService.list())[0].failed], [2, 0]);
        await assert.rejects(queueService.retryAll(ADMIN, SUBMISSION_QUEUE), { statusCode: 409 });
        await assert.rejects(queueService.listFailed('constructor', { page: 1, limit: 1 }), { statusCode: 404 });
    });

    await t.test('queues can be paused, and evaluators are seen while they run', async () => {
        await queueService.setPaused(ADMIN, SUBMISSION_QUEUE, true);
        assert.strictEqual((await queueService.list())[0].paused, true);
        await queueService.setPaused(ADMIN, SUBMISSION_QUEUE, false);
        assert.deepStrictEqual([(await queueService.list())[0].paused, entries], [false, ['queue.pause', 'queue.resume']]);
        assert.deepStrictEqual(await queueService.listWorkers(), []);
        const worker = { name: 'one', startedAt: new Date().toISOString(), concurrency: 2, active: 0, memoryMb: 80, docker: true };
        await redis.set(`${WORKER_KEY}one`, JSON.stringify(worker));
        assert.deepStrictEqual(await queueService.listWorkers(), [worker]);
    });

    await t.test('submissions can be searched, and counted', async () => {
        await add({ createdAt: new Date() });
        const { id } = await add({ userId: 'bob', status: 'PENDING' });
        await new SubmissionRepository().saveResult(id, { status: 'AC', passed: 1, total: 1, timeMs: 1, message: '' });
        const old = mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 3 * 86400);
        await add({ _id: old, userId: 'eve', createdAt: old.getTimestamp() });

        const total = async query => (await adminService.listSubmissions({ page: 1, limit: 20, ...query })).pagination.total;
        const yesterday = new Date(Date.now() - 86400000).toISOString();
        assert.deepStrictEqual([await total({}), await total({ userId: 'bob' }), await total({ status: 'WA' }), await total({ from: yesterday }), await total({ to: yesterday })], [3, 1, 2, 2, 1]);
        assert.ok(!('code' in (await adminService.listSubmissions({ page: 1, limit: 1 })).submissions[0]));

        const stats = await adminService.getStats();
        assert.deepStrictEqual([stats.verdicts, stats.activeUsers, stats.waiting], [{ AC: 1, WA: 1 }, { day: 2, week: 3 }, 0]);
        assert.deepStrictEqual([stats.perHour.length, stats.perHour.reduce((sum, { count }) => sum + count, 0)], [24, 2]);
        assert.ok(stats.p95Ms >= 0 && stats.p95Ms < 5000);
        assert.ok(await Rejudge.countDocuments() === 0);
    });
});
