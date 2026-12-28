const { REQUEST_ID_HEADER } = require('codedex-shared/contracts');
const { checkHealth, toErrorResponse, withRequestId } = require('codedex-shared/server');
const fastifyPlugin = require('fastify-plugin');

const db = require('./config/dbConfig');
const logger = require('./config/logger');
const redisConnection = require('./config/redisConfig');

/** Request ids, logging, errors and /health. The same as the Express middleware in codedex-shared. */
async function plugins(fastify) {
    fastify.addHook('onRequest', (request, reply, done) => {
        reply.header(REQUEST_ID_HEADER, request.id);
        withRequestId(request.id, done);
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
