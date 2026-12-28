const test = require('node:test');
const assert = require('node:assert');

const { submissionSummarySchema, userActivitySchema, userProgressSchema } = require('codedex-shared/contracts');

const HistoryService = require('./historyService');

const submission = id => ({ id, problemId: 'p', language: 'CPP', status: 'AC', code: 'secret', createdAt: new Date() });

test('pages end where the next one starts', async () => {
    const all = ['5', '4', '3', '2', '1'].map(submission);
    const service = new HistoryService({ submissionRepository: {
        listSubmissions: async ({ userId, before, limit }) => {
            assert.strictEqual(userId, 'u');
            return all.filter(({ id }) => !before || id < before).slice(0, limit);
        }
    } });
    const pages = [];
    let before;
    do {
        const { submissions, next } = await service.list('u', { before, limit: 2 });
        submissions.forEach(item => submissionSummarySchema.strict().parse(item)); // no code
        pages.push(submissions.map(({ submissionId }) => submissionId));
        before = next;
    } while(before);
    assert.deepStrictEqual(pages, [['5', '4'], ['3', '2'], ['1']]);
});

test('tells solved problems from attempted ones', async () => {
    const day = n => new Date(Date.UTC(2026, 0, n));
    const service = new HistoryService({ submissionRepository: {
        getProblems: async () => [{ _id: 'a', solvedAt: day(1) }, { _id: 'b', solvedAt: null }, { _id: 'c', solvedAt: day(2) }],
        countPerDay: async () => [{ _id: '2026-01-01', count: 3 }]
    } });
    assert.deepStrictEqual(userProgressSchema.parse(await service.getProgress('u')), { solved: ['a', 'c'], attempted: ['b'] });
    const { solved, days } = userActivitySchema.strict().parse(await service.getActivity('u'));
    assert.deepStrictEqual(solved.map(({ problemId }) => problemId), ['c', 'a'], 'newest first');
    assert.deepStrictEqual(days, [{ date: '2026-01-01', count: 3 }]);
});
