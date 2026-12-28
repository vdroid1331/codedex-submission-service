const fastifyPlugin = require('fastify-plugin');

const { fetchProblemDetails } = require('../apis/problemAdminApi');
const { sendToUser } = require('../apis/socketApi');
const addSubmissionJob = require('../producers/submissionQueueProducer');
const SubmissionService = require('./submissionService');

async function servicePlugin(fastify, options) {
    fastify.decorate('submissionService', new SubmissionService({
        submissionRepository: fastify.submissionRepository,
        fetchProblemDetails,
        addSubmissionJob,
        sendToUser
    }));
}

module.exports = fastifyPlugin(servicePlugin);
