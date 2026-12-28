const { hasPermission } = require('codedex-shared/server');

/**
 * Whether a user may see something that belongs to `ownerId`. If not, answer as if it didn't
 * exist, so that nobody can find out which ids do.
 */
const mayRead = (user, ownerId) => user.id === ownerId || hasPermission(user, 'submission:read:any');

module.exports = { mayRead };
