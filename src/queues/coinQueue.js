const { Queue } = require('bullmq');
const { COIN_JOB, COIN_QUEUE, coinJobSchema } = require('codedex-shared/contracts');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');

const defaultJobOptions = { attempts: 8, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: { count: 200 } };

/** To the auth service, which has the coins. */
const coinQueue = new Queue(COIN_QUEUE, { connection: redisConnection, defaultJobOptions });
/** @param jobs of { userId, reason }. The same reason counts only once */
const sendCoins = jobs => coinQueue.addBulk(jobs.map(job => ({ name: COIN_JOB, data: coinJobSchema.parse(job) })));

/** Accepted submissions that may have solved the daily problem. In a queue, because the problem service can be away. */
const DAILY_QUEUE = 'DailyQueue';
const dailyQueue = new Queue(DAILY_QUEUE, { connection: redisConnection, defaultJobOptions });

/** Never fails: the verdict matters more. */
async function queueDailyCheck({ id: submissionId, userId, problemId, createdAt }) {
    try {
        await dailyQueue.add('check', { userId, problemId, date: createdAt.toISOString().slice(0, 10) });
    } catch(error) {
        logger.error({ err: error, submissionId }, 'could not queue the check for the daily problem');
    }
}

module.exports = { coinQueue, DAILY_QUEUE, queueDailyCheck, sendCoins };
