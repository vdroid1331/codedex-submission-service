const { fetchProblemDetails } = require('../apis/problemAdminApi');
const { sendToUser } = require('../apis/socketApi');
const NotFoundError = require('../errors/notFoundError');
const SubmissionCreationError = require('../errors/submissionCreationError');
const SubmissionProducer = require('../producers/submissionQueueProducer');

class SubmissionService {
    constructor(submissionRepository) {
        // inject here
        this.submissionRepository = submissionRepository;
    }

    async addSubmission({ userId, problemId, code, language }) {
        const problem = await fetchProblemDetails(problemId);

        const codeStub = problem.codeStubs.find(stub => stub.language === language);
        if(!codeStub) {
            throw new SubmissionCreationError(`This problem does not support ${language}`);
        }
        if(problem.testCases.length === 0) {
            throw new SubmissionCreationError('This problem has no test cases');
        }

        const submission = await this.submissionRepository.createSubmission({ userId, problemId, code, language });

        await SubmissionProducer({
            submissionId: submission.id,
            userId,
            language,
            ...addDriverCode(codeStub, code),
            testCases: problem.testCases.map(({ input, output, isSample }) => ({ input, output, isSample }))
        });

        return toResult(submission);
    }

    async getResult(submissionId) {
        const submission = await this.submissionRepository.getSubmission(submissionId);
        if(!submission) {
            throw new NotFoundError('Submission', submissionId);
        }
        return toResult(submission);
    }

    /**
     * Saves a verdict, then tells the user. Throws if it could not be saved.
     */
    async completeSubmission({ submissionId, verdict, passed, total, timeMs, message }) {
        const submission = await this.submissionRepository.saveResult(submissionId, {
            status: verdict, passed, total, timeMs, message
        });
        if(!submission) {
            throw new NotFoundError('Submission', submissionId);
        }

        // The verdict is already safe in the database, so a failed push must not fail the job
        try {
            await sendToUser(submission.userId, toResult(submission));
        } catch(error) {
            console.log(`Could not push the result of ${submissionId}: ${error.message}`);
        }
    }
}

/**
 * The user only writes the solution. The driver code around it reads the input and prints the result.
 * The evaluator needs the solution's position to number the lines in errors as the user sees them.
 */
function addDriverCode({ startSnippet, endSnippet }, solution) {
    const before = startSnippet ? `${startSnippet}\n\n` : '';
    const after = endSnippet ? `\n\n${endSnippet}` : '';
    return {
        code: before + solution + after,
        solutionPosition: { offset: before.split('\n').length - 1, count: solution.split('\n').length }
    };
}

// There is no login yet, so results leave out the code and the user
function toResult(submission) {
    const { id, problemId, language, status, passed, total, timeMs, message } = submission;
    return { submissionId: id, problemId, language, status, passed, total, timeMs, message };
}

module.exports = SubmissionService;
