const { isJudged } = require('codedex-shared/contracts');
const { ConflictError, NotFoundError } = require('codedex-shared/server');

const { phaseOf, virtualEnd } = require('../utils/contestTime');

/** Decides whether a user may get help from the AI service right now. In contests and interviews, they may not. */
class HelpService {
    constructor({ submissionRepository, contestRepository, interviewRepository, interviewService }) {
        this.submissionRepository = submissionRepository;
        this.contestRepository = contestRepository;
        this.interviewRepository = interviewRepository;
        this.interviewService = interviewService;
    }

    /** Returns the submission, if there is one. Only its owner gets help with it. */
    async check(userId, { submissionId, problemId }) {
        const submission = submissionId && await this.submissionRepository.getSubmission(submissionId);
        if(submissionId && submission?.userId !== userId) throw new NotFoundError('Submission', submissionId);
        if(submission && !isJudged(submission.status)) throw new ConflictError('This submission is still being judged');

        const now = new Date();
        await this.#checkContests(userId, submission?.problemId ?? problemId, now);
        if(await this.interviewRepository.getRunning(userId, now)) {
            throw new ConflictError('There is no AI feedback while your interview is running');
        }
        if(!submission) return {};
        const { id, language, code, status, passed, total, message } = submission;
        return { submission: { id, problemId: submission.problemId, language, code, status, passed, total, message } };
    }

    /** The interviewer only asks questions, so it is there during an interview. But not for problems of a contest. */
    async checkInterview(userId, interviewId, problemId) {
        const interview = await this.interviewService.getSource(userId, interviewId);
        const problemIds = interview.problems.map(problem => problem.problemId);
        if(problemId && !problemIds.includes(problemId)) throw new NotFoundError('Problem', problemId);
        const now = new Date();
        for(const id of problemId ? [problemId] : problemIds) await this.#checkContests(userId, id, now);
        return interview;
    }

    /** For everyone, not only for those in the contest: they could ask someone else, or register later. */
    async #checkContests(userId, problemId, now) {
        for(const contest of await this.contestRepository.findStartedWith(problemId, now)) {
            if(phaseOf(contest, now.getTime()) !== 'finished') {
                throw new ConflictError('This problem is in a contest right now. AI feedback is back once it is over.');
            }
            const participant = await this.contestRepository.findParticipant(contest._id, userId, 'virtual');
            if(participant && now < virtualEnd(contest, participant)) {
                throw new ConflictError('There is no AI feedback while your virtual contest is running');
            }
        }
    }
}

module.exports = HelpService;
