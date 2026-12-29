const dotenv = require('dotenv');
const { envTypes, loadEnv } = require('codedex-shared/server');

dotenv.config({ quiet: true });

module.exports = loadEnv({
    PORT: envTypes.port(3001),
    ATLAS_DB_URL: envTypes.mongoUrl(),
    REDIS_HOST: envTypes.text().default('127.0.0.1'),
    REDIS_PORT: envTypes.port(6379),
    PROBLEM_ADMIN_SERVICE_URL: envTypes.url().default('http://localhost:3000'),
    SOCKET_SERVICE_URL: envTypes.url().default('http://localhost:3003'),
    AUTH_SERVICE_URL: envTypes.url().default('http://localhost:3004'),
    INTERNAL_API_KEY: envTypes.internalKey(),
    /** Behind the gateway, the address of a user is in a header */
    TRUST_PROXY: envTypes.text().default('false').transform(value => value === 'true')
});
