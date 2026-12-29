const { randomUUID } = require('crypto');

const { BadRequestError, currentRequestId, NotFoundError } = require('codedex-shared/server');

const { mayRead } = require('../utils/access');
const { checkJudgeOpen, checkTakesCode } = require('../utils/judgeOpen');
const { toProgram } = require('../utils/submissionJob');

/** Runs code on the sample tests, or on an input the user wrote. Nothing is saved in the database. */
class RunService {
    constructor({ fetchProblemDetails, addRunJob, getRunJob, readSettings, checkEntry }) {
        this.fetchProblemDetails = fetchProblemDetails;
        this.addRunJob = addRunJob;
        this.getRunJob = getRunJob;
        this.readSettings = readSettings;
        this.checkEntry = checkEntry;
    }

    async addRun(user, { problemId, code, language, input, contestId, interviewId }) {
        checkJudgeOpen(await this.readSettings(), 'runs', user, language);
        const entry = await this.checkEntry(user, { problemId, contestId, interviewId }, { isRun: true });
        const problem = await this.fetchProblemDetails(problemId);
        checkTakesCode(problem, problemId, entry);
        const program = toProgram(problem, { language, code });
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
            userId: user.id,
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
