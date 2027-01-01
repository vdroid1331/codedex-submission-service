const stories = require('../../../controllers/storyController');
const pageSchema = require('../../../utils/pageSchema');

const ID = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const one = { schema: { params: { type: 'object', properties: { id: ID } } } };

/** Stories for interviews about behavior. Each user only has their own. */
async function storyRoutes(fastify) {
    fastify.addHook('onRequest', fastify.allow('submission:create'));

    fastify.get('/', { schema: { querystring: { type: 'object', properties: { problemId: ID, ...pageSchema } } } }, stories.list);
    fastify.post('/', stories.create);
    fastify.get('/:id', one, stories.get);
    fastify.put('/:id', one, stories.save);
    fastify.delete('/:id', one, stories.remove);
}

module.exports = storyRoutes;
