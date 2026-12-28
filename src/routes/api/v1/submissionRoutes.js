const { createSubmission, getSubmission } = require("../../../controllers/submissionController");
const { LANGUAGES } = require("../../../utils/constants");

const createSubmissionSchema = {
    body: {
        type: 'object',
        required: ['userId', 'problemId', 'code', 'language'],
        additionalProperties: false,
        properties: {
            userId: { type: 'string', minLength: 1, maxLength: 100 },
            problemId: { type: 'string', minLength: 1, maxLength: 100 },
            code: { type: 'string', minLength: 1, maxLength: 65536 },
            language: { type: 'string', enum: LANGUAGES }
        }
    }
};

const getSubmissionSchema = {
    params: {
        type: 'object',
        properties: { id: { type: 'string', pattern: '^[0-9a-f]{24}$' } }
    }
};

async function submissionRoutes(fastify, options) {
    fastify.post('/', { schema: createSubmissionSchema }, createSubmission);
    fastify.get('/:id', { schema: getSubmissionSchema }, getSubmission);
}

module.exports = submissionRoutes;
