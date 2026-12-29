const { requireServiceToken } = require('codedex-shared/server');

const { INTERNAL_API_KEY } = require('../config/serverConfig');
const { checkHelp } = require('../controllers/helpController');
const { getProgress } = require('../controllers/historyController');

const checkToken = requireServiceToken(INTERNAL_API_KEY, 'submission');

const id = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const helpQuery = { type: 'object', properties: { submissionId: id, problemId: id }, oneOf: [{ required: ['submissionId'] }, { required: ['problemId'] }] };

/** Only for our other services. */
async function internalRoutes(fastify) {
    fastify.addHook('onRequest', (request, reply, done) => checkToken(request.raw, reply.raw, done));
    fastify.get('/users/:userId/progress', getProgress);
    fastify.get('/users/:userId/help', { schema: { querystring: helpQuery } }, checkHelp);
}

module.exports = internalRoutes;
