const AdminRepository = require('./adminRepository');
const SubmissionRepository = require('./submissionRepository');
const fastifyPlugin = require('fastify-plugin');
async function repopsitoryPlugin(fastify, options) {
    fastify.decorate('submissionRepository', new SubmissionRepository());
    fastify.decorate('adminRepository', new AdminRepository());
}

module.exports = fastifyPlugin(repopsitoryPlugin);