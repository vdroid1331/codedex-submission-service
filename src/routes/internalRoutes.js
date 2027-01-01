const { requireServiceToken } = require('codedex-shared/server');

const { INTERNAL_API_KEY } = require('../config/serverConfig');
const { admin } = require('../controllers/contestController');
const { checkHelp, getAnswer, getInterview, getStory } = require('../controllers/helpController');
const { getProgress } = require('../controllers/historyController');

const checkToken = requireServiceToken(INTERNAL_API_KEY, 'submission');

const id = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const helpQuery = { type: 'object', properties: { submissionId: id, problemId: id }, oneOf: [{ required: ['submissionId'] }, { required: ['problemId'] }] };

const one = { schema: { params: { type: 'object', properties: { id } } } };
const matchParams = { type: 'object', properties: { id, matchId: id } };

/** Only for our other services. */
async function internalRoutes(fastify) {
    fastify.addHook('onRequest', (request, reply, done) => checkToken(request.raw, reply.raw, done));
    fastify.get('/users/:userId/progress', getProgress);
    fastify.get('/users/:userId/help', { schema: { querystring: helpQuery } }, checkHelp);
    fastify.get('/users/:userId/interviews/:id', {
        schema: { params: { type: 'object', properties: { id } }, querystring: { type: 'object', properties: { problemId: id } } }
    }, getInterview);
    fastify.get('/users/:userId/attempts/:id', one, getAnswer);
    fastify.get('/users/:userId/stories/:id', one, getStory);
    fastify.get('/contests/:id/matches/:matchId', { schema: { params: matchParams } }, admin.getMatchSource);
}

module.exports = internalRoutes;
