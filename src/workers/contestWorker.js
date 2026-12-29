const { Worker } = require('bullmq');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');
const { CONTEST_QUEUE, scheduleContests } = require('../queues/contestQueue');

async function contestWorker({ contestJobs }) {
    const worker = new Worker(CONTEST_QUEUE, async ({ name, data }) => {
        if(name === 'tick') await contestJobs.tick();
        else if(name === 'compare') await contestJobs.compare(data.contestId);
        else if(name === 'rate') await contestJobs.rate(data.contestId);
    }, { connection: redisConnection });
    worker.on('failed', (job, error) => logger.error({ err: error, jobId: job?.id }, 'contest job failed'));
    worker.on('error', error => logger.error({ err: error }, 'contest worker'));
    await scheduleContests();
    return worker;
}

module.exports = contestWorker;
