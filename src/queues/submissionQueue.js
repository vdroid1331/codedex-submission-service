const { Queue } = require('bullmq');
const { SUBMISSION_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

module.exports = new Queue(SUBMISSION_QUEUE, { connection: redisConnection });
