const { Queue } = require('bullmq');
const { PROJECT_RUN_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

module.exports = new Queue(PROJECT_RUN_QUEUE, { connection: redisConnection });
