const { requireServiceToken } = require('codedex-shared/server');

const { INTERNAL_API_KEY } = require('../config/serverConfig');
const { getProgress } = require('../controllers/historyController');

const checkToken = requireServiceToken(INTERNAL_API_KEY, 'submission');

/** Only for our other services. */
async function internalRoutes(fastify) {
    fastify.addHook('onRequest', (request, reply, done) => checkToken(request.raw, reply.raw, done));
    fastify.get('/users/:userId/progress', getProgress);
}

module.exports = internalRoutes;
