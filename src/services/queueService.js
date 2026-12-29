const { SUBMISSION_QUEUE, WORKER_KEY, workerInfoSchema } = require('codedex-shared/contracts');
const { ConflictError, NotFoundError } = require('codedex-shared/server');

const logger = require('../config/logger');
const toPagination = require('../utils/toPagination');

const BATCH = 100;
const MAX_TEXT = 300;
/** Code and tests are long, and belong to a user */
const HIDDEN = ['code', 'cases', 'testCases', 'solutionPosition', 'message'];

/** Looks after the queues of the judge. */
class QueueService {
    /**
     * @param queues by their names
     * @param redis
     * @param rejudgeService
     * @param queueRetryAll starts retryAllNow in the background
     * @param audit
     */
    constructor({ queues, redis, rejudgeService, queueRetryAll, audit }) {
        this.queues = queues;
        this.redis = redis;
        this.rejudgeService = rejudgeService;
        this.queueRetryAll = queueRetryAll;
        this.audit = audit;
    }

    list() {
        return Promise.all(Object.entries(this.queues).map(async ([name, queue]) => {
            const [counts, paused] = await Promise.all([queue.getJobCounts('waiting', 'prioritized', 'active', 'delayed', 'failed'), queue.isPaused()]);
            const { waiting = 0, prioritized = 0, active = 0, delayed = 0, failed = 0 } = counts;
            return { name, paused, waiting: waiting + prioritized, active, delayed, failed };
        }));
    }

    async countWaiting() {
        const { waiting = 0, prioritized = 0, active = 0 } = await this.queues[SUBMISSION_QUEUE].getJobCounts('waiting', 'prioritized', 'active');
        return waiting + prioritized + active;
    }

    /** Evaluators that are running right now. */
    async listWorkers() {
        const keys = [];
        let cursor = '0';
        do {
            const [next, found] = await this.redis.scan(cursor, 'MATCH', `${WORKER_KEY}*`, 'COUNT', 500);
            keys.push(...found);
            cursor = next;
        } while(cursor !== '0');
        const texts = keys.length ? await this.redis.mget([...new Set(keys)]) : [];
        return texts.filter(Boolean).map(text => workerInfoSchema.parse(JSON.parse(text))).sort((a, b) => a.name.localeCompare(b.name));
    }

    async listFailed(name, { page, limit }) {
        const queue = this.#get(name);
        const skip = (page - 1) * limit;
        const [jobs, total] = await Promise.all([queue.getFailed(skip, skip + limit - 1), queue.getFailedCount()]);
        return { jobs: jobs.filter(Boolean).map(describeJob), pagination: toPagination(page, limit, total) };
    }

    async setPaused(user, name, paused) {
        const queue = this.#get(name);
        await this.audit({ actorId: user.id, action: paused ? 'queue.pause' : 'queue.resume', target: `queue:${name}`, ip: user.ip });
        await (paused ? queue.pause() : queue.resume());
    }

    async retry(user, name, jobId) {
        const queue = this.#get(name);
        const job = await queue.getJob(jobId);
        if(!job) throw new NotFoundError('Job', jobId);
        if(!await job.isFailed()) throw new ConflictError('This job has not failed, or was already tried again');
        await this.audit({ actorId: user.id, action: 'queue.retry', target: `queue:${name}`, after: { jobId }, ip: user.ip });
        await this.#retryJob(user, name, job);
    }

    /** Returns how many there are. */
    async retryAll(user, name) {
        const total = await this.#get(name).getFailedCount();
        if(total === 0) throw new ConflictError('No job has failed');
        await this.audit({ actorId: user.id, action: 'queue.retry-all', target: `queue:${name}`, after: { total }, ip: user.ip });
        await this.queueRetryAll({ name, actorId: user.id, before: Date.now() });
        return { total };
    }

    /** A background job. Leaves alone what failed after it was asked for, or it might never end. */
    async retryAllNow({ name, actorId, before }) {
        const queue = this.#get(name);
        let skipped = 0;
        for(;;) {
            const jobs = (await queue.getFailed(skipped, skipped + BATCH - 1)).filter(Boolean);
            if(jobs.length === 0) return;
            for(const job of jobs) {
                try {
                    if(job.finishedOn >= before) skipped++;
                    else await this.#retryJob({ id: actorId }, name, job);
                } catch(error) {
                    skipped++;
                    logger.warn({ err: error, queue: name, jobId: job.id }, 'could not try a job again');
                }
            }
        }
    }

    /** A submission that failed has a verdict: IE. So it isn't enough to run its job again. */
    async #retryJob(user, name, job) {
        if(name !== SUBMISSION_QUEUE) return job.retry();
        try {
            await this.rejudgeService.rejudgeOne(user, job.data.submissionId);
        } catch(error) {
            // Without a verdict or a submission, the check for stuck ones takes care of it
            if(!(error instanceof ConflictError || error instanceof NotFoundError)) throw error;
        }
        await job.remove();
    }

    #get(name) {
        if(!Object.hasOwn(this.queues, name)) throw new NotFoundError('Queue', name);
        return this.queues[name];
    }
}

function describeJob({ id, name, data, failedReason, attemptsMade, finishedOn }) {
    const visible = Object.fromEntries(Object.entries(data ?? {}).filter(([field]) => !HIDDEN.includes(field)));
    return {
        id, name,
        error: String(failedReason ?? '').slice(0, MAX_TEXT),
        attempts: attemptsMade,
        failedAt: finishedOn && new Date(finishedOn).toISOString(),
        data: JSON.stringify(visible).slice(0, MAX_TEXT)
    };
}

module.exports = QueueService;
