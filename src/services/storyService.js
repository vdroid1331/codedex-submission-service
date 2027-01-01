const { MAX_STORIES, missingIn, STORY_PARTS } = require('codedex-shared/contracts');
const { ConflictError, NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

const PREVIEW_LENGTH = 160;

/** The stories of a user for interviews. Nobody else can read them, also no admin. */
class StoryService {
    constructor({ storyRepository }) {
        this.storyRepository = storyRepository;
    }

    async list(user, { problemId, page, limit }) {
        const { stories, total } = await this.storyRepository.list({ userId: user.id, problemId, skip: (page - 1) * limit, limit });
        return { stories: stories.map(toSummary), pagination: toPagination(page, limit, total) };
    }

    async get(user, id) {
        return toPublic(found(await this.storyRepository.get(user.id, id), id));
    }

    async create(user, story) {
        if(await this.storyRepository.count(user.id) >= MAX_STORIES) throw new ConflictError(`You can have at most ${MAX_STORIES} stories. Delete one first.`);
        return toPublic(await this.storyRepository.create(user.id, story));
    }

    async save(user, id, story) {
        return toPublic(found(await this.storyRepository.save(user.id, id, story), id));
    }

    async delete(user, id) {
        if(!await this.storyRepository.delete(user.id, id)) throw new NotFoundError('Story', id);
    }
}

function found(story, id) {
    if(!story) throw new NotFoundError('Story', id);
    return story;
}

function toPublic({ _id, title, problemIds, updatedAt, ...story }) {
    return { id: String(_id), title, ...Object.fromEntries(STORY_PARTS.map(part => [part, story[part]])), problemIds, updatedAt: updatedAt.toISOString() };
}

function toSummary(story) {
    const { id, title, problemIds, updatedAt } = toPublic(story);
    const start = (story[STORY_PARTS.find(part => story[part])] ?? '').replace(/\s+/g, ' ');
    return { id, title, problemIds, updatedAt, preview: start.length > PREVIEW_LENGTH ? `${start.slice(0, PREVIEW_LENGTH).trimEnd()}…` : start, missing: missingIn(story) };
}

module.exports = StoryService;
