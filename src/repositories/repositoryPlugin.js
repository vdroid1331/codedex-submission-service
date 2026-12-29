const AdminRepository = require('./adminRepository');
const ContestRepository = require('./contestRepository');
const InterviewRepository = require('./interviewRepository');
const SubmissionRepository = require('./submissionRepository');
const fastifyPlugin = require('fastify-plugin');
async function repopsitoryPlugin(fastify, options) {
    fastify.decorate('submissionRepository', new SubmissionRepository());
    fastify.decorate('contestRepository', new ContestRepository());
    fastify.decorate('interviewRepository', new InterviewRepository());
    fastify.decorate('adminRepository', new AdminRepository());
}

module.exports = fastifyPlugin(repopsitoryPlugin);