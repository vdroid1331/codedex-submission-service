const { Worker } = require('bullmq');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');
const { REJUDGE_QUEUE } = require('../queues/rejudgeQueue');

function rejudgeWorker({ rejudgeService, queueService }) {
    const worker = new Worker(REJUDGE_QUEUE, async ({ name, data }) => {
        if(name === 'rejudge') await rejudgeService.run(data.rejudgeId);
        else if(name === 'retry-all') await queueService.retryAllNow(data);
    }, { connection: redisConnection });
    worker.on('failed', (job, error) => logger.error({ err: error, jobId: job?.id }, 'could not judge submissions again'));
    worker.on('error', error => logger.error({ err: error }, 'rejudge worker'));
    return worker;
}

module.exports = rejudgeWorker;
