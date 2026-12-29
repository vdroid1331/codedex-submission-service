// Import this before anything else in a test that needs databases: other files read these when they are loaded
process.env.ATLAS_DB_URL = process.env.TEST_DB_URL ?? 'mongodb://127.0.0.1:1/unused';
process.env.REDIS_HOST = '127.0.0.1';
process.env.REDIS_PORT = process.env.TEST_REDIS_PORT ?? '1';
process.env.INTERNAL_API_KEY = 'only-for-tests-only-for-tests';

module.exports = { hasDatabases: Boolean(process.env.TEST_DB_URL && process.env.TEST_REDIS_PORT) };
