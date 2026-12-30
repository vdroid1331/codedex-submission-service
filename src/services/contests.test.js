// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

test('contests', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const { NotFoundError } = require('codedex-shared/server');
    const Redis = require('ioredis');
    const { matchSourceSchema } = require('codedex-shared/contracts');
const mongoose = require('mongoose');

    const Contest = require('../models/contestModel');
    const Participant = require('../models/participantModel');
    const { Rating, RatingChange } = require('../models/ratingModel');
    const Submission = require('../models/submissionModel');
    const ContestRepository = require('../repositories/contestRepository');
    const SubmissionRepository = require('../repositories/submissionRepository');
    const ContestAdminService = require('./contestAdminService');
    const ContestJobs = require('./contestJobs');
    const { ContestService } = require('./contestService');
    const HelpService = require('./helpService');
    const RatingService = require('./ratingService');
    const StandingsService = require('./standingsService');

    const MINUTE = 60 * 1000;
    const [A, B] = ['a', 'b'].map(letter => letter.repeat(24));
    const PAGE = { page: 1, limit: 20 };
    const user = (id, ...permissions) => ({ id, username: id.toUpperCase(), permissions: ['submission:create', ...permissions] });
    const [ann, bob, cat, dan] = ['ann', 'bob', 'cat', 'dan'].map(id => user(id));
    const ADMIN = user('admin', 'contest:manage', 'submission:read:any');

    // Not the database that other test files empty at the same time
    const redis = new Redis({ host: '127.0.0.1', port: Number(process.env.TEST_REDIS_PORT), db: 1 });
    const contestRepository = new ContestRepository();
    const calls = { audit: [], compare: [], ratings: [], published: [], told: [], coins: [] };
    const tell = async (userIds, { kind, reason = '' }) => calls.told.push([kind, ...(await userIds).sort(), reason].join(' ').trim());
    /** Nothing waits for notifications, so they can come a moment later. */
    async function waitForTold(count) {
        for(let i = 0; i < 100 && calls.told.length < count; i++) await new Promise(resolve => setTimeout(resolve, 20));
    }
    const sendNotifications = events => Promise.all(events.map(({ userIds, content }) => tell(userIds, content)));
    const problems = new Map();
    const fetchContestProblem = async id => {
        if(!problems.has(id)) throw new NotFoundError('Problem', id);
        return { info: problems.get(id), problem: { _id: id, description: 'secret' } };
    };
    const standingsService = new StandingsService({ contestRepository, redis });
    const contests = new ContestService({ contestRepository, standingsService, fetchContestProblem });
    const admin = new ContestAdminService({
        contestRepository, standingsService, fetchContestProblem, queueRatings: async id => calls.ratings.push(id), audit: async ({ action }) => calls.audit.push(action), notify: tell
    });
    const jobs = new ContestJobs({
        contestRepository, standingsService, fetchProblemDetails: async () => ({ codeStubs: [] }), publishReserved: async ids => calls.published.push(...ids),
        queueCompare: async id => calls.compare.push(id), queueRatings: async id => calls.ratings.push(id), sendNotifications,
        sendCoins: async jobs => calls.coins.push(...jobs)
    });

    t.before(async () => {
        await mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_contests_test' });
    });
    t.beforeEach(async () => {
        await mongoose.connection.dropDatabase();
        await Promise.all([Contest, Participant, Rating, RatingChange, Submission].map(model => model.syncIndexes()));
        await redis.flushdb();
        for(const list of Object.values(calls)) list.length = 0;
        problems.clear();
        problems.set(A, { title: 'First', slug: 'first', difficulty: 'easy', authorId: 'setter', isReserved: true });
        problems.set(B, { title: 'Second', difficulty: 'hard', isReserved: false });
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await redis.quit();
    });

    /** A published contest of an hour that starts tomorrow, frozen for the last 10 minutes. */
    async function plan(changes = {}) {
        const { id, version, startsAt } = await admin.create(ADMIN, { title: 'Weekly 1' });
        const { version: saved } = await admin.save(ADMIN, id, {
            baseVersion: version, title: 'Weekly 1', description: '', startsAt, durationMinutes: 60, freezeMinutes: 10, penaltyMinutes: 5, isRated: true,
            problems: [{ problemId: A, points: 100 }, { problemId: B, points: 200 }], ...changes
        });
        return admin.setPublished(ADMIN, id, { baseVersion: saved, isPublished: true });
    }
    /** Moves the start, so that the contest has run for so many minutes. */
    async function goTo(id, minute) {
        const { durationMinutes } = await Contest.findById(id);
        const startsAt = new Date(Date.now() - minute * MINUTE);
        await Contest.updateOne({ _id: id }, { startsAt, endsAt: new Date(startsAt.getTime() + durationMinutes * MINUTE) });
    }
    /** Submits right now, and judges it. */
    async function submit(who, contestId, problemId, status, code = 'code') {
        const entry = await contests.checkEntry(who, { contestId, problemId });
        const submission = await Submission.create({ userId: who.id, problemId, language: 'PYTHON', code, status, ...entry });
        if(status !== 'PENDING') await standingsService.update(entry.participantId);
        return submission;
    }
    const standings = async (id, who, query = {}) => (await contests.getStandings(who, id, { ...PAGE, ...query })).standings;
    const short = ({ rows }) => rows.map(({ rank, userId, points }) => [rank, userId, points]);

    await t.test('a draft is a secret, and has to be complete before everyone sees it', async () => {
        const { id, version, missing } = await admin.create(ADMIN, { title: 'Draft' });
        assert.deepStrictEqual(missing, ['Add a problem']);
        await assert.rejects(contests.get(ann, id), { statusCode: 404 });
        await assert.rejects(admin.setPublished(ADMIN, id, { baseVersion: version, isPublished: true }), { statusCode: 409 });
        await assert.rejects(plan({ problems: [{ problemId: 'c'.repeat(24), points: 1 }] }), { statusCode: 400 });
        await assert.rejects(plan({ startsAt: new Date(0).toISOString() }), { statusCode: 409 });

        const contest = await plan();
        assert.strictEqual((await contests.list(undefined, { list: 'current', ...PAGE })).contests.length, 1);
        await assert.rejects(admin.save(ADMIN, contest.id, { ...contest, baseVersion: 1, startsAt: contest.startsAt }), { statusCode: 409 });
        await assert.rejects(admin.delete(ADMIN, contest.id), { statusCode: 409 });
        await admin.delete(ADMIN, id);
        assert.ok(['contest.create', 'contest.save', 'contest.publish', 'contest.delete'].every(action => calls.audit.includes(action)));
    });

    await t.test('problems stay secret until the start, and then are only for participants', async () => {
        const { id } = await plan();
        const { problems: hidden, problemCount, isRegistered } = await contests.register(ann, id);
        assert.deepStrictEqual([hidden, problemCount, isRegistered], [undefined, 2, true]);
        await contests.register(ann, id);
        await assert.rejects(contests.getProblem(ann, id, A), { statusCode: 403 });
        await assert.rejects(contests.checkEntry(ann, { contestId: id, problemId: A }), { statusCode: 409 });
        for(const who of [ADMIN, user('setter')]) await assert.rejects(contests.register(who, id), { statusCode: 403 });

        await goTo(id, 5);
        const seen = await contests.get(ann, id);
        assert.deepStrictEqual([seen.participantCount, seen.problems.map(({ label, title }) => [label, title])], [1, [['A', 'First'], ['B', 'Second']]]);
        assert.ok(!JSON.stringify(seen).includes('isReserved') && !JSON.stringify(seen).includes('authorId'));
        assert.strictEqual((await contests.getProblem(ann, id, A)).description, 'secret');
        assert.strictEqual((await contests.get(undefined, id)).problems, undefined);
        for(const attempt of [() => contests.getProblem(bob, id, A), () => contests.checkEntry(bob, { contestId: id, problemId: A })]) await assert.rejects(attempt, { statusCode: 403 });
        await assert.rejects(contests.getProblem(ann, id, 'c'.repeat(24)), { statusCode: 404 });
        await assert.rejects(contests.unregister(ann, id), { statusCode: 409 });

        // Trying it outside first would save the penalty
        await assert.rejects(contests.checkEntry(ann, { problemId: B }), { statusCode: 409 });
        assert.strictEqual(await contests.checkEntry(bob, { problemId: B }), undefined);
        await goTo(id, 61);
        await assert.rejects(contests.checkEntry(ann, { contestId: id, problemId: A }), { statusCode: 409 });
        await assert.rejects(contests.register(bob, id), { statusCode: 409 });
    });

    await t.test('standings, also after a verdict has changed, and without Redis', async () => {
        const { id } = await plan();
        for(const who of [ann, bob, cat]) await contests.register(who, id);
        await goTo(id, 10);
        const wrong = await submit(ann, id, A, 'WA');
        await submit(ann, id, A, 'AC');
        await submit(bob, id, A, 'AC');
        assert.deepStrictEqual(short(await standings(id)), [[1, 'bob', 100], [2, 'ann', 100]], 'Cat has not tried anything');
        const { me } = await standings(id, ann);
        assert.deepStrictEqual([me.rank, me.results[A].wrong, me.penalty - me.results[A].solvedAt], [2, 1, 300]);

        await goTo(id, 20);
        await submit(cat, id, B, 'AC');
        const page = await contests.getStandings(ann, id, { page: 2, limit: 2 });
        assert.deepStrictEqual([page.pagination.total, short(page.standings), page.standings.me.rank], [3, [[3, 'ann', 100]], 3]);

        await Submission.updateOne({ _id: wrong._id }, { status: 'CE' });
        await standingsService.update(wrong.participantId);
        assert.strictEqual((await standings(id, ann)).me.results[A].wrong, 0);
        await redis.flushdb();
        assert.strictEqual((await standings(id)).rows.length, 3);
        assert.deepStrictEqual((await contests.get(cat, id)).problems.map(({ progress }) => progress), [undefined, 'solved']);
    });

    await t.test('many verdicts at once lose nothing', async () => {
        const { id } = await plan();
        await contests.register(ann, id);
        await goTo(id, 10);
        const entry = await contests.checkEntry(ann, { contestId: id, problemId: A });
        await Promise.all(Array.from({ length: 8 }, async (_, i) => {
            await Submission.create({ userId: 'ann', problemId: A, language: 'PYTHON', code: 'c', status: 'WA', ...entry, contestMs: entry.contestMs + i });
            await standingsService.update(entry.participantId);
        }));
        assert.strictEqual((await standings(id)).rows[0].results[A].wrong, 8);
    });

    await t.test('frozen standings only tell that there were tries', async () => {
        const { id } = await plan();
        for(const who of [ann, bob]) await contests.register(who, id);
        await goTo(id, 10);
        await submit(ann, id, A, 'AC');
        await goTo(id, 55);
        await submit(bob, id, B, 'AC');
        const frozen = await standings(id, bob);
        assert.deepStrictEqual([frozen.isFrozen, short(frozen)], [true, [[1, 'ann', 100], [2, 'bob', 0]]]);
        assert.deepStrictEqual(frozen.rows[1].results, { [B]: { wrong: 0, hidden: 1 } });
        assert.strictEqual((await contests.get(bob, id)).problems[1].progress, 'solved', 'of course Bob knows');

        await goTo(id, 61);
        await jobs.tick();
        assert.deepStrictEqual(short(await standings(id)), [[1, 'bob', 200], [2, 'ann', 100]]);
    });

    await t.test('once it has started, only the texts and a later end can change', async () => {
        const contest = await plan();
        await contests.register(ann, contest.id);
        await goTo(contest.id, 55);
        await submit(ann, contest.id, A, 'AC');
        const { startsAt } = await admin.get(contest.id);
        const save = changes => admin.save(ADMIN, contest.id, {
            title: 'Weekly 1', description: '', startsAt, durationMinutes: 60, freezeMinutes: 10, penaltyMinutes: 5, isRated: true, baseVersion: contest.version,
            problems: [{ problemId: A, points: 100 }, { problemId: B, points: 200 }], ...changes
        });
        for(const changes of [{ durationMinutes: 50 }, { penaltyMinutes: 0 }, { problems: [{ problemId: A, points: 100 }] }]) await assert.rejects(save(changes), { statusCode: 409 });
        await assert.rejects(admin.setPublished(ADMIN, contest.id, { baseVersion: contest.version, isPublished: false }), { statusCode: 409 });
        assert.strictEqual((await standings(contest.id)).rows[0].points, 0);
        await save({ durationMinutes: 90, description: '30 minutes more' });
        const { isFrozen, rows } = await standings(contest.id);
        assert.deepStrictEqual([isFrozen, rows[0].points], [false, 100], 'the freeze has moved, too');
        await admin.announce(ADMIN, contest.id, { text: 'More time' });
        assert.strictEqual((await contests.get(undefined, contest.id)).announcements[0].text, 'More time');
        await waitForTold(1);
        assert.deepStrictEqual(calls.told, ['announcement ann']);
    });

    const code = names => `def f(${names[0]}):
    ${names[1]} = {}
    for ${names[2]}, ${names[3]} in enumerate(${names[0]}):
        if ${names[3]} in ${names[1]} and ${names[1]}[${names[3]}] != ${names[2]}:
            ${names[1]}[${names[3]}] = max(${names[1]}[${names[3]}], ${names[2]} * 2 + 1)
        elif ${names[2]} % 3 == 0 or ${names[3]} < 0:
            ${names[1]}[${names[3]}] = ${names[2]} - len(${names[0]}) // 2
        else:
            ${names[1]}[${names[2]}] = [${names[3]}, ${names[2]}]
    return sorted(${names[1]}.values(), key=lambda x: str(x))`;

    await t.test('participants are reminded once, and again if the start moves', async () => {
        const { id } = await plan();
        for(const who of [ann, bob]) await contests.register(who, id);
        await jobs.tick();
        assert.deepStrictEqual(calls.told, [], 'it is tomorrow');
        await goTo(id, -10);
        await jobs.tick();
        await jobs.tick();
        assert.deepStrictEqual(calls.told, ['contest-soon ann bob']);
        await goTo(id, -14);
        await jobs.tick();
        assert.strictEqual(calls.told.length, 2);
    });

    await t.test('from the end to the ratings', async () => {
        const { id } = await plan();
        for(const who of [ann, bob, cat, dan]) await contests.register(who, id);
        await goTo(id, 10);
        await submit(ann, id, A, 'AC', code(['nums', 'seen', 'i', 'x']));
        await goTo(id, 20);
        await submit(bob, id, A, 'AC', code(['a', 'b', 'c', 'd']));
        await submit(cat, id, A, 'WA');
        const late = await submit(dan, id, B, 'PENDING');
        await goTo(id, 61);
        await jobs.tick();
        assert.strictEqual((await contests.get(ann, id)).phase, 'finishing', 'one is still being judged');
        await Submission.updateOne({ _id: late._id }, { status: 'AC' });
        await jobs.tick();
        assert.deepStrictEqual([(await contests.get(undefined, id)).phase, calls.published, calls.compare], ['finished', [A, B], [id]]);
        assert.deepStrictEqual(short(await standings(id)).map(([, name]) => name), ['dan', 'ann', 'bob', 'cat'], 'also what was judged later');
        assert.strictEqual((await contests.list(ann, { list: 'past', ...PAGE })).contests[0].isRegistered, true);

        await assert.rejects(admin.startRatings(ADMIN, id), { statusCode: 409 });
        await jobs.compare(id);
        await jobs.compare(id);
        const { matches, pagination } = await admin.listMatches(id, { status: 'open', ...PAGE });
        assert.deepStrictEqual([pagination.total, matches[0].label, matches[0].users.map(({ username }) => username)], [1, 'A', ['ANN', 'BOB']]);
        await assert.rejects(admin.startRatings(ADMIN, id), { statusCode: 409 });
        const { solutions } = await admin.getMatch(id, matches[0].id);
        const source = matchSourceSchema.parse(await admin.getMatchSource(id, matches[0].id));
        assert.deepStrictEqual(source.codes, solutions.map(({ code }) => code));
        assert.ok(matches[0].users.every(({ username, userId }) => !JSON.stringify(source).includes(username) && !JSON.stringify(source).includes(userId)), 'no names');
        assert.ok(solutions[0].code.includes('nums') && solutions[1].lines.length >= 10);

        const decide = (disqualify, reason = 'Copied') => admin.decideMatch(ADMIN, id, matches[0].id, { disqualify, reason });
        await assert.rejects(decide(['cat']), { statusCode: 400 });
        await decide(['ann', 'bob']);
        assert.strictEqual((await standings(id)).rows.length, 2);
        await decide(['bob']);
        assert.deepStrictEqual(short(await standings(id)).map(([, name]) => name), ['dan', 'ann', 'cat']);
        assert.deepStrictEqual([(await contests.get(bob, id)).disqualified, (await contests.get(ann, id)).disqualified], ['Copied', undefined]);
        await waitForTold(3);
        assert.deepStrictEqual(calls.told, ['disqualified ann Copied', 'disqualified bob Copied', 'disqualified ann'], 'nothing new for bob');
        calls.told.length = 0;

        await admin.startRatings(ADMIN, id);
        await assert.rejects(admin.startRatings(ADMIN, id), { statusCode: 409 });
        await assert.rejects(decide([]), { statusCode: 409 });
        assert.deepStrictEqual(calls.ratings, [id]);
        await jobs.rate(id);
        assert.deepStrictEqual(calls.told.sort(), ['rating ann', 'rating cat', 'rating dan']);
        // As after a crash in between
        await Contest.updateOne({ _id: id }, { ratings: 'running' });
        await jobs.rate(id);
        assert.deepStrictEqual(calls.coins[0].reason, { kind: 'contest', contestId: id, title: calls.coins[0].reason.title, rank: calls.coins[0].reason.rank, participants: 3 });
        assert.deepStrictEqual(calls.coins.slice(0, 3).map(({ userId, reason }) => `${reason.rank} ${userId}`).sort(), ['1 dan', '2 ann', '3 cat']);
        const ratings = new RatingService({ contestRepository });
        const { ratings: rows } = await ratings.list(PAGE);
        assert.deepStrictEqual(rows.map(({ rank, userId, contests }) => [rank, userId, contests]), [[1, 'dan', 1], [2, 'ann', 1], [3, 'cat', 1]]);
        assert.ok(rows[0].rating > 1500 && rows[2].rating < 1500);
        const own = await ratings.get('dan');
        assert.deepStrictEqual([own.best, own.points.length, own.points[0].rating], [rows[0].rating, 1, rows[0].rating]);
        assert.strictEqual((await ratings.listChanges('dan', PAGE)).changes[0].before, 1500);
        await assert.rejects(ratings.get('bob'), { statusCode: 404 });
        assert.deepStrictEqual((await standings(id)).rows[0].rating, { before: 1500, after: rows[0].rating });
    });

    await t.test('no AI help with a problem while it is in a contest', async () => {
        let isInInterview = false;
        const help = new HelpService({
            contestRepository, submissionRepository: new SubmissionRepository(), interviewRepository: { getRunning: async () => isInInterview ? {} : null },
            interviewService: { getSource: async () => ({ problems: [{ problemId: A }, { problemId: B }] }) }
        });
        const { id } = await plan();
        assert.deepStrictEqual(await help.check('cat', { problemId: A }), {}, 'before it, that tells nothing');
        await contests.register(ann, id);
        await goTo(id, 10);
        const submission = await submit(ann, id, A, 'WA');
        const about = { submissionId: submission.id };
        await assert.rejects(help.check('ann', about), { statusCode: 409 });
        await assert.rejects(help.check('cat', { problemId: A }), { statusCode: 409 }, 'not in the contest');
        await assert.rejects(help.checkInterview('cat', 'interview', A), { statusCode: 409 }, 'no interviewer either');
        await assert.rejects(help.checkInterview('cat', 'interview'), { statusCode: 409 }, 'one of its problems');
        await assert.rejects(help.checkInterview('cat', 'interview', 'f'.repeat(24)), { statusCode: 404 });
        await goTo(id, 61);
        await assert.rejects(help.check('ann', about), { statusCode: 409 }, 'not finished yet');
        await jobs.tick();
        const { submission: found } = await help.check('ann', about);
        assert.deepStrictEqual([found.problemId, found.code, found.status], [A, 'code', 'WA']);
        await assert.rejects(help.check('bob', about), { statusCode: 404 }, 'that of someone else');
        await assert.rejects(help.check('ann', { submissionId: 'f'.repeat(24) }), { statusCode: 404 });

        await contests.startVirtual(cat, id);
        await assert.rejects(help.check('cat', { problemId: A }), { statusCode: 409 });
        assert.deepStrictEqual(await help.check('bob', { problemId: A }), {});
        await Participant.updateOne({ kind: 'virtual' }, { startedAt: new Date(Date.now() - 61 * MINUTE) });
        assert.deepStrictEqual(await help.check('cat', { problemId: A }), {});
        isInInterview = true;
        await assert.rejects(help.check('cat', { problemId: A }), { statusCode: 409 });
        assert.strictEqual((await help.checkInterview('cat', 'interview', A)).problems.length, 2);
        isInInterview = false;
        await Submission.updateOne({ _id: submission._id }, { status: 'RUNNING' });
        await assert.rejects(help.check('ann', about), { statusCode: 409 }, 'no verdict yet');
    });

    await t.test('a virtual contest replays the standings, and changes nothing for others', async () => {
        const { id } = await plan();
        for(const who of [ann, bob]) await contests.register(who, id);
        await goTo(id, 10);
        await submit(ann, id, A, 'AC');
        await goTo(id, 40);
        await submit(bob, id, B, 'AC');
        await assert.rejects(contests.startVirtual(cat, id), { statusCode: 409 });
        await goTo(id, 61);
        await jobs.tick();
        await assert.rejects(contests.checkEntry(cat, { contestId: id, problemId: A }), { statusCode: 409 });
        await contests.startVirtual(cat, id);
        await assert.rejects(contests.startVirtual(cat, id), { statusCode: 409 });

        const virtualAt = minute => Participant.updateOne({ kind: 'virtual' }, { startedAt: new Date(Date.now() - minute * MINUTE) });
        await virtualAt(5);
        await submit(cat, id, A, 'AC');
        const early = await standings(id, cat, { virtual: true });
        assert.deepStrictEqual(short(early), [[1, 'cat', 100], [2, 'ann', 0], [2, 'bob', 0]]);
        assert.deepStrictEqual([early.me.isVirtual, early.rows[1].results], [true, {}], 'nothing about later');
        await virtualAt(45);
        assert.deepStrictEqual(short(await standings(id, cat, { virtual: true })), [[1, 'bob', 200], [2, 'cat', 100], [3, 'ann', 100]]);
        assert.deepStrictEqual(short(await standings(id, cat)), [[1, 'bob', 200], [2, 'ann', 100]]);
        await assert.rejects(contests.getStandings(ann, id, { ...PAGE, virtual: true }), { statusCode: 400 });

        await virtualAt(61);
        await assert.rejects(contests.checkEntry(cat, { contestId: id, problemId: A }), { statusCode: 409 });
        await contests.startVirtual(cat, id);
        assert.deepStrictEqual((await standings(id, cat, { virtual: true })).me.results, {}, 'a fresh start');
    });
});
