const { SUBMISSION_JOB, submissionJobSchema } = require('codedex-shared/contracts');

const evaluationQueue = require('../queues/evaluationQueue');
const submissionQueue = require('../queues/submissionQueue');

async function addSubmissionJob(payload) {
    await submissionQueue.add(SUBMISSION_JOB, submissionJobSchema.parse(payload), {
        jobId: payload.submissionId, // adding the same submission twice has no effect
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { count: 1000 }
    });
}

/** After everything that users are waiting for: jobs without a priority go first. */
const LOW_PRIORITY = 10;

/** For submissions that already have a verdict. */
async function addRejudgeJobs(payloads) {
    await submissionQueue.addBulk(payloads.map(payload => ({
        name: SUBMISSION_JOB,
        data: submissionJobSchema.parse(payload),
        opts: {
            jobId: `${payload.submissionId}-${payload.rejudgeId}`,
            priority: LOW_PRIORITY,
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
            removeOnComplete: { count: 1000 }
        }
    })));
}

// Anything else means that the job is over, or that there is none
const WAITING = ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'];

/**
 * Checks on the jobs of a submission that still has no verdict. Returns true if they are gone and
 * it has to be queued again, or false if it is on its way.
 */
async function retryLostJob(submissionId) {
    if(WAITING.includes(await submissionQueue.getJobState(submissionId))) return false;

    // The verdict may be there, but could not be saved
    const evaluation = await evaluationQueue.getJob(submissionId);
    const state = evaluation && await evaluation.getState();
    if(WAITING.includes(state)) return false;
    if(state === 'failed') {
        await evaluation.retry();
        return false;
    }

    // BullMQ ignores a new job with the id of an old one
    await evaluation?.remove();
    const job = await submissionQueue.getJob(submissionId);
    await job?.remove();
    return true;
}

module.exports = { addRejudgeJobs, addSubmissionJob, retryLostJob };
