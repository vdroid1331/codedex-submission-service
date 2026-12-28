const { SUBMISSION_JOB, submissionJobSchema } = require('codedex-shared/contracts');

const submissionQueue = require('../queues/submissionQueue');

module.exports = async function(payload) {
    await submissionQueue.add(SUBMISSION_JOB, submissionJobSchema.parse(payload), {
        jobId: payload.submissionId, // adding the same submission twice has no effect
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { count: 1000 }
    });
}
