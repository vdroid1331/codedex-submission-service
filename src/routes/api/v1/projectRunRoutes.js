const { createProjectRunSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const schema = { params: { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f-]{36}$' } } } };
const toAnswer = (data, message) => ({ success: true, message, error: {}, data });

async function projectRunRoutes(fastify) {
    fastify.post('/', { preHandler: fastify.allow('submission:create') }, async (req, res) =>
        res.status(202).send(toAnswer(await fastify.projectRunService.add(req.user, parseBody(createProjectRunSchema, req.body)), 'Queued the run')));
    fastify.get('/:id', { schema, preHandler: fastify.allow('submission:read:own') }, async req =>
        toAnswer(await fastify.projectRunService.getFor(req.user, req.params.id), 'Fetched the run'));
}

module.exports = projectRunRoutes;
