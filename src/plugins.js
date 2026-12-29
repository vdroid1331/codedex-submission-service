const { REQUEST_ID_HEADER } = require('codedex-shared/contracts');
const { checkHealth, checkPermissions, createAuthenticator, toErrorResponse, withRequestId } = require('codedex-shared/server');
const fastifyPlugin = require('fastify-plugin');

const db = require('./config/dbConfig');
const logger = require('./config/logger');
const redisConnection = require('./config/redisConfig');
const { AUTH_SERVICE_URL } = require('./config/serverConfig');

/** Request ids, logging, errors and /health. The same as the Express middleware in codedex-shared. */
async function plugins(fastify) {
    fastify.addHook('onRequest', (request, reply, done) => {
        reply.header(REQUEST_ID_HEADER, request.id);
        withRequestId(request.id, done);
    });

    const authenticate = createAuthenticator({ keys: `${AUTH_SERVICE_URL}/.well-known/jwks.json`, redis: redisConnection });
    fastify.decorateRequest('user', null);
    /** A hook that only lets users with all of these permissions through, and sets `request.user`. */
    fastify.decorate('allow', (...permissions) => async request => {
        request.user = await authenticate(request.headers.authorization);
        checkPermissions(request.user, ...permissions);
    });

    /** A hook for what guests can see too: sets `request.user` if there is a token, which then has to be valid. */
    fastify.decorate('allowGuests', async request => {
        request.user = request.headers.authorization ? await authenticate(request.headers.authorization) : undefined;
    });

    fastify.addHook('onResponse', async (request, reply) => {
        const path = request.url.split('?')[0];
        if(path === '/health') return; // asked for every few seconds
        logger.info({ method: request.method, path, status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, 'request');
    });

    fastify.setErrorHandler((error, request, reply) => {
        const { statusCode, body, unexpected } = toErrorResponse(error);
        if(unexpected) logger.error({ err: error }, 'request failed');
        return reply.status(statusCode).send(body);
    });

    fastify.get('/health', async (request, reply) => {
        const { statusCode, body } = await checkHealth({ mongo: db.ping, redis: () => redisConnection.ping() });
        return reply.status(statusCode).send(body);
    });
}

module.exports = fastifyPlugin(plugins);
