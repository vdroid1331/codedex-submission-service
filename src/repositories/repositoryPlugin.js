const AdminRepository = require('./adminRepository');
const AssessmentRepository = require('./assessmentRepository');
const AttemptRepository = require('./attemptRepository');
const ContestRepository = require('./contestRepository');
const InterviewRepository = require('./interviewRepository');
const LoopRunRepository = require('./loopRunRepository');
const StoryRepository = require('./storyRepository');
const SubmissionRepository = require('./submissionRepository');
const fastifyPlugin = require('fastify-plugin');
async function repopsitoryPlugin(fastify, options) {
    fastify.decorate('submissionRepository', new SubmissionRepository());
    fastify.decorate('contestRepository', new ContestRepository());
    fastify.decorate('interviewRepository', new InterviewRepository());
    fastify.decorate('attemptRepository', new AttemptRepository());
    fastify.decorate('assessmentRepository', new AssessmentRepository());
    fastify.decorate('loopRunRepository', new LoopRunRepository());
    fastify.decorate('storyRepository', new StoryRepository());
    fastify.decorate('adminRepository', new AdminRepository());
}

module.exports = fastifyPlugin(repopsitoryPlugin);