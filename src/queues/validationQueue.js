const { Queue } = require('bullmq');
const { VALIDATION_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

module.exports = new Queue(VALIDATION_QUEUE, { connection: redisConnection });
