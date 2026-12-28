const { getActivity } = require("../../../controllers/historyController");

/** For everyone, also without a login: which problems a user solved, but not their code. */
async function activityRoutes(fastify) {
    fastify.get('/:userId', getActivity);
}

module.exports = activityRoutes;
