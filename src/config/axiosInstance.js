const axios = require('axios');
const { INTERNAL_API_KEY } = require('./serverConfig');

// Only for calls to our own services: every request carries the internal key
const axiosInstance = axios.create({
    timeout: 5000,
    headers: { 'x-internal-key': INTERNAL_API_KEY }
});

module.exports = axiosInstance;
