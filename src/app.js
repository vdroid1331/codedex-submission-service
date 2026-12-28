const fastifyPlugin = require('fastify-plugin');
const plugins = require('./plugins');
const servicePlugin = require('./services/servicePlugin');
const repopsitoryPlugin = require('./repositories/repositoryPlugin');

/**
 * 
 * @param {Fastify object} fastify 
 * @param {*} options 
 */
async function app(fastify, options) {
    await fastify.register(plugins);
    await fastify.register(require('@fastify/cors'));
    await fastify.register(repopsitoryPlugin);
    await fastify.register(servicePlugin);

    await fastify.register(require('./routes/api/apiRoutes'), {prefix: '/api'});
    await fastify.register(require('./routes/internalRoutes'), {prefix: '/internal'});


}

module.exports = fastifyPlugin(app);