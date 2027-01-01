const { startLoopSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Done', ...rest });

module.exports = {
    async list(request) {
        const { runs, pagination } = await this.loopService.list(request.user, request.query);
        return ok(runs, { pagination });
    },
    async getAllowance(request) {
        return ok(await this.loopService.getAllowance(request.user));
    },
    async start(request, reply) {
        return reply.status(201).send(ok(await this.loopService.start(request.user, parseBody(startLoopSchema, request.body))));
    },
    async get(request) {
        return ok(await this.loopService.get(request.user, request.params.id));
    },
    async end(request) {
        return ok(await this.loopService.end(request.user, request.params.id));
    },
    async startRound(request) {
        return ok(await this.loopService.startRound(request.user, request.params.id, request.params.index));
    },
    async skipRound(request) {
        return ok(await this.loopService.skipRound(request.user, request.params.id, request.params.index));
    }
};
