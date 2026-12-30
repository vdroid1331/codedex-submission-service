const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_SETTINGS, submissionDetailsSchema, submissionJobSchema, submissionResultSchema } = require('codedex-shared/contracts');

const SubmissionService = require('./submissionService');

const PROBLEM = {
    codeStubs: [{ language: 'CPP', startSnippet: '#include <a>\n#include <b>', endSnippet: 'int main() {}' }],
    sampleTests: [{ input: '1', output: '2', isSample: true }],
    testCount: 2,
    version: 'v1',
    checker: { type: 'exact' },
    limits: {}
};
const REQUEST = { userId: 'user', problemId: 'problem', code: 'line 1\nline 2', language: 'CPP' };

const OWNER = { id: 'user', permissions: ['submission:create', 'submission:read:own'] };

function createService(overrides = {}) {
    const calls = { jobs: [], pushed: [], recovered: [], standings: [], daily: [] };
    const service = new SubmissionService({
        submissionRepository: {
            createSubmission: async data => ({ id: 's1', status: 'PENDING', ...data }),
            saveResult: async (id, result) => ({ id, ...REQUEST, ...result }),
            findStuck: async () => [{ id: 's1', ...REQUEST, recoveries: 0 }],
            countRecovery: async id => calls.recovered.push(id)
        },
        readSettings: async () => DEFAULT_SETTINGS,
        checkEntry: async () => undefined,
        updateStandings: async id => calls.standings.push(id),
        queueDailyCheck: async ({ problemId }) => calls.daily.push(problemId),
        retryLostJob: async () => true,
        fetchProblemDetails: async () => PROBLEM,
        addSubmissionJob: async job => calls.jobs.push(job),
        sendToUser: async (userId, result) => calls.pushed.push([userId, result]),
        ...overrides
    });
    return { service, calls };
}

test('queues the solution inside the driver code, with its position', async () => {
    const { service, calls } = createService();
    const result = await service.addSubmission(OWNER, REQUEST);
    const [job] = calls.jobs;
    submissionJobSchema.parse(job);
    const lines = job.code.split('\n');
    const { offset, count } = job.solutionPosition;
    assert.strictEqual(lines.slice(offset, offset + count).join('\n'), REQUEST.code);
    assert.deepStrictEqual([job.problemId, job.problemVersion, job.testCases], ['problem', 'v1', undefined]);
    assert.deepStrictEqual([result.submissionId, result.status], ['s1', 'PENDING']);
    assert.ok(!('code' in result) && !('userId' in result));
});

test('refuses a language or problem that cannot be judged', async () => {
    const { service, calls } = createService();
    await assert.rejects(service.addSubmission(OWNER, { ...REQUEST, language: 'JAVA' }), { statusCode: 400 });
    const untested = createService({ fetchProblemDetails: async () => ({ ...PROBLEM, testCount: 0 }) });
    await assert.rejects(untested.service.addSubmission(OWNER, REQUEST), { statusCode: 400 });
    assert.strictEqual(calls.jobs.length, 0);
});

test('a verdict is saved, then pushed', async () => {
    const { service, calls } = createService();
    await service.completeSubmission({ submissionId: 's1', verdict: 'AC', passed: 2, total: 2, timeMs: 5, message: '' });
    const [[userId, result]] = calls.pushed;
    submissionResultSchema.parse(result);
    assert.deepStrictEqual([userId, result.status, result.passed], ['user', 'AC', 2]);
    assert.deepStrictEqual(calls.daily, ['problem']);
    await service.completeSubmission({ submissionId: 's1', verdict: 'WA', passed: 1, total: 2, timeMs: 5, message: '' });
    assert.strictEqual(calls.daily.length, 1);
});

test('a failed push does not fail the job, but a failed save does', async () => {
    const offline = createService({ sendToUser: async () => { throw new Error('offline'); } });
    await offline.service.completeSubmission({ submissionId: 's1', verdict: 'AC' });
    const missing = createService({ submissionRepository: { saveResult: async () => null, getSubmission: async () => null } });
    await assert.rejects(missing.service.completeSubmission({ submissionId: 's1', verdict: 'AC' }), { statusCode: 404 });
});

test('a submission that could not be queued is kept for later', async () => {
    const { service } = createService({ addSubmissionJob: async () => { throw new Error('offline'); } });
    assert.strictEqual((await service.addSubmission(OWNER, REQUEST)).status, 'PENDING');
});

