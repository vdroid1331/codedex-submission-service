const { BadRequestError } = require('codedex-shared/server');

/**
 * The user only writes the solution. The driver code around it reads the input and prints the result.
 * The evaluator needs the solution's position to number the lines in errors as the user sees them.
 */
function addDriverCode({ codeStubs }, language, solution) {
    const codeStub = codeStubs.find(stub => stub.language === language);
    if(!codeStub) {
        throw new BadRequestError(`This problem does not support ${language}`);
    }
    const { startSnippet, endSnippet } = codeStub;
    const before = startSnippet ? `${startSnippet}\n\n` : '';
    const after = endSnippet ? `\n\n${endSnippet}` : '';
    return {
        code: before + solution + after,
        solutionPosition: { offset: before.split('\n').length - 1, count: solution.split('\n').length }
    };
}

module.exports = addDriverCode;
