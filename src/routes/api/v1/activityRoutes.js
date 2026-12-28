const { getActivity } = require("../../../controllers/historyController");
const pageSchema = require("../../../utils/pageSchema");

/** For everyone, also without a login: which problems a user solved, but not their code. */
async function activityRoutes(fastify) {
    fastify.get('/:userId', { schema: { querystring: { type: 'object', properties: pageSchema } } }, getActivity);
}

module.exports = activityRoutes;
