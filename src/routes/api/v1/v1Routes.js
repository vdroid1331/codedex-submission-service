async function v1Plugin(fastify, options) {
    fastify.register(require('./submissionRoutes'), {prefix: '/submissions'});
    fastify.register(require('./activityRoutes'), {prefix: '/activity'});
    fastify.register(require('./adminRoutes'), {prefix: '/admin'});
    fastify.register(require('./runRoutes'), {prefix: '/runs'});
}

module.exports = v1Plugin