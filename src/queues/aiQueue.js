const { Queue } = require('bullmq');
const { AI_QUEUE } = require('codedex-shared/contracts');

const redisConnection = require('../config/redisConfig');

/** Belongs to the AI service. Here, admins see and pause it. */
module.exports = new Queue(AI_QUEUE, { connection: redisConnection });
