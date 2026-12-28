const submissionQueue =  require("../queues/submissionQueue");

module.exports = async function(payload) {
    await submissionQueue.add("SubmissionJob", payload, {
        jobId: payload.submissionId, // adding the same submission twice has no effect
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { count: 1000 }
    });
}
