const { randomUUID } = require('crypto');

const { BadRequestError, currentRequestId, NotFoundError } = require('codedex-shared/server');

const { mayRead } = require('../utils/access');
const addDriverCode = require('../utils/driverCode');

/** Runs code on the sample tests, or on an input the user wrote. Nothing is saved in the database. */
class RunService {
    constructor({ fetchProblemDetails, addRunJob, getRunJob }) {
        this.fetchProblemDetails = fetchProblemDetails;
        this.addRunJob = addRunJob;
        this.getRunJob = getRunJob;
    }

    async addRun({ userId, problemId, code, language, input }) {
        const problem = await this.fetchProblemDetails(problemId);
        const program = addDriverCode(problem, language, code);
        // There is no expected output for the user's own input
        const cases = input === undefined
            ? problem.sampleTests.map(({ input, output }) => ({ input, output }))
            : [{ input }];
        if(cases.length === 0) {
            throw new BadRequestError('This problem has no sample tests. Write an input of your own.');
        }

        const runId = randomUUID();
        await this.addRunJob({
            runId,
            userId,
            language,
            ...program,
            cases,
            checker: problem.checker,
            limits: problem.limits,
            requestId: currentRequestId()
        });
        return toResult(runId, 'PENDING');
    }

    async getResultFor(user, runId) {
        const job = await this.getRunJob(runId);
        if(!job || !mayRead(user, job.userId)) throw new NotFoundError('Run', runId);
        if(job.state === 'completed' && job.result) return job.result;
        if(job.state === 'failed') return toResult(runId, 'IE', 'The judge could not run this code');
        return toResult(runId, 'PENDING');
    }
}

const toResult = (runId, status, message = '') => ({ runId, status, message, cases: [] });

module.exports = RunService;
