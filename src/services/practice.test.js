// The part with a database needs one that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

const { userActivitySchema } = require('codedex-shared/contracts');

const { dayIn, toTimeZone } = require('../utils/day');
const rank = require('../utils/ranking');
const { findMissedDays, toStreaks } = require('../utils/streaks');
const HistoryService = require('./historyService');

test('a day begins at midnight where the user is', () => {
    const date = new Date('2026-12-29T20:00:00Z');
    assert.deepStrictEqual(['Asia/Kolkata', 'UTC', 'America/Los_Angeles'].map(zone => dayIn(zone, date)), ['2026-12-30', '2026-12-29', '2026-12-29']);
    assert.deepStrictEqual([toTimeZone('Mars/Base'), toTimeZone(undefined), toTimeZone('Asia/Tokyo')], ['UTC', 'UTC', 'Asia/Tokyo']);
});

test('streaks', () => {
    const days = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-28', '2026-12-29'];
    const on = today => toStreaks(days, today);
    assert.deepStrictEqual(on('2026-12-29'), { currentStreak: 2, longestStreak: 3 });
    assert.deepStrictEqual(on('2026-12-30'), { currentStreak: 2, longestStreak: 3 }, 'today is not over');
    assert.deepStrictEqual(on('2026-12-31'), { currentStreak: 0, longestStreak: 3 });
    assert.deepStrictEqual(on('2026-12-28'), { currentStreak: 2, longestStreak: 3 }, 'after a flight west');
    assert.deepStrictEqual(toStreaks(['2026-02-28', '2026-03-01', '2026-03-29', '2026-03-30'], '2026-04-30'), { currentStreak: 0, longestStreak: 2 });
    assert.deepStrictEqual(toStreaks([], '2026-12-29'), { currentStreak: 0, longestStreak: 0 });
});

test('missed days are recent ones after the first', () => {
    assert.deepStrictEqual(findMissedDays(['2026-12-25', '2026-12-28'], '2026-12-30'), ['2026-12-29', '2026-12-27', '2026-12-26']);
    assert.strictEqual(findMissedDays(['2026-01-01'], '2026-12-30').length, 30);
});

test('a ranking counts each user once, and leaves out the user', () => {
    const best = [40, 50, 60, 70, 5000].map((timeMs, i) => ({ _id: `u${i}`, timeMs, memoryKb: i ? null : 9000 }));
    const mine = { userId: 'me', timeMs: 50, memoryKb: 8000 };
    const { others, time, memory } = rank(mine, [...best, { _id: 'me', timeMs: 1 }]);
    assert.deepStrictEqual([others, time.percent, memory], [5, 60, undefined]);
    assert.strictEqual(time.buckets.reduce((sum, { count }) => sum + count, 0), 5);
    assert.ok(time.buckets.length <= 20);
    assert.strictEqual(rank(mine, best.slice(1)).time, undefined, 'too few to compare with');

    const same = rank({ userId: 'me', timeMs: 50 }, best.map(({ _id }) => ({ _id, timeMs: 50 }))).time;
    assert.deepStrictEqual([same.percent, same.buckets], [0, [{ from: 50, count: 5 }]]);
    const slowest = rank({ userId: 'me', timeMs: 9999 }, best).time;
    assert.ok(slowest.buckets.at(-1).from + slowest.step > 9999, 'the own one is always inside');
});

test('streaks and rankings from the database', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const mongoose = require('mongoose');
    const Submission = require('../models/submissionModel');
    const SubmissionRepository = require('../repositories/submissionRepository');

    // Its own database: test files run at the same time
    await mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_streaks_test' });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });
    await mongoose.connection.dropDatabase();
    const filled = [];
    const service = new HistoryService({ submissionRepository: new SubmissionRepository(), getOpenContests: async () => ['running'], fetchFilledDays: async () => filled });
    const add = fields => Submission.create({ userId: 'me', problemId: 'p', language: 'CPP', code: 'c', status: 'AC', timeMs: 50, timeZone: 'Asia/Kolkata', ...fields });

    await t.test('acceptance counts what is judged, but not in contests', async () => {
        for(const fields of [{}, { status: 'WA' }, { status: 'CE' }, { status: 'PENDING' }, { contestId: 'running' }]) await add({ problemId: 'q', ...fields });
        const expected = { q: { accepted: 1, total: 3 } };
        assert.deepStrictEqual(await service.getAcceptance(['q', 'nobody']), expected);
        await add({ problemId: 'q' });
        assert.deepStrictEqual(await service.getAcceptance(['q']), expected, 'remembered for a while');
        await Submission.deleteMany({ problemId: 'q' });
    });

    const today = dayIn('Asia/Kolkata');
    const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    await add({ day: yesterday, language: 'PYTHON' });
    await add({ day: today, status: 'WA' });
    const mine = await add({ day: today });
    await add({ problemId: 'secret', status: 'AC', day: today, contestId: 'running', language: 'CPP' });
    const { activity } = await service.getActivity('me', { page: 1, limit: 10 });
    userActivitySchema.strict().parse(activity);
    assert.deepStrictEqual({ ...activity.stats, languages: activity.stats.languages.sort() }, { solved: 1, currentStreak: 2, longestStreak: 2, languages: ['CPP', 'PYTHON'] });
    assert.deepStrictEqual([activity.today, activity.days], [today, [{ date: yesterday, count: 1 }, { date: today, count: 3 }]]);
    await t.test('days that were filled in keep a streak', async () => {
        const ago = days => new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10);
        await add({ userId: 'gap', day: ago(3) });
        await add({ userId: 'gap', day: ago(1) });
        const read = async () => (await service.getActivity('gap', { page: 1, limit: 10 })).activity;
        assert.deepStrictEqual([(await read()).stats.currentStreak, (await read()).missedDays], [1, [ago(2)]]);
        filled.push(ago(2));
        assert.deepStrictEqual([(await read()).stats.currentStreak, (await read()).missedDays], [3, []]);
        filled.length = 0;
        await Submission.deleteMany({ userId: 'gap' });
    });
    const { stats, days } = (await service.getActivity('nobody', { page: 1, limit: 10 })).activity;
    assert.deepStrictEqual([stats, days], [{ solved: 0, currentStreak: 0, longestStreak: 0, languages: [] }, []]);

    for(const i of [1, 2, 3, 4, 5]) await add({ userId: `u${i}`, timeMs: i * 20 });
    await add({ userId: 'u1', timeMs: 500 });
    await add({ userId: 'u6', timeMs: 1, status: 'WA' });
    const me = { id: 'me', permissions: [] };
    const ranking = await service.getRanking(me, mine.id);
    assert.deepStrictEqual([ranking.others, ranking.time.percent, ranking.memory], [5, 60, undefined]);
    const secret = await add({ contestId: 'running' });
    await assert.rejects(service.getRanking(me, secret.id), { statusCode: 409 });
    await assert.rejects(service.getRanking({ id: 'u1', permissions: [] }, mine.id), { statusCode: 404 });
});
