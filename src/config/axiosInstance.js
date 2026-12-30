const axios = require('axios');
const { REQUEST_ID_HEADER } = require('codedex-shared/contracts');
const { currentRequestId, serviceTokenHeader } = require('codedex-shared/server');

const { INTERNAL_API_KEY } = require('./serverConfig');

/** For calls to one of our own services: every request carries a token that only this service accepts. */
function createClient(service) {
    const client = axios.create({ timeout: 5000 });
    client.interceptors.request.use(async config => {
        config.headers.set(await serviceTokenHeader(INTERNAL_API_KEY, service));
        const requestId = currentRequestId();
        if(requestId) config.headers.set(REQUEST_ID_HEADER, requestId);
        return config;
    });
    return client;
}

module.exports = { authClient: createClient('auth'), problemClient: createClient('problem'), socketClient: createClient('socket') };
