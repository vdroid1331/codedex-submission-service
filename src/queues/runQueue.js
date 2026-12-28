const { Queue } = require('bullmq');
const { RUN_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

module.exports = new Queue(RUN_QUEUE, { connection: redisConnection });
