const { createAttemptSchema, saveAnswerSchema, saveChecklistSchema, startAssessmentSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Done', ...rest });

const attempts = {
    async create(request, reply) {
        return reply.status(201).send(ok(await this.attemptService.add(request.user, parseBody(createAttemptSchema, request.body))));
    },
    async list(request) {
        const { attempts, pagination } = await this.attemptService.list(request.user, request.query);
        return ok(attempts, { pagination });
    },
    async get(request) {
        return ok(await this.attemptService.get(request.user, request.params.id));
    },
    async reveal(request) {
        return ok(await this.attemptService.reveal(request.user, request.params.id));
    },
    async saveChecklist(request) {
        return ok(await this.attemptService.saveChecklist(request.user, request.params.id, parseBody(saveChecklistSchema, request.body)));
    }
};

const assessments = {
    async list(request) {
        const { assessments, pagination } = await this.assessmentService.list(request.user, request.query);
        return ok(assessments, { pagination });
    },
    async start(request, reply) {
        return reply.status(201).send(ok(await this.assessmentService.start(request.user, parseBody(startAssessmentSchema, request.body))));
    },
    async getRunning(request) {
        return ok(await this.assessmentService.getRunning(request.user));
    },
    async get(request) {
        return ok(await this.assessmentService.get(request.user, request.params.id));
    },
    async saveAnswer(request) {
        await this.assessmentService.saveAnswer(request.user, request.params.id, parseBody(saveAnswerSchema, request.body));
        return ok({});
    },
    async end(request) {
        return ok(await this.assessmentService.end(request.user, request.params.id));
    }
};

module.exports = { assessments, attempts };
