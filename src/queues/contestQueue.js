const { Queue } = require('bullmq');

const redisConnection = require('../config/redisConfig');

/** What happens after a contest. */
const CONTEST_QUEUE = 'ContestQueue';
const TICK_MS = 5000;
const queue = new Queue(CONTEST_QUEUE, {
    connection: redisConnection,
    defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: { count: 100 } }
});

/** One job at a time, also with several instances. The schedule is in Redis, so only one of them looks. */
async function scheduleContests() {
    await queue.setGlobalConcurrency(1);
    // Without another attempt: the next one comes soon anyway
    await queue.upsertJobScheduler('tick', { every: TICK_MS }, { name: 'tick', opts: { attempts: 1, removeOnComplete: true, removeOnFail: { count: 10 } } });
}

module.exports = {
    CONTEST_QUEUE,
    contestQueue: queue,
    scheduleContests,
    // With the contest in the id, so that a second one has no effect
    queueCompare: contestId => queue.add('compare', { contestId }, { jobId: `compare-${contestId}` }),
    queueRatings: contestId => queue.add('rate', { contestId }, { jobId: `rate-${contestId}` })
};
