const test = require('node:test');
const assert = require('node:assert');

const { DEFAULT_SETTINGS, projectRunJobSchema, projectRunResultSchema } = require('codedex-shared/contracts');

const ProjectRunService = require('./projectRunService');

const ANN = { id: 'ann', permissions: ['submission:read:own'] };

function createService(overrides = {}) {
    const jobs = [];
    const service = new ProjectRunService({
        readSettings: async () => DEFAULT_SETTINGS,
        fetchProjectRunInfo: async () => ({ environment: 'node' }),
        addProjectRunJob: async job => jobs.push(projectRunJobSchema.parse(job)) > 0,
        getProjectRunJob: async () => null,
        ...overrides
    });
    return { service, jobs };
}

test('queues a milestone, and no files', async () => {
    const { service, jobs } = createService();
    const run = projectRunResultSchema.parse(await service.add(ANN, { project: 'shop', milestone: 'first' }));
    assert.deepStrictEqual(jobs.map(({ runId, userId, project, milestone }) => [runId, userId, project, milestone]), [[run.runId, 'ann', 'shop', 'first']]);
});

test('one at a time, and only if the judge takes the language', async () => {
    await assert.rejects(createService({ addProjectRunJob: async () => false }).service.add(ANN, { project: 'shop' }), { statusCode: 409 });
    const readSettings = async () => ({ ...DEFAULT_SETTINGS, languages: ['PYTHON'] });
    await assert.rejects(createService({ readSettings }).service.add(ANN, { project: 'shop' }), { statusCode: 400 });
});

test('only its user can read a result', async () => {
    const read = (user, job) => createService({ getProjectRunJob: async () => ({ userId: 'ann', ...job }) }).service.getFor(user, 'r');
    assert.strictEqual((await read(ANN, { state: 'active' })).status, 'PENDING');
    assert.strictEqual((await read(ANN, { state: 'failed' })).status, 'IE');
    assert.strictEqual((await read(ANN, { state: 'completed', result: { status: 'DONE' } })).status, 'DONE');
    await assert.rejects(read({ ...ANN, id: 'bob' }, { state: 'active' }), { statusCode: 404 });
});
