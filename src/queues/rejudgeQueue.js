const { Queue } = require('bullmq');

const redisConnection = require('../config/redisConfig');

/** Work of the admin panel that can take a while. The submissions themselves go into SubmissionQueue. */
const REJUDGE_QUEUE = 'RejudgeQueue';
const queue = new Queue(REJUDGE_QUEUE, {
    connection: redisConnection,
    defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: { count: 100 }, removeOnFail: { count: 100 } }
});

module.exports = {
    REJUDGE_QUEUE,
    rejudgeQueue: queue,
    queueRejudge: rejudgeId => queue.add('rejudge', { rejudgeId }, { jobId: rejudgeId }),
    queueRetryAll: data => queue.add('retry-all', data)
};
