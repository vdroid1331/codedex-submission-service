const { randomUUID } = require('crypto');

const { PROJECT_ENVIRONMENTS } = require('codedex-shared/contracts');
const { ConflictError, currentRequestId, NotFoundError } = require('codedex-shared/server');

const { mayRead } = require('../utils/access');
const { checkJudgeOpen } = require('../utils/judgeOpen');

/** Runs projects with many files in the sandbox. The files and the tests are in the problem service. */
class ProjectRunService {
    constructor({ fetchProjectRunInfo, addProjectRunJob, getProjectRunJob, readSettings }) {
        this.fetchProjectRunInfo = fetchProjectRunInfo;
        this.addProjectRunJob = addProjectRunJob;
        this.getProjectRunJob = getProjectRunJob;
        this.readSettings = readSettings;
    }

    async add(user, { project, milestone }) {
        const { environment } = await this.fetchProjectRunInfo(project, milestone);
        checkJudgeOpen(await this.readSettings(), 'runs', user, PROJECT_ENVIRONMENTS[environment].language);
        const runId = randomUUID();
        const isAdded = await this.addProjectRunJob({ runId, userId: user.id, project, milestone, requestId: currentRequestId() });
        if(!isAdded) throw new ConflictError('Your last run isn\'t finished yet');
        return toResult(runId, 'PENDING');
    }

    async getFor(user, runId) {
        const job = await this.getProjectRunJob(runId);
        if(!job || !mayRead(user, job.userId)) throw new NotFoundError('Run', runId);
        if(job.state === 'completed' && job.result) return job.result;
        if(job.state === 'failed') return toResult(runId, 'IE', 'The judge could not run this project');
        return toResult(runId, 'PENDING');
    }
}

const toResult = (runId, status, message = '') => ({ runId, status, message, tests: [] });

module.exports = ProjectRunService;
