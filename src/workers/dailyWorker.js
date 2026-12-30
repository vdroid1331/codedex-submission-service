const { Worker } = require('bullmq');

const { fetchDailyProblem } = require('../apis/problemAdminApi');
const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');
const { DAILY_QUEUE, sendCoins } = require('../queues/coinQueue');

/** Gives coins for the daily problem, if it was solved on its day. */
function dailyWorker() {
    const worker = new Worker(DAILY_QUEUE, async ({ data: { userId, problemId, date } }) => {
        if(await fetchDailyProblem(date) === problemId) await sendCoins([{ userId, reason: { kind: 'daily', date } }]);
    }, { connection: redisConnection, concurrency: 5 });
    worker.on('failed', (job, error) => logger.error({ err: error, jobId: job?.id }, 'daily check failed'));
    worker.on('error', error => logger.error({ err: error }, 'daily worker'));
    return worker;
}

module.exports = dailyWorker;
