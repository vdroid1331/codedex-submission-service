const { Queue, Worker } = require('bullmq');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');

const RECOVERY_QUEUE = 'RecoveryQueue';
const INTERVAL_MS = 60 * 1000;

/** Looks for stuck submissions every minute. The schedule is in Redis, so with several instances only one of them looks. */
async function recoveryWorker(submissionService) {
    const worker = new Worker(RECOVERY_QUEUE, () => submissionService.recoverStuck(), { connection: redisConnection });
    worker.on('failed', (job, error) => logger.error({ err: error }, 'could not look for stuck submissions'));
    worker.on('error', error => logger.error({ err: error }, 'recovery worker'));

    const queue = new Queue(RECOVERY_QUEUE, { connection: redisConnection });
    await queue.upsertJobScheduler('recover-stuck', { every: INTERVAL_MS }, {
        opts: { removeOnComplete: true, removeOnFail: { count: 10 } }
    });
    return worker;
}

module.exports = recoveryWorker;
