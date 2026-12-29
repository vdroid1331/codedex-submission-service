const { LANGUAGES, SUBMISSION_STATUSES, VERDICTS } = require('codedex-shared/contracts');

const controller = require('../../../controllers/adminController');
const pageSchema = require('../../../utils/pageSchema');

const ID = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const DATE = { type: 'string', format: 'date-time' };
const query = (properties, required = []) => ({ querystring: { type: 'object', properties, required } });

const listSchema = query({
    userId: { type: 'string', maxLength: 100 }, problemId: ID, status: { type: 'string', enum: SUBMISSION_STATUSES },
    language: { type: 'string', enum: LANGUAGES }, from: DATE, to: DATE, ...pageSchema
});
const countSchema = query({ problemId: ID, status: { type: 'string', enum: VERDICTS }, language: { type: 'string', enum: LANGUAGES } }, ['problemId']);

/** For the admin panel. */
async function adminRoutes(fastify) {
    const read = fastify.allow('submission:read:any');
    const rejudge = fastify.allow('submission:rejudge');
    const manage = fastify.allow('queue:manage');

    // Before a query is checked, so that nobody learns more than they should from its errors
    fastify.get('/submissions', { schema: listSchema, onRequest: read }, controller.listSubmissions);
    fastify.post('/submissions/:id/rejudge', { schema: { params: { type: 'object', properties: { id: ID } } }, onRequest: rejudge }, controller.rejudgeOne);

    fastify.get('/rejudges', { schema: query(pageSchema), onRequest: rejudge }, controller.listRejudges);
    fastify.get('/rejudges/count', { schema: countSchema, onRequest: rejudge }, controller.countForRejudge);
    fastify.post('/rejudges', { onRequest: rejudge }, controller.rejudgeMany);

    fastify.get('/stats', { onRequest: manage }, controller.getStats);
    fastify.get('/queues', { onRequest: manage }, controller.listQueues);
    fastify.get('/queues/:name/failed', { schema: query(pageSchema), onRequest: manage }, controller.listFailed);
    fastify.post('/queues/:name/pause', { onRequest: manage }, controller.pauseQueue);
    fastify.post('/queues/:name/resume', { onRequest: manage }, controller.resumeQueue);
    fastify.post('/queues/:name/retry', { onRequest: manage }, controller.retryAll);
    fastify.post('/queues/:name/jobs/:jobId/retry', { onRequest: manage }, controller.retryJob);
}

module.exports = adminRoutes;
