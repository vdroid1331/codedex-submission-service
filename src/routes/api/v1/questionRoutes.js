const { assessments, attempts } = require('../../../controllers/questionController');
const pageSchema = require('../../../utils/pageSchema');

const ID = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const one = { schema: { params: { type: 'object', properties: { id: ID } } } };
const query = properties => ({ schema: { querystring: { type: 'object', properties: { ...properties, ...pageSchema } } } });

/** Answers to questions without code. Each user only has their own. */
async function attemptRoutes(fastify) {
    fastify.addHook('onRequest', fastify.allow('submission:create'));

    fastify.get('/', query({ problemId: ID }), attempts.list);
    fastify.post('/', attempts.create);
    fastify.get('/:id', one, attempts.get);
    fastify.post('/:id/reveal', one, attempts.reveal);
    fastify.put('/:id/checklist', one, attempts.saveChecklist);
}

/** Timed tests. */
async function assessmentRoutes(fastify) {
    fastify.addHook('onRequest', fastify.allow('submission:create'));

    fastify.get('/', query({}), assessments.list);
    fastify.post('/', assessments.start);
    fastify.get('/running', assessments.getRunning);
    fastify.get('/:id', one, assessments.get);
    fastify.put('/:id/answers', one, assessments.saveAnswer);
    fastify.post('/:id/end', one, assessments.end);
}

module.exports = { assessmentRoutes, attemptRoutes };
