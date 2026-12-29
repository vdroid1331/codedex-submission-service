const { BadRequestError, checkOpen, ConflictError } = require('codedex-shared/server');

/** Throws if an admin has turned this off. `feature` is "submissions" or "runs". */
function checkJudgeOpen(settings, feature, user, language) {
    checkOpen(settings, feature, user);
    if(!settings.languages.includes(language)) throw new BadRequestError(`The judge doesn't take ${language} right now`);
}

function checkNotArchived(problem) {
    if(problem.isArchived) throw new ConflictError('This problem is archived, so it takes no new code');
}

module.exports = { checkJudgeOpen, checkNotArchived };
