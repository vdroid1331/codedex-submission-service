const { adminContestRoutes, contestRoutes, ratingRoutes } = require('./contestRoutes');

async function v1Plugin(fastify, options) {
    fastify.register(require('./submissionRoutes'), {prefix: '/submissions'});
    fastify.register(require('./activityRoutes'), {prefix: '/activity'});
    fastify.register(require('./adminRoutes'), {prefix: '/admin'});
    fastify.register(require('./runRoutes'), {prefix: '/runs'});
    fastify.register(require('./interviewRoutes'), {prefix: '/interviews'});
    fastify.register(contestRoutes, {prefix: '/contests'});
    fastify.register(ratingRoutes, {prefix: '/ratings'});
    fastify.register(adminContestRoutes, {prefix: '/admin/contests'});
}

module.exports = v1Plugin