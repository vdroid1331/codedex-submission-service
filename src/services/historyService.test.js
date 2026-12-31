const test = require('node:test');
const assert = require('node:assert');

const { submissionSummarySchema, userActivitySchema, userProgressSchema } = require('codedex-shared/contracts');

const HistoryService = require('./historyService');

/** Without any questions */
const attemptRepository = { getProblems: async () => [], countPerDay: async () => [] };
const submission = id => ({ id, problemId: 'p', language: 'CPP', status: 'AC', code: 'secret', createdAt: new Date() });

test('lists one page, without code', async () => {
    const all = ['5', '4', '3', '2', '1'].map(submission);
    const service = new HistoryService({ attemptRepository, getOpenContests: async () => [], fetchFilledDays: async () => [], submissionRepository: {
        listSubmissions: async ({ userId, status, skip, limit }) => {
            assert.deepStrictEqual([userId, status], ['u', 'AC']);
            return { submissions: all.slice(skip, skip + limit), total: all.length };
        }
    } });
    const idsOf = async page => {
        const { submissions, pagination } = await service.list('u', { status: 'AC', page, limit: 2 });
        assert.deepStrictEqual(pagination, { page, limit: 2, total: 5, totalPages: 3 });
        return submissions.map(item => submissionSummarySchema.strict().parse(item).submissionId);
    };
    assert.deepStrictEqual([await idsOf(1), await idsOf(3), await idsOf(4)], [['5', '4'], ['1'], []]);
});

test('tells solved problems from attempted ones', async () => {
    const day = n => new Date(Date.UTC(2026, 0, n));
    const service = new HistoryService({ attemptRepository, getOpenContests: async () => [], fetchFilledDays: async () => [], submissionRepository: {
        getProblems: async () => [{ _id: 'a', solvedAt: day(1) }, { _id: 'b', solvedAt: null }, { _id: 'c', solvedAt: day(2) }],
        countPerDay: async () => [{ _id: '2026-01-01', count: 3 }],
        getAccepted: async () => ({ days: ['2026-01-01', '2026-01-02'], languages: ['CPP'] })
    } });
    assert.deepStrictEqual(userProgressSchema.parse(await service.getProgress('u')), { solved: ['a', 'c'], attempted: ['b'], done: [] });
    const { activity, pagination } = await service.getActivity('u', { page: 1, limit: 1 });
    const { solved, days } = userActivitySchema.strict().parse(activity);
    assert.deepStrictEqual(solved.map(({ problemId }) => problemId), ['c'], 'newest first');
    assert.deepStrictEqual(pagination, { page: 1, limit: 1, total: 2, totalPages: 2 });
    assert.deepStrictEqual((await service.getActivity('u', { page: 2, limit: 1 })).activity.solved.map(({ problemId }) => problemId), ['a']);
    assert.deepStrictEqual(days, [{ date: '2026-01-01', count: 3 }]);
});
