const { LANGUAGES, SUBMISSION_STATUSES } = require("codedex-shared/contracts");

const { getRanking, listSubmissions } = require("../../../controllers/historyController");
const { createSubmission, getSubmission } = require("../../../controllers/submissionController");

const getSubmissionSchema = {
    params: {
        type: 'object',
        properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } }
    }
};

const pageSchema = require("../../../utils/pageSchema");

const listSubmissionsSchema = {
    querystring: {
        type: 'object',
        properties: {
            problemId: { type: 'string', maxLength: 100 },
            status: { type: 'string', enum: SUBMISSION_STATUSES },
            language: { type: 'string', enum: LANGUAGES },
            ...pageSchema
        }
    }
};

async function submissionRoutes(fastify, options) {
    fastify.post('/', { preHandler: fastify.allow('submission:create') }, createSubmission);
    fastify.get('/', { schema: listSubmissionsSchema, preHandler: fastify.allow('submission:read:own') }, listSubmissions);
    fastify.get('/:id', { schema: getSubmissionSchema, preHandler: fastify.allow('submission:read:own') }, getSubmission);
    fastify.get('/:id/ranking', { schema: getSubmissionSchema, preHandler: fastify.allow('submission:read:own') }, getRanking);
}

module.exports = submissionRoutes;
