const { createSubmission, getSubmission } = require("../../../controllers/submissionController");

const getSubmissionSchema = {
    params: {
        type: 'object',
        properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } }
    }
};

async function submissionRoutes(fastify, options) {
    fastify.post('/', { preHandler: fastify.allow('submission:create') }, createSubmission);
    fastify.get('/:id', { schema: getSubmissionSchema, preHandler: fastify.allow('submission:read:own') }, getSubmission);
}

module.exports = submissionRoutes;
