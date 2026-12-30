const { authClient } = require('../config/axiosInstance');
const logger = require('../config/logger');
const { AUTH_SERVICE_URL } = require('../config/serverConfig');

/** The missed days a user has filled in with coins. Without the auth service, streaks don't have them for a while. */
async function fetchFilledDays(userId) {
    try {
        const response = await authClient.get(`${AUTH_SERVICE_URL}/internal/users/${encodeURIComponent(userId)}/filled-days`);
        return response.data.data;
    } catch(error) {
        logger.warn({ err: error, userId }, 'could not fetch the filled days');
        return [];
    }
}

module.exports = { fetchFilledDays };
