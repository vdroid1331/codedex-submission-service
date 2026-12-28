const { NotFoundError, ServiceUnavailableError } = require('codedex-shared/server');

const { problemClient } = require('../config/axiosInstance');
const logger = require('../config/logger');
const { PROBLEM_ADMIN_SERVICE_URL } = require('../config/serverConfig');

/**
 * Fetches what is needed to queue code for a problem: the driver code, the sample tests, the
 * checker, the limits and the version of the tests. The evaluator gets the hidden tests itself.
 */
async function fetchProblemDetails(problemId) {
    try {
        const uri = `${PROBLEM_ADMIN_SERVICE_URL}/internal/problems/${encodeURIComponent(problemId)}`;
        const response = await problemClient.get(uri);
        return response.data.data;
    } catch(error) {
        if(error.response?.status === 404) {
            throw new NotFoundError('Problem', problemId);
        }
        logger.error({ err: error, problemId }, 'could not fetch the problem');
        throw new ServiceUnavailableError('problem service');
    }
}

module.exports = {
    fetchProblemDetails
}
