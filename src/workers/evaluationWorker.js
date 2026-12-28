const { Worker } = require('bullmq');
const redisConnection = require('../config/redisConfig');

function evaluationWorker(queue, submissionService) {
    const worker = new Worker(queue, async job => {
        if (job.name === 'EvaluationJob') {
            await submissionService.completeSubmission(job.data);
        }
    }, {
        connection: redisConnection
    });

    worker.on('failed', (job, error) => console.log(`Evaluation job ${job?.id} failed`, error));

    return worker;
}

module.exports = evaluationWorker;
