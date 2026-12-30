const { BadRequestError, ConflictError, NotFoundError } = require('codedex-shared/server');

const logger = require('../config/logger');
const { toJob, toProgram } = require('../utils/submissionJob');
const toPagination = require('../utils/toPagination');

const BATCH = 100;

/** Judges submissions again, for example after a wrong test was fixed. Their old verdict counts until the new one is there. */
class RejudgeService {
    constructor({ adminRepository, fetchProblemDetails, addSubmissionJobs, queueRejudge, audit, updateStandings, queueDailyCheck }) {
        this.adminRepository = adminRepository;
        this.fetchProblemDetails = fetchProblemDetails;
        this.addSubmissionJobs = addSubmissionJobs;
        this.queueRejudge = queueRejudge;
        this.audit = audit;
        this.updateStandings = updateStandings;
        this.queueDailyCheck = queueDailyCheck;
    }

    async rejudgeOne(user, submissionId) {
        const submission = await this.adminRepository.getSubmission(submissionId);
        if(!submission) throw new NotFoundError('Submission', submissionId);
        const { problemId, status } = submission;
        if(await this.adminRepository.countForRejudge({ problemId, submissionId }) === 0) {
            throw new ConflictError('This submission is still being judged');
        }
        await this.audit({ actorId: user.id, action: 'submission.rejudge', target: `submission:${submissionId}`, before: { status }, ip: user.ip });
        return this.#start({ problemId, submissionId, actorId: user.id, total: 1 });
    }

    count(query) {
        return this.adminRepository.countForRejudge(query);
    }

    async rejudgeMany(user, { expected, ...query }) {
        const total = await this.count(query);
        if(total === 0) throw new BadRequestError('No submission matches');
        if(total > expected) throw new ConflictError(`${total} submissions match by now, instead of ${expected}. Check the number again.`);
        await this.fetchProblemDetails(query.problemId); // or fail now
        await this.audit({ actorId: user.id, action: 'submission.rejudge-many', target: `problem:${query.problemId}`, after: { ...query, total }, ip: user.ip });
        return this.#start({ ...query, actorId: user.id, total });
    }

    async #start(data) {
        const rejudge = await this.adminRepository.createRejudge(data);
        await this.queueRejudge(rejudge.id);
        return toBatch(rejudge);
    }

    async list({ page, limit }) {
        const { rejudges, total } = await this.adminRepository.listRejudges({ skip: (page - 1) * limit, limit });
        return { rejudges: rejudges.map(toBatch), pagination: toPagination(page, limit, total) };
    }

    /** A background job. If it is started again, it goes on where it stopped. */
    async run(rejudgeId) {
        const rejudge = await this.adminRepository.getRejudge(rejudgeId);
        if(!rejudge) return;
        const problem = await this.fetchProblemDetails(rejudge.problemId);
        for(;;) {
            const submissions = await this.adminRepository.nextForRejudge(rejudge, BATCH);
            if(submissions.length === 0) break;
            const jobs = [];
            let failed = 0;
            for(const submission of submissions) {
                try {
                    jobs.push({ ...toJob(submission, problem, toProgram(problem, submission)), rejudgeId });
                } catch(error) {
                    failed++; // such as a language that the problem doesn't have anymore
                    logger.warn({ err: error, submissionId: submission.id }, 'could not judge a submission again');
                }
            }
            await this.adminRepository.markForRejudge(jobs.map(({ submissionId }) => submissionId), rejudgeId);
            await this.addSubmissionJobs(jobs);
            rejudge.lastId = submissions.at(-1)._id;
            await this.adminRepository.updateRejudge(rejudgeId, { $set: { lastId: rejudge.lastId }, $inc: { failed, done: failed } });
        }
    }

    /** Saves the verdict of a submission that was judged again. */
    async complete({ submissionId, rejudgeId, verdict, passed, total, timeMs, memoryKb, message }) {
        const hasFailed = verdict === 'IE';
        const result = hasFailed ? {} : { status: verdict, passed, total, timeMs, memoryKb, message };
        const before = await this.adminRepository.saveNewVerdict(submissionId, rejudgeId, result);
        if(!before) {
            // Saved already. But maybe the standings could not be updated then
            const submission = await this.adminRepository.getSubmission(submissionId);
            if(submission?.participantId) await this.updateStandings(submission.participantId);
            return;
        }
        await this.adminRepository.updateRejudge(rejudgeId, {
            $inc: { done: 1, changed: !hasFailed && before.status !== verdict ? 1 : 0, failed: hasFailed ? 1 : 0 }
        });
        logger.info({ submissionId, rejudgeId, before: before.status, verdict }, 'judged again');
        if(verdict === 'AC' && before.status !== 'AC' && !before.contestId) await this.queueDailyCheck(before);
        if(before.participantId) await this.updateStandings(before.participantId);
    }
}

const toBatch = ({ id, problemId, submissionId, status, language, actorId, createdAt, total, done, changed, failed }) =>
    ({ id, problemId, submissionId, status, language, actorId, createdAt: createdAt.toISOString(), total, done, changed, failed });

module.exports = RejudgeService;
