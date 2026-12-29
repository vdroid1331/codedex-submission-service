const { NotFoundError } = require('codedex-shared/server');

const toPagination = require('../utils/toPagination');

const POINTS = 50;

/** Who is how good, from all rated contests. */
class RatingService {
    constructor({ contestRepository }) {
        this.contestRepository = contestRepository;
    }

    async list({ page, limit }) {
        const { items, total } = await this.contestRepository.listRatings({ skip: (page - 1) * limit, limit });
        const skip = (page - 1) * limit;
        let rank = items.length > 0 ? 1 + await this.contestRepository.countBetter(items[0].rating) : 0;
        const ratings = items.map(({ _id, username, rating, contests }, i) => {
            if(i > 0 && rating < items[i - 1].rating) rank = skip + i + 1; // equal ones share a rank
            return { rank, userId: _id, username, rating, contests };
        });
        return { ratings, pagination: toPagination(page, limit, total) };
    }

    async get(userId) {
        const [current] = await this.contestRepository.getRatings([userId]);
        if(!current) throw new NotFoundError('Rating', userId);
        const { items } = await this.contestRepository.listChanges(userId, { skip: 0, limit: POINTS });
        const { rating, best, contests } = current;
        return {
            rating, best, contests,
            points: items.reverse().map(({ contestId, title, after, at }) => ({ contestId: String(contestId), title, rating: after, at: at.toISOString() }))
        };
    }

    async listChanges(userId, { page, limit }) {
        const { items, total } = await this.contestRepository.listChanges(userId, { skip: (page - 1) * limit, limit });
        return {
            changes: items.map(({ contestId, title, at, rank, before, after }) => ({ contestId: String(contestId), title, at: at.toISOString(), rank, before, after })),
            pagination: toPagination(page, limit, total)
        };
    }
}

module.exports = RatingService;
