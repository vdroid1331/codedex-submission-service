const { RUN_JOB, runJobSchema } = require('codedex-shared/contracts');

const runQueue = require('../queues/runQueue');

const KEPT = { age: 600, count: 1000 }; // 10 minutes, long enough to read the result

async function addRunJob(payload) {
    await runQueue.add(RUN_JOB, runJobSchema.parse(payload), {
        jobId: payload.runId,
        attempts: 2,
        backoff: { type: 'fixed', delay: 500 },
        removeOnComplete: KEPT,
        removeOnFail: KEPT
    });
}

/** Returns the state and the user of a run and, once it is completed, its result. Returns null if there is no such run. */
async function getRunJob(runId) {
    const job = await runQueue.getJob(runId);
    return job ? { userId: job.data.userId, state: await job.getState(), result: job.returnvalue } : null;
}

module.exports = { addRunJob, getRunJob };
