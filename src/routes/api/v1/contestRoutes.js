const { CONTEST_LISTS, MATCH_STATUSES } = require('codedex-shared/contracts');

const { admin, contests, ratings } = require('../../../controllers/contestController');
const pageSchema = require('../../../utils/pageSchema');

const ID = { type: 'string', pattern: '^[0-9a-f]{24}$' };
const params = names => ({ params: { type: 'object', properties: Object.fromEntries(names.map(name => [name, ID])) } });
const query = properties => ({ querystring: { type: 'object', properties: { ...properties, ...pageSchema } } });
const one = params(['id']);

/** Guests can look at contests and standings. */
async function contestRoutes(fastify) {
    const guests = fastify.allowGuests;
    const loggedIn = fastify.allow('submission:create');

    fastify.get('/', { schema: query({ list: { type: 'string', enum: CONTEST_LISTS, default: 'current' } }), onRequest: guests }, contests.list);
    fastify.get('/:id', { schema: one, onRequest: guests }, contests.get);
    fastify.post('/:id/registration', { schema: one, onRequest: loggedIn }, contests.register);
    fastify.delete('/:id/registration', { schema: one, onRequest: loggedIn }, contests.unregister);
    fastify.post('/:id/virtual', { schema: one, onRequest: loggedIn }, contests.startVirtual);
    fastify.get('/:id/problems/:problemId', { schema: params(['id', 'problemId']), onRequest: loggedIn }, contests.getProblem);
    fastify.get('/:id/standings', { schema: { ...one, ...query({ virtual: { type: 'boolean', default: false } }) }, onRequest: guests }, contests.getStandings);
}

/** For everyone. */
async function ratingRoutes(fastify) {
    fastify.get('/', { schema: query({}) }, ratings.list);
    fastify.get('/:userId', { schema: params(['userId']) }, ratings.get);
    fastify.get('/:userId/changes', { schema: { ...params(['userId']), ...query({}) } }, ratings.listChanges);
}

async function adminContestRoutes(fastify) {
    // Before anything else is checked, so that nobody learns more than they should from errors
    fastify.addHook('onRequest', fastify.allow('contest:manage'));

    fastify.get('/', { schema: query({}) }, admin.list);
    fastify.post('/', admin.create);
    fastify.get('/:id', { schema: one }, admin.get);
    fastify.put('/:id', { schema: one }, admin.save);
    fastify.delete('/:id', { schema: one }, admin.delete);
    fastify.put('/:id/published', { schema: one }, admin.setPublished);
    fastify.post('/:id/announcements', { schema: one }, admin.announce);
    fastify.get('/:id/matches', { schema: { ...one, ...query({ status: { type: 'string', enum: MATCH_STATUSES } }) } }, admin.listMatches);
    fastify.get('/:id/matches/:matchId', { schema: params(['id', 'matchId']) }, admin.getMatch);
    fastify.put('/:id/matches/:matchId', { schema: params(['id', 'matchId']) }, admin.decideMatch);
    fastify.post('/:id/ratings', { schema: one }, admin.startRatings);
}

module.exports = { adminContestRoutes, contestRoutes, ratingRoutes };
