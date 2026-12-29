const { EVALUATION_QUEUE, RUN_QUEUE, SUBMISSION_QUEUE, VALIDATION_QUEUE } = require('codedex-shared/contracts');
const { createAuditor, createSettingsReader } = require('codedex-shared/server');
const fastifyPlugin = require('fastify-plugin');

const { fetchProblemDetails } = require('../apis/problemAdminApi');
const { sendToUser } = require('../apis/socketApi');
const logger = require('../config/logger');
const redis = require('../config/redisConfig');
const { AUTH_SERVICE_URL, INTERNAL_API_KEY } = require('../config/serverConfig');
const { addRunJob, getRunJob } = require('../producers/runQueueProducer');
const { addRejudgeJobs, addSubmissionJob, retryLostJob } = require('../producers/submissionQueueProducer');
const evaluationQueue = require('../queues/evaluationQueue');
const { queueRejudge, queueRetryAll, REJUDGE_QUEUE, rejudgeQueue } = require('../queues/rejudgeQueue');
const runQueue = require('../queues/runQueue');
const submissionQueue = require('../queues/submissionQueue');
const validationQueue = require('../queues/validationQueue');
const AdminService = require('./adminService');
const HistoryService = require('./historyService');
const QueueService = require('./queueService');
const RejudgeService = require('./rejudgeService');
const RunService = require('./runService');
const SubmissionService = require('./submissionService');

async function servicePlugin(fastify, options) {
    const { submissionRepository, adminRepository } = fastify;
    const readSettings = createSettingsReader(redis);
    const audit = createAuditor({ url: AUTH_SERVICE_URL, key: INTERNAL_API_KEY, logger });

    fastify.decorate('submissionService', new SubmissionService({
        submissionRepository,
        fetchProblemDetails,
        addSubmissionJob,
        retryLostJob,
        sendToUser,
        readSettings
    }));
    fastify.decorate('historyService', new HistoryService({ submissionRepository }));
    fastify.decorate('runService', new RunService({ fetchProblemDetails, addRunJob, getRunJob, readSettings }));

    const rejudgeService = new RejudgeService({ adminRepository, fetchProblemDetails, addSubmissionJobs: addRejudgeJobs, queueRejudge, audit });
    const queueService = new QueueService({
        queues: {
            [SUBMISSION_QUEUE]: submissionQueue,
            [RUN_QUEUE]: runQueue,
            [EVALUATION_QUEUE]: evaluationQueue,
            [VALIDATION_QUEUE]: validationQueue,
            [REJUDGE_QUEUE]: rejudgeQueue
        },
        redis, rejudgeService, queueRetryAll, audit
    });
    fastify.decorate('rejudgeService', rejudgeService);
    fastify.decorate('queueService', queueService);
    fastify.decorate('adminService', new AdminService({ adminRepository, countWaiting: () => queueService.countWaiting() }));
}

module.exports = fastifyPlugin(servicePlugin);