test('a second verdict is ignored', async () => {
    const { service, calls } = createService({
        submissionRepository: { saveResult: async () => null, getSubmission: async id => ({ id, ...REQUEST, status: 'AC' }) }
    });
    await service.completeSubmission({ submissionId: 's1', verdict: 'IE' });
    assert.strictEqual(calls.pushed.length, 0);
});

test('stuck submissions are queued again, unless they are still in a queue', async () => {
    const lost = createService();
    await lost.service.recoverStuck();
    submissionJobSchema.parse(lost.calls.jobs[0]);
    assert.deepStrictEqual(lost.calls.recovered, ['s1']);

    const waiting = createService({ retryLostJob: async () => false });
    await waiting.service.recoverStuck();
    assert.strictEqual(waiting.calls.jobs.length, 0);
});

test('gives up on a submission that gets stuck again and again', async () => {
    const { service, calls } = createService();
    service.submissionRepository.findStuck = async () => [{ id: 's1', ...REQUEST, recoveries: 3 }];
    await service.recoverStuck();
    assert.strictEqual(calls.jobs.length, 0);
    assert.strictEqual(calls.pushed[0][1].status, 'IE');
});

test('user A cannot see a submission of user B, but a moderator can', async () => {
    const { service } = createService({
        submissionRepository: { getSubmission: async id => id === 's1' ? { id, ...REQUEST, userId: 'B', status: 'AC', createdAt: new Date(0) } : null }
    });
    const user = (id, ...permissions) => ({ id, permissions: ['submission:read:own', ...permissions] });
    const own = submissionDetailsSchema.parse(await service.getResultFor(user('B'), 's1'));
    assert.deepStrictEqual([own.status, own.code], ['AC', REQUEST.code]);
    assert.ok(!('userId' in own));
    const seen = await service.getResultFor(user('M', 'submission:read:any'), 's1');
    assert.deepStrictEqual([seen.status, seen.userId], ['AC', 'B']);

    const refusal = await service.getResultFor(user('A'), 's1').catch(error => error);
    const missing = await service.getResultFor(user('A'), 's2').catch(error => error);
    assert.deepStrictEqual([refusal.statusCode, refusal.name], [404, missing.name], 'it looks the same as one that does not exist');
});

test('a verdict in a contest changes the standings, and is tried again if that fails', async () => {
    const entry = { contestId: 'c', participantId: 'p', contestMs: 5 };
    const saved = createService({ checkEntry: async () => entry });
    let created;
    saved.service.submissionRepository.createSubmission = async data => created = { id: 's1', ...data };
    await saved.service.addSubmission(OWNER, { ...REQUEST, contestId: 'c' });
    assert.deepStrictEqual([created.contestId, created.participantId, created.contestMs], ['c', 'p', 5]);

    const submission = { id: 's1', ...REQUEST, ...entry, status: 'AC' };
    let isBroken = true;
    let isJudged = false;
    const { service, calls } = createService({
        submissionRepository: { saveResult: async () => isJudged ? null : (isJudged = true, submission), getSubmission: async () => submission },
        updateStandings: async id => {
            if(isBroken) throw new Error('offline');
            calls.standings.push(id);
        }
    });
    await assert.rejects(service.completeSubmission({ submissionId: 's1', verdict: 'AC' }));
    assert.strictEqual(calls.pushed.length, 1, 'the user still gets the verdict');
    isBroken = false;
    await service.completeSubmission({ submissionId: 's1', verdict: 'AC' });
    assert.deepStrictEqual([calls.standings, calls.pushed.length], [['p'], 1]);
});

test('a reserved problem only takes code from its contest', async () => {
    const reserved = { fetchProblemDetails: async () => ({ ...PROBLEM, isReserved: true }) };
    await assert.rejects(createService(reserved).service.addSubmission(OWNER, REQUEST), { statusCode: 404 });
    const { service, calls } = createService({ ...reserved, checkEntry: async () => ({ contestId: 'c' }) });
    await service.addSubmission(OWNER, REQUEST);
    assert.strictEqual(calls.jobs.length, 1);
});

test('nothing is taken that an admin turned off, or for an archived problem', async () => {
    const refused = async (settings, statusCode, overrides) => {
        const { service, calls } = createService({ readSettings: async () => ({ ...DEFAULT_SETTINGS, ...settings }), ...overrides });
        await assert.rejects(service.addSubmission(OWNER, REQUEST), { statusCode });
        assert.strictEqual(calls.jobs.length, 0);
    };
    await refused({ submissions: false }, 503);
    await refused({ maintenance: true }, 503);
    await refused({ languages: ['JAVA'] }, 400);
    await refused({}, 409, { fetchProblemDetails: async () => ({ ...PROBLEM, isArchived: true }) });
});
