// Needs a MongoDB and Redis that may be emptied: see README.md
const { hasDatabases } = require('../testEnv');

const test = require('node:test');
const assert = require('node:assert');

const { MAX_STORIES, saveStorySchema } = require('codedex-shared/contracts');

test('stories', { skip: !hasDatabases && 'set TEST_DB_URL and TEST_REDIS_PORT' }, async t => {
    const mongoose = require('mongoose');

    const Story = require('../models/storyModel');
    const StoryRepository = require('../repositories/storyRepository');
    const HelpService = require('./helpService');
    const StoryService = require('./storyService');

    const [A, B] = ['a', 'b'].map(letter => letter.repeat(24));
    const [ANN, BOB] = [{ id: 'ann' }, { id: 'bob' }];
    const PAGE = { page: 1, limit: 20 };
    const storyRepository = new StoryRepository();
    const service = new StoryService({ storyRepository });
    const create = (title, rest) => service.create(ANN, saveStorySchema.parse({ title, ...rest }));

    let running, attempt, shown;
    const help = new HelpService({
        storyRepository, attemptRepository: { get: async userId => userId === 'ann' ? attempt : null }, interviewRepository: { getRunning: async () => running },
        showQuestions: async asked => (shown = asked, [{ review: { explanation: 'The model' } }])
    });

    t.before(() => mongoose.connect(process.env.ATLAS_DB_URL, { dbName: 'codedex_stories_test' }));
    t.beforeEach(async () => {
        running = null;
        await mongoose.connection.dropDatabase();
        await Story.syncIndexes();
    });
    t.after(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    await t.test('are written, changed and deleted', async () => {
        const { id } = await create('The late release', { task: 'x'.repeat(200), problemIds: [A] });
        const [summary] = (await service.list(ANN, PAGE)).stories;
        assert.deepStrictEqual([summary.title, summary.preview.length, summary.missing], ['The late release', 161, ['situation', 'action', 'result', 'learned']]);

        const saved = await service.save(ANN, id, saveStorySchema.parse({ title: 'Late', situation: 'We were late.' }));
        assert.deepStrictEqual([saved.title, saved.situation, saved.task, saved.problemIds], ['Late', 'We were late.', '', []]);
        assert.deepStrictEqual(await service.get(ANN, id), saved);
        await service.delete(ANN, id);
        await assert.rejects(service.get(ANN, id), { statusCode: 404 });
    });

    await t.test('are only there for their owner', async () => {
        const { id } = await create('Mine');
        const story = saveStorySchema.parse({ title: 'Theirs' });
        for(const act of [() => service.get(BOB, id), () => service.save(BOB, id, story), () => service.delete(BOB, id), () => help.getStory('bob', id)]) {
            await assert.rejects(act, { statusCode: 404 });
        }
        assert.deepStrictEqual((await service.list(BOB, PAGE)).stories, []);
        assert.strictEqual((await service.get(ANN, id)).title, 'Mine');
    });

    await t.test('come in pages, the last one changed first, and by question', async () => {
        const first = await create('1', { problemIds: [A, B] });
        for(const title of ['2', '3']) await create(title, { problemIds: [B] });
        await service.save(ANN, first.id, saveStorySchema.parse({ title: '1 again', problemIds: [A, B] }));
        const { stories, pagination } = await service.list(ANN, { page: 1, limit: 2 });
        assert.deepStrictEqual([stories.map(({ title }) => title), pagination], [['1 again', '3'], { page: 1, limit: 2, total: 3, totalPages: 2 }]);
        assert.deepStrictEqual((await service.list(ANN, { ...PAGE, problemId: A })).stories.map(({ title }) => title), ['1 again']);
    });

    await t.test('there is a limit', async () => {
        await Story.insertMany(Array.from({ length: MAX_STORIES }, (_, i) => ({ userId: 'ann', title: `${i}` })));
        await assert.rejects(create('One more'), { statusCode: 409 });
    });

    await t.test('the AI gets one only if its owner may have help now', async () => {
        const { id } = await create('Late', { situation: 'We were late.', result: 'They waited.' });
        assert.deepStrictEqual(await help.getStory('ann', id), { title: 'Late', text: 'Situation: We were late.\n\nResult: They waited.' });
        await assert.rejects(help.getStory('ann', (await create('Empty')).id), { statusCode: 409 });
        running = { _id: A };
        await assert.rejects(help.getStory('ann', id), { statusCode: 409 });
    });

    await t.test('the AI gets a written answer with the model answer', async () => {
        attempt = { problemId: A, day: '2027-01-01', answer: { type: 'written', text: 'Because' }, checklist: [{ text: 'one', isTicked: true }] };
        assert.deepStrictEqual(await help.getAnswer('ann', B), { problemId: A, text: 'Because', model: 'The model', checklist: ['one'] });
        assert.deepStrictEqual(shown, { userId: 'ann', ids: [A], hasReview: true, day: '2027-01-01' });
        await assert.rejects(help.getAnswer('bob', B), { statusCode: 404 });
        running = { _id: A };
        await assert.rejects(help.getAnswer('ann', B), { statusCode: 409 });
        running = null;
        attempt.answer = { type: 'number', value: 4 };
        await assert.rejects(help.getAnswer('ann', B), { statusCode: 409 });
    });
});
