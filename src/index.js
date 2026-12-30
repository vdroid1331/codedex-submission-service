const { EVALUATION_QUEUE } = require('codedex-shared/contracts');
const { toRequestId } = require('codedex-shared/server');
const Fastify = require('fastify');

const app = require('./app');
const db = require('./config/dbConfig');
const logger = require('./config/logger');
const { PORT, TRUST_PROXY } = require('./config/serverConfig');
const contestWorker = require('./workers/contestWorker');
const dailyWorker = require('./workers/dailyWorker');
const evaluationWorker = require('./workers/evaluationWorker');
const recoveryWorker = require('./workers/recoveryWorker');
const rejudgeWorker = require('./workers/rejudgeWorker');
const watchSubmissions = require('./workers/submissionEvents');

async function start() {
    const fastify = Fastify({ trustProxy: TRUST_PROXY, genReqId: request => toRequestId(request.headers['x-request-id']) });
    await fastify.register(app);
    await db.connect();
    // Every interface: in a container, localhost can't be reached from outside
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    evaluationWorker(EVALUATION_QUEUE, fastify);
    rejudgeWorker(fastify);
    dailyWorker();
    watchSubmissions(fastify.submissionService);
    await contestWorker(fastify);
    await recoveryWorker(fastify.submissionService);
    logger.info(`Listening on port ${PORT}`);
}

start().catch(error => {
    logger.error({ err: error }, 'Could not start');
    process.exit(1);
});
