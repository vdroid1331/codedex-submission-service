const { saveStorySchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Done', ...rest });

module.exports = {
    async list(request) {
        const { stories, pagination } = await this.storyService.list(request.user, request.query);
        return ok(stories, { pagination });
    },
    async create(request, reply) {
        return reply.status(201).send(ok(await this.storyService.create(request.user, parseBody(saveStorySchema, request.body))));
    },
    async get(request) {
        return ok(await this.storyService.get(request.user, request.params.id));
    },
    async save(request) {
        return ok(await this.storyService.save(request.user, request.params.id, parseBody(saveStorySchema, request.body)));
    },
    async remove(request) {
        await this.storyService.delete(request.user, request.params.id);
        return ok({});
    }
};
