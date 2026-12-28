const fastifyPlugin = require('fastify-plugin');

const { fetchProblemDetails } = require('../apis/problemAdminApi');
const { sendToUser } = require('../apis/socketApi');
const { addRunJob, getRunJob } = require('../producers/runQueueProducer');
const { addSubmissionJob, retryLostJob } = require('../producers/submissionQueueProducer');
const HistoryService = require('./historyService');
const RunService = require('./runService');
const SubmissionService = require('./submissionService');

async function servicePlugin(fastify, options) {
    fastify.decorate('submissionService', new SubmissionService({
        submissionRepository: fastify.submissionRepository,
        fetchProblemDetails,
        addSubmissionJob,
        retryLostJob,
        sendToUser
    }));
    fastify.decorate('historyService', new HistoryService({ submissionRepository: fastify.submissionRepository }));
    fastify.decorate('runService', new RunService({ fetchProblemDetails, addRunJob, getRunJob }));
}

module.exports = fastifyPlugin(servicePlugin);
