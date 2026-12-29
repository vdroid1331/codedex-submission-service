const { Queue } = require('bullmq');
const { MAX_RECIPIENTS, NOTIFICATION_JOB, NOTIFICATION_QUEUE, notificationJobSchema } = require('codedex-shared/contracts');
const { randomUUID } = require('crypto');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');

const queue = new Queue(NOTIFICATION_QUEUE, {
    connection: redisConnection,
    defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: { count: 200 } }
});

/**
 * Tells users something, through the auth service.
 * @param events of { userIds, content }, and a `key` if the same event can be sent again: nobody is told twice
 */
async function sendNotifications(events) {
    const jobs = events.flatMap(({ key = randomUUID(), userIds, content }) => {
        const parts = [];
        for(let i = 0; i < userIds.length; i += MAX_RECIPIENTS) parts.push({ key, userIds: userIds.slice(i, i + MAX_RECIPIENTS), content });
        return parts;
    });
    if(jobs.length > 0) await queue.addBulk(jobs.map(job => ({ name: NOTIFICATION_JOB, data: notificationJobSchema.parse(job) })));
}

/** For requests. Never fails and need not be waited for: what it is about has already happened. */
async function notify(userIds, content) {
    try {
        await sendNotifications([{ userIds: await userIds, content }]);
    } catch(error) {
        logger.error({ err: error, kind: content.kind }, 'could not send a notification');
    }
}

module.exports = { notificationQueue: queue, notify, sendNotifications };
