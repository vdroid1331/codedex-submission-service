const { startInterviewSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Done', ...rest });

module.exports = {
    async list(request) {
        const { interviews, pagination } = await this.interviewService.list(request.user, request.query);
        return ok(interviews, { pagination });
    },
    async getAllowance(request) {
        return ok(await this.interviewService.getAllowance(request.user));
    },
    async start(request, reply) {
        return reply.status(201).send(ok(await this.interviewService.start(request.user, parseBody(startInterviewSchema, request.body))));
    },
    async get(request) {
        return ok(await this.interviewService.get(request.user, request.params.id));
    },
    async end(request) {
        return ok(await this.interviewService.end(request.user, request.params.id));
    }
};
