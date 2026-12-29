/** What every list answers with. Pages start at 1. */
module.exports = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
