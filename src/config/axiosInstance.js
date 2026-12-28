const axios = require('axios');
const { INTERNAL_KEY_HEADER, REQUEST_ID_HEADER } = require('codedex-shared/contracts');
const { currentRequestId } = require('codedex-shared/server');

const { INTERNAL_API_KEY } = require('./serverConfig');

// Only for calls to our own services: every request carries the internal key
const axiosInstance = axios.create({
    timeout: 5000,
    headers: { [INTERNAL_KEY_HEADER]: INTERNAL_API_KEY }
});

axiosInstance.interceptors.request.use(config => {
    const requestId = currentRequestId();
    if(requestId) config.headers.set(REQUEST_ID_HEADER, requestId);
    return config;
});

module.exports = axiosInstance;
