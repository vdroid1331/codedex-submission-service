const { Worker } = require('bullmq');
const { EVALUATION_JOB, evaluationJobSchema } = require('codedex-shared/contracts');
const { withRequestId } = require('codedex-shared/server');

const logger = require('../config/logger');
const redisConnection = require('../config/redisConfig');

function evaluationWorker(queue, { submissionService, rejudgeService }) {
    const worker = new Worker(queue, async job => {
        if (job.name === EVALUATION_JOB) {
            const result = evaluationJobSchema.parse(job.data);
            await withRequestId(result.requestId, () => result.rejudgeId ? rejudgeService.complete(result) : submissionService.completeSubmission(result));
        }
    }, {
        connection: redisConnection
    });

    worker.on('failed', (job, error) => logger.error({ err: error, jobId: job?.id }, 'evaluation job failed'));
    // Without a listener, losing Redis for a moment would stop the service
    worker.on('error', error => logger.error({ err: error }, 'evaluation worker'));

    return worker;
}

module.exports = evaluationWorker;
