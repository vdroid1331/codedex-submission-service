const { rejudgeSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Done', ...rest });
const userOf = request => ({ ...request.user, ip: request.ip });

async function listSubmissions(request) {
    const { submissions, pagination } = await this.adminService.listSubmissions(request.query);
    return ok(submissions, { pagination });
}

async function getStats() {
    return ok(await this.adminService.getStats());
}

async function rejudgeOne(request, reply) {
    return reply.status(202).send(ok(await this.rejudgeService.rejudgeOne(userOf(request), request.params.id)));
}

async function countForRejudge(request) {
    return ok({ count: await this.rejudgeService.count(request.query) });
}

async function rejudgeMany(request, reply) {
    return reply.status(202).send(ok(await this.rejudgeService.rejudgeMany(userOf(request), parseBody(rejudgeSchema, request.body))));
}

async function listRejudges(request) {
    const { rejudges, pagination } = await this.rejudgeService.list(request.query);
    return ok(rejudges, { pagination });
}

async function listQueues() {
    const [queues, workers] = await Promise.all([this.queueService.list(), this.queueService.listWorkers()]);
    return ok({ queues, workers });
}

async function listFailed(request) {
    const { jobs, pagination } = await this.queueService.listFailed(request.params.name, request.query);
    return ok(jobs, { pagination });
}

async function pauseQueue(request) {
    await this.queueService.setPaused(userOf(request), request.params.name, true);
    return ok({});
}

async function resumeQueue(request) {
    await this.queueService.setPaused(userOf(request), request.params.name, false);
    return ok({});
}

async function retryJob(request) {
    await this.queueService.retry(userOf(request), request.params.name, request.params.jobId);
    return ok({});
}

async function retryAll(request, reply) {
    return reply.status(202).send(ok(await this.queueService.retryAll(userOf(request), request.params.name)));
}

module.exports = {
    countForRejudge, getStats, listFailed, listQueues, listRejudges, listSubmissions,
    pauseQueue, rejudgeMany, rejudgeOne, resumeQueue, retryAll, retryJob
};
