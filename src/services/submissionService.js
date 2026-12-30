const { isJudged } = require('codedex-shared/contracts');
const { BadRequestError, hasPermission, NotFoundError } = require('codedex-shared/server');

const logger = require('../config/logger');
const { mayRead } = require('../utils/access');
const { checkJudgeOpen, checkTakesCode } = require('../utils/judgeOpen');
const { dayIn, toTimeZone } = require('../utils/day');
const { toJob, toProgram } = require('../utils/submissionJob');

const STUCK_AFTER_MS = 2 * 60 * 1000;
const MAX_RECOVERIES = 3;

class SubmissionService {
    constructor({ submissionRepository, fetchProblemDetails, addSubmissionJob, retryLostJob, sendToUser, readSettings, checkEntry, updateStandings, queueDailyCheck }) {
        this.submissionRepository = submissionRepository;
        this.fetchProblemDetails = fetchProblemDetails;
        this.addSubmissionJob = addSubmissionJob;
        this.retryLostJob = retryLostJob;
        this.sendToUser = sendToUser;
        this.readSettings = readSettings;
        this.checkEntry = checkEntry;
        this.updateStandings = updateStandings;
        this.queueDailyCheck = queueDailyCheck;
    }

    async addSubmission(user, { problemId, code, language, timeZone, contestId, interviewId }) {
        checkJudgeOpen(await this.readSettings(), 'submissions', user, language);
        const entry = await this.checkEntry(user, { problemId, contestId, interviewId });
        const problem = await this.fetchProblemDetails(problemId);
        checkTakesCode(problem, problemId, entry);
        const program = toProgram(problem, { language, code });
        if(problem.testCount === 0) {
            throw new BadRequestError('This problem has no test cases');
        }

        const submission = await this.submissionRepository.createSubmission({
            userId: user.id, problemId, code, language, timeZone: toTimeZone(timeZone), day: dayIn(toTimeZone(timeZone)), ...entry
        });
        try {
            await this.addSubmissionJob(toJob(submission, problem, program));
        } catch(error) {
            // It is saved, so recoverStuck will add it to the queue later
            logger.error({ err: error, submissionId: submission.id }, 'could not queue the submission');
        }
        return toResult(submission);
    }

    /** Called when the evaluator starts with a submission. */
    async startSubmission(submissionId) {
        await this.submissionRepository.markRunning(submissionId);
    }

    /**
     * Queues submissions again that have waited for a while and are in no queue. This happens if
     * a service stops between saving a submission and queueing it, or if Redis loses its data.
     */
    async recoverStuck() {
        const stuck = await this.submissionRepository.findStuck(new Date(Date.now() - STUCK_AFTER_MS));
        for(const submission of stuck) {
            const { id: submissionId, problemId } = submission;
            try {
                if(!await this.retryLostJob(submissionId)) continue; // still in a queue

                if(submission.recoveries >= MAX_RECOVERIES) {
                    await this.completeSubmission({
                        submissionId, verdict: 'IE', passed: 0, total: 0, timeMs: 0, message: 'The judge could not run this submission'
                    });
                    continue;
                }
                await this.submissionRepository.countRecovery(submissionId);
                const problem = await this.fetchProblemDetails(problemId);
                await this.addSubmissionJob(toJob(submission, problem, toProgram(problem, submission)));
                logger.warn({ submissionId }, 'queued a stuck submission again');
            } catch(error) {
                // The next check tries again, until there have been MAX_RECOVERIES
                logger.error({ err: error, submissionId }, 'could not recover a submission');
            }
        }
    }

    async getResultFor(user, submissionId) {
        const submission = await this.submissionRepository.getSubmission(submissionId);
        if(!submission || !mayRead(user, submission.userId)) {
            throw new NotFoundError('Submission', submissionId);
        }
        return {
            ...toResult(submission), code: submission.code, createdAt: submission.createdAt.toISOString(), contestId: submission.contestId, interviewId: submission.interviewId,
            ...(hasPermission(user, 'submission:read:any') && { userId: submission.userId })
        };
    }

    /**
     * Saves a verdict, then tells the user. Throws if it could not be saved. The first verdict
     * stays: a second one, from a job that ran twice, is ignored.
     */
    async completeSubmission({ submissionId, verdict, passed, total, timeMs, memoryKb, message }) {
        const submission = await this.submissionRepository.saveResult(submissionId, {
            status: verdict, passed, total, timeMs, memoryKb, message
        });
        if(!submission) {
            const existing = await this.submissionRepository.getSubmission(submissionId);
            if(!existing) throw new NotFoundError('Submission', submissionId);
            const { status } = existing;
            if(!isJudged(status)) throw new Error(`Could not save the verdict of ${submissionId}`);
            logger.info({ submissionId, status, ignored: verdict }, 'already judged');
            // This is the way to try it again if it failed the first time
            if(status === 'AC' && !existing.contestId) await this.queueDailyCheck(existing);
            if(existing.participantId) await this.updateStandings(existing.participantId);
            return;
        }

        if(verdict === 'AC' && !submission.contestId) await this.queueDailyCheck(submission);
        // Before the browser hears about it, which then loads the standings
        let failure;
        if(submission.participantId) {
            await this.updateStandings(submission.participantId).catch(error => failure = error);
        }
        // The verdict is already safe in the database, so a failed push must not fail the job
        try {
            await this.sendToUser(submission.userId, toResult(submission));
        } catch(error) {
            logger.warn({ err: error, submissionId }, 'could not push the result');
        }
        if(failure) throw failure;
    }
}

/** What the browser gets while it waits. It has the code already. */
function toResult(submission) {
    const { id, problemId, language, status, passed, total, timeMs, memoryKb, message } = submission;
    return { submissionId: id, problemId, language, status, passed, total, timeMs, memoryKb, message };
}

module.exports = SubmissionService;
