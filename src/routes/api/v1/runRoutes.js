const { createRun, getRun } = require("../../../controllers/runController");

const getRunSchema = {
    params: {
        type: 'object',
        properties: { id: { type: 'string', pattern: '^[0-9a-f-]{36}$' } }
    }
};

async function runRoutes(fastify, options) {
    fastify.post('/', { preHandler: fastify.allow('submission:create') }, createRun);
    fastify.get('/:id', { schema: getRunSchema, preHandler: fastify.allow('submission:read:own') }, getRun);
}

module.exports = runRoutes;
