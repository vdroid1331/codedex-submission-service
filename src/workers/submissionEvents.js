const { QueueEvents } = require('bullmq');
const { SUBMISSION_QUEUE } = require('codedex-shared/contracts');

const logger = require('../config/logger');
const { REDIS_HOST, REDIS_PORT } = require('../config/serverConfig');

/** Marks a submission as running when the evaluator takes its job. The id of a job is that of its submission. */
function watchSubmissions(submissionService) {
    const events = new QueueEvents(SUBMISSION_QUEUE, { connection: { host: REDIS_HOST, port: REDIS_PORT, maxRetriesPerRequest: null } });

    events.on('active', async ({ jobId }) => {
        if(!/^[0-9a-f]{24}$/.test(jobId)) return; // judged again: it keeps its verdict for now
        try {
            await submissionService.startSubmission(jobId);
        } catch(error) {
            // Only the status is missing: the verdict comes anyway
            logger.warn({ err: error, submissionId: jobId }, 'could not mark the submission as running');
        }
    });
    events.on('error', error => logger.error({ err: error }, 'submission events'));

    return events;
}

module.exports = watchSubmissions;
