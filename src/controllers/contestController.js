const { announceSchema, createContestSchema, decideMatchSchema, saveContestSchema, setContestPublishedSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data: data ?? {}, success: true, message: 'Done', ...rest });
/** With their address, for the audit log. */
const userOf = request => ({ ...request.user, ip: request.ip });

/** For everyone, or for users who are logged in. */
const contests = {
    async list(request) {
        const { contests, pagination } = await this.contestService.list(request.user, request.query);
        return ok(contests, { pagination });
    },
    async get(request) {
        return ok(await this.contestService.get(request.user, request.params.id));
    },
    async register(request) {
        return ok(await this.contestService.register(request.user, request.params.id));
    },
    async unregister(request) {
        return ok(await this.contestService.unregister(request.user, request.params.id));
    },
    async startVirtual(request) {
        return ok(await this.contestService.startVirtual(request.user, request.params.id));
    },
    async getProblem(request) {
        return ok(await this.contestService.getProblem(request.user, request.params.id, request.params.problemId));
    },
    async getStandings(request) {
        const { standings, pagination } = await this.contestService.getStandings(request.user, request.params.id, request.query);
        return ok(standings, { pagination });
    }
};

const ratings = {
    async list(request) {
        const { ratings, pagination } = await this.ratingService.list(request.query);
        return ok(ratings, { pagination });
    },
    async get(request) {
        return ok(await this.ratingService.get(request.params.userId));
    },
    async listChanges(request) {
        const { changes, pagination } = await this.ratingService.listChanges(request.params.userId, request.query);
        return ok(changes, { pagination });
    }
};

const admin = {
    async list(request) {
        const { contests, pagination } = await this.contestAdminService.list(request.query);
        return ok(contests, { pagination });
    },
    async get(request) {
        return ok(await this.contestAdminService.get(request.params.id));
    },
    async create(request, reply) {
        return reply.status(201).send(ok(await this.contestAdminService.create(userOf(request), parseBody(createContestSchema, request.body))));
    },
    async save(request) {
        return ok(await this.contestAdminService.save(userOf(request), request.params.id, parseBody(saveContestSchema, request.body)));
    },
    async setPublished(request) {
        return ok(await this.contestAdminService.setPublished(userOf(request), request.params.id, parseBody(setContestPublishedSchema, request.body)));
    },
    async delete(request) {
        return ok(await this.contestAdminService.delete(userOf(request), request.params.id));
    },
    async announce(request) {
        return ok(await this.contestAdminService.announce(userOf(request), request.params.id, parseBody(announceSchema, request.body)));
    },
    async listMatches(request) {
        const { matches, pagination } = await this.contestAdminService.listMatches(request.params.id, request.query);
        return ok(matches, { pagination });
    },
    async getMatch(request) {
        return ok(await this.contestAdminService.getMatch(request.params.id, request.params.matchId));
    },
    async getMatchSource(request) {
        return ok(await this.contestAdminService.getMatchSource(request.params.id, request.params.matchId));
    },
    async decideMatch(request) {
        const { id, matchId } = request.params;
        return ok(await this.contestAdminService.decideMatch(userOf(request), id, matchId, parseBody(decideMatchSchema, request.body)));
    },
    async startRatings(request, reply) {
        return reply.status(202).send(ok(await this.contestAdminService.startRatings(userOf(request), request.params.id)));
    }
};

module.exports = { admin, contests, ratings };
