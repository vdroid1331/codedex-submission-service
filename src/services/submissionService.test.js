const test = require('node:test');
const assert = require('node:assert');

const { submissionJobSchema, submissionResultSchema } = require('codedex-shared/contracts');

const SubmissionService = require('./submissionService');

const PROBLEM = {
    codeStubs: [{ language: 'CPP', startSnippet: '#include <a>\n#include <b>', endSnippet: 'int main() {}' }],
    testCases: [{ _id: 'x', input: '1', output: '2', isSample: true }, { _id: 'y', input: '3', output: '4', isSample: false }]
};
const REQUEST = { userId: 'user', problemId: 'problem', code: 'line 1\nline 2', language: 'CPP' };

function createService(overrides = {}) {
    const calls = { jobs: [], pushed: [] };
    const service = new SubmissionService({
        submissionRepository: {
            createSubmission: async data => ({ id: 's1', status: 'PENDING', ...data }),
            saveResult: async (id, result) => ({ id, ...REQUEST, ...result })
        },
        fetchProblemDetails: async () => PROBLEM,
        addSubmissionJob: async job => calls.jobs.push(job),
        sendToUser: async (userId, result) => calls.pushed.push([userId, result]),
        ...overrides
    });
    return { service, calls };
}

test('queues the solution inside the driver code, with its position', async () => {
    const { service, calls } = createService();
    const result = await service.addSubmission(REQUEST);
    const [job] = calls.jobs;
    submissionJobSchema.parse(job);
    const lines = job.code.split('\n');
    const { offset, count } = job.solutionPosition;
    assert.strictEqual(lines.slice(offset, offset + count).join('\n'), REQUEST.code);
    assert.strictEqual(job.testCases.length, 2);
    assert.deepStrictEqual([result.submissionId, result.status], ['s1', 'PENDING']);
    assert.ok(!('code' in result) && !('userId' in result));
});

test('refuses a language or problem that cannot be judged', async () => {
    const { service, calls } = createService();
    await assert.rejects(service.addSubmission({ ...REQUEST, language: 'JAVA' }), { statusCode: 400 });
    const untested = createService({ fetchProblemDetails: async () => ({ ...PROBLEM, testCases: [] }) });
    await assert.rejects(untested.service.addSubmission(REQUEST), { statusCode: 400 });
    assert.strictEqual(calls.jobs.length, 0);
});

test('a verdict is saved, then pushed', async () => {
    const { service, calls } = createService();
    await service.completeSubmission({ submissionId: 's1', verdict: 'AC', passed: 2, total: 2, timeMs: 5, message: '' });
    const [[userId, result]] = calls.pushed;
    submissionResultSchema.parse(result);
    assert.deepStrictEqual([userId, result.status, result.passed], ['user', 'AC', 2]);
});

test('a failed push does not fail the job, but a failed save does', async () => {
    const offline = createService({ sendToUser: async () => { throw new Error('offline'); } });
    await offline.service.completeSubmission({ submissionId: 's1', verdict: 'AC' });
    const missing = createService({ submissionRepository: { saveResult: async () => null } });
    await assert.rejects(missing.service.completeSubmission({ submissionId: 's1', verdict: 'AC' }), { statusCode: 404 });
});
