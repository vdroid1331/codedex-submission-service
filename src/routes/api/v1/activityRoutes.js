const { getAcceptance, getActivity } = require("../../../controllers/historyController");
const pageSchema = require("../../../utils/pageSchema");

const problemIds = { type: 'string', pattern: '^[0-9a-f]{24}(,[0-9a-f]{24}){0,99}$' };

/** For everyone, also without a login: which problems a user solved, but not their code, and how often each problem was. */
async function activityRoutes(fastify) {
    fastify.get('/acceptance', { schema: { querystring: { type: 'object', required: ['problemIds'], properties: { problemIds } } } }, getAcceptance);
    fastify.get('/:userId', { schema: { querystring: { type: 'object', properties: pageSchema } } }, getActivity);
}

module.exports = activityRoutes;
