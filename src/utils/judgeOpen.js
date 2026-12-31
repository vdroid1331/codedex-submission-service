const { LANGUAGE_INFO } = require('codedex-shared/contracts');
const { BadRequestError, checkOpen, ConflictError, NotFoundError } = require('codedex-shared/server');

/** Throws if an admin has turned this off. `feature` is "submissions" or "runs". */
function checkJudgeOpen(settings, feature, user, language) {
    checkOpen(settings, feature, user);
    if(!settings.languages.includes(language)) throw new BadRequestError(`The judge doesn't take ${LANGUAGE_INFO[language].name} right now`);
}

/** `entry` is that of a contest. Without one, a reserved problem looks as if it didn't exist. */
function checkTakesCode(problem, problemId, entry) {
    if(problem.isReserved && !entry) throw new NotFoundError('Problem', problemId);
    if(problem.kind && problem.kind !== 'code') throw new BadRequestError('This question takes no code');
    if(problem.isArchived) throw new ConflictError('This problem is archived, so it takes no new code');
}

module.exports = { checkJudgeOpen, checkTakesCode };
