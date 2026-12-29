const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_SETTINGS, runJobSchema, runResultSchema } = require('codedex-shared/contracts');

const RunService = require('./runService');

const PROBLEM = {
    codeStubs: [{ language: 'PYTHON', startSnippet: 'import sys', endSnippet: 'main()' }],
    sampleTests: [{ input: '1', output: '2', isSample: true }, { input: '3', output: '4', isSample: true }],
    checker: { type: 'exact' },
    limits: { timeMs: 1000 }
};
const REQUEST = { userId: 'user', problemId: 'problem', code: 'x', language: 'PYTHON' };

const OWNER = { id: 'user', permissions: ['submission:read:own'] };

function createService(overrides = {}) {
    const jobs = [];
    const service = new RunService({
        readSettings: async () => DEFAULT_SETTINGS,
        checkEntry: async () => undefined,
        fetchProblemDetails: async () => PROBLEM,
        addRunJob: async job => jobs.push(runJobSchema.parse(job)),
        getRunJob: async () => null,
        ...overrides
    });
    return { service, jobs };
}

test('runs the sample tests', async () => {
    const { service, jobs } = createService();
    const run = runResultSchema.parse(await service.addRun(OWNER, REQUEST));
    assert.deepStrictEqual([run.runId, run.status], [jobs[0].runId, 'PENDING']);
    assert.deepStrictEqual(jobs[0].cases, [{ input: '1', output: '2' }, { input: '3', output: '4' }]);
    assert.deepStrictEqual(jobs[0].limits, PROBLEM.limits);
});

test('runs an input of the user, even an empty one, without an expected output', async () => {
    const { service, jobs } = createService();
    await service.addRun(OWNER, { ...REQUEST, input: '' });
    assert.deepStrictEqual(jobs[0].cases, [{ input: '' }]);
});

test('refuses what it cannot run', async () => {
    await assert.rejects(createService().service.addRun(OWNER, { ...REQUEST, language: 'CPP' }), { statusCode: 400 });
    const { service } = createService({ fetchProblemDetails: async () => ({ ...PROBLEM, sampleTests: [] }) });
    await assert.rejects(service.addRun(OWNER, REQUEST), { statusCode: 400 });
});

test('reads the result from the queue', async () => {
    const status = async job => (await createService({ getRunJob: async () => job && { userId: 'user', ...job } }).service.getResultFor(OWNER, 'r')).status;
    assert.strictEqual(await status({ state: 'active' }), 'PENDING');
    assert.strictEqual(await status({ state: 'failed' }), 'IE');
    assert.strictEqual(await status({ state: 'completed', result: { runId: 'r', status: 'DONE' } }), 'DONE');
    await assert.rejects(status(null), { statusCode: 404 });
});

test('nobody else can see a run', async () => {
    const { service } = createService({ getRunJob: async () => ({ userId: 'user', state: 'active' }) });
    await assert.rejects(service.getResultFor({ ...OWNER, id: 'other' }, 'r'), { statusCode: 404 });
});
