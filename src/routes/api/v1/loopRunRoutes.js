const loopRuns = require('../../../controllers/loopRunController');
const pageSchema = require('../../../utils/pageSchema');

const id = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const one = { schema: { params: { type: 'object', properties: { id } } } };
/** `index` starts at 0. */
const oneRound = { schema: { params: { type: 'object', properties: { id, index: { type: 'integer', minimum: 0, maximum: 100 } } } } };

/** Each user only has their own. */
async function loopRunRoutes(fastify) {
    fastify.addHook('onRequest', fastify.allow('submission:create'));

    fastify.get('/', { schema: { querystring: { type: 'object', properties: pageSchema } } }, loopRuns.list);
    fastify.post('/', loopRuns.start);
    fastify.get('/allowance', loopRuns.getAllowance);
    fastify.get('/:id', one, loopRuns.get);
    fastify.post('/:id/end', one, loopRuns.end);
    fastify.post('/:id/rounds/:index/start', oneRound, loopRuns.startRound);
    fastify.post('/:id/rounds/:index/skip', oneRound, loopRuns.skipRound);
}

module.exports = loopRunRoutes;
