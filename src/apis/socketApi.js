const { socketClient } = require('../config/axiosInstance');
const { SOCKET_SERVICE_URL } = require('../config/serverConfig');

/**
 * Pushes a verdict to the user's browser. Returns false if the user is not connected.
 */
async function sendToUser(userId, payload) {
    const response = await socketClient.post(`${SOCKET_SERVICE_URL}/sendPayload`, { userId, payload }, {
        validateStatus: status => status === 200 || status === 404
    });
    return response.status === 200;
}

module.exports = {
    sendToUser
}
