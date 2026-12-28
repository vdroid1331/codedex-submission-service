const { Queue } = require('bullmq');
const { EVALUATION_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

module.exports = new Queue(EVALUATION_QUEUE, { connection: redisConnection });
