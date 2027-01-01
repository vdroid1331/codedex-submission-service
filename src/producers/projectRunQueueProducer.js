const { PROJECT_RUN_JOB, projectRunJobSchema } = require('codedex-shared/contracts');

const projectRunQueue = require('../queues/projectRunQueue');

const KEPT = { age: 600, count: 1000 }; // 10 minutes, long enough to read the result

/** Returns false if the user has one that isn't finished yet. */
async function addProjectRunJob(payload) {
    const job = await projectRunQueue.add(PROJECT_RUN_JOB, projectRunJobSchema.parse(payload), {
        jobId: payload.runId,
        deduplication: { id: payload.userId },
        attempts: 2,
        backoff: { type: 'fixed', delay: 500 },
        removeOnComplete: KEPT,
        removeOnFail: KEPT
    });
    return job.id === payload.runId;
}

async function getProjectRunJob(runId) {
    const job = await projectRunQueue.getJob(runId);
    return job ? { userId: job.data.userId, state: await job.getState(), result: job.returnvalue } : null;
}

module.exports = { addProjectRunJob, getProjectRunJob };
