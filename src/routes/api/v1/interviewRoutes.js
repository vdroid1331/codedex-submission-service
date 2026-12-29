const interviews = require('../../../controllers/interviewController');
const pageSchema = require('../../../utils/pageSchema');

const one = { schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } } } } };

/** Each user only has their own. */
async function interviewRoutes(fastify) {
    fastify.addHook('onRequest', fastify.allow('submission:create'));

    fastify.get('/', { schema: { querystring: { type: 'object', properties: pageSchema } } }, interviews.list);
    fastify.post('/', interviews.start);
    fastify.get('/allowance', interviews.getAllowance);
    fastify.get('/:id', one, interviews.get);
    fastify.post('/:id/end', one, interviews.end);
}

module.exports = interviewRoutes;
