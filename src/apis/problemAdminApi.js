const axiosInstance = require('../config/axiosInstance');
const { PROBLEM_ADMIN_SERVICE_URL } = require('../config/serverConfig');
const NotFoundError = require('../errors/notFoundError');
const ServiceUnavailableError = require('../errors/serviceUnavailableError');

/**
 * Fetches a problem with all its test cases, including the hidden ones.
 */
async function fetchProblemDetails(problemId) {
    try {
        const uri = `${PROBLEM_ADMIN_SERVICE_URL}/internal/problems/${encodeURIComponent(problemId)}`;
        const response = await axiosInstance.get(uri);
        return response.data.data;
    } catch(error) {
        if(error.response?.status === 404) {
            throw new NotFoundError('Problem', problemId);
        }
        console.log(`Could not fetch problem ${problemId}: ${error.message}`);
        throw new ServiceUnavailableError('problem service');
    }
}

module.exports = {
    fetchProblemDetails
}
