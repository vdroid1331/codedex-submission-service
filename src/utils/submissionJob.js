const { addDriverCode, currentRequestId } = require('codedex-shared/server');

/** The user's code with the driver code of the problem around it. */
const toProgram = (problem, { language, code }) => addDriverCode(problem, language, code);

function toJob(submission, problem, program) {
    return {
        submissionId: submission.id,
        userId: submission.userId,
        language: submission.language,
        ...program,
        problemId: submission.problemId,
        problemVersion: problem.version,
        requestId: currentRequestId()
    };
}

module.exports = { toJob, toProgram };
