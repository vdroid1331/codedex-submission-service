const { checkedAnswersSchema, contestProblemInfoSchema, loopSchema, pickedProblemsSchema, pickedQuestionsSchema, projectRunInfoSchema } = require('codedex-shared/contracts');
const { BadRequestError, NotFoundError, ServiceUnavailableError } = require('codedex-shared/server');

const { problemClient } = require('../config/axiosInstance');
const logger = require('../config/logger');
const { PROBLEM_ADMIN_SERVICE_URL } = require('../config/serverConfig');

/**
 * Fetches what is needed to queue code for a problem: the driver code, the sample tests, the
 * checker, the limits and the version of the tests. The evaluator gets the hidden tests itself.
 */
async function fetchProblemDetails(problemId) {
    return fetchProblem(problemId, '');
}

/** The statement for participants of a contest, and `info` about the problem that only organizers may know. */
async function fetchContestProblem(problemId) {
    const { info, problem } = await fetchProblem(problemId, '/contest');
    return { info: contestProblemInfoSchema.parse(info), problem };
}

async function fetchProblem(problemId, path) {
    try {
        const uri = `${PROBLEM_ADMIN_SERVICE_URL}/internal/problems/${encodeURIComponent(problemId)}${path}`;
        const response = await problemClient.get(uri);
        return response.data.data;
    } catch(error) {
        if(error.response?.status === 404) {
            throw new NotFoundError('Problem', problemId);
        }
        logger.error({ err: error, problemId }, 'could not fetch the problem');
        throw new ServiceUnavailableError('problem service');
    }
}

/** In what the program of a project runs. Without a milestone, the whole program is meant. */
async function fetchProjectRunInfo(project, milestone) {
    try {
        const { data } = await problemClient.get(`${PROBLEM_ADMIN_SERVICE_URL}/internal/projects/${project}/run-info`, { params: { milestone } });
        return projectRunInfoSchema.parse(data.data);
    } catch(error) {
        if(error.response?.status === 404) throw new NotFoundError('Project', project);
        logger.error({ err: error, project }, 'could not fetch the project');
        throw new ServiceUnavailableError('problem service');
    }
}

/** What the rounds of an interview loop ask. */
async function fetchLoop(slug) {
    try {
        return loopSchema.parse((await problemClient.get(`${PROBLEM_ADMIN_SERVICE_URL}/internal/loops/${slug}`)).data.data);
    } catch(error) {
        if(error.response?.status === 404) throw new NotFoundError('Loop', slug);
        logger.error({ err: error, slug }, 'could not fetch the loop');
        throw new ServiceUnavailableError('problem service');
    }
}

/** Problems at random for an interview. There can be fewer than asked for. */
async function pickProblems(wanted) {
    try {
        const response = await problemClient.post(`${PROBLEM_ADMIN_SERVICE_URL}/internal/problems/pick`, wanted);
        return pickedProblemsSchema.parse(response.data.data);
    } catch(error) {
        logger.error({ err: error }, 'could not pick problems');
        throw new ServiceUnavailableError('problem service');
    }
}

/** About questions without code, whose keys only the problem service has. What it refuses is the fault of the user. */
async function askAboutQuestions(path, body) {
    try {
        return (await problemClient.post(`${PROBLEM_ADMIN_SERVICE_URL}/internal/questions/${path}`, body)).data.data;
    } catch(error) {
        const { status, data } = error.response ?? {};
        if(status === 404) throw new NotFoundError(path === 'pick' ? 'List' : 'Question', body.listId ?? '');
        if(status === 400) throw new BadRequestError(data.message);
        logger.error({ err: error }, 'could not ask about questions');
        throw new ServiceUnavailableError('problem service');
    }
}
const showQuestions = body => askAboutQuestions('show', body);
const checkAnswers = async body => checkedAnswersSchema.parse(await askAboutQuestions('check', body));
const pickQuestions = async body => pickedQuestionsSchema.parse(await askAboutQuestions('pick', body));

/** Shows the problems of a contest to everyone. Those that are public already stay as they are. */
async function publishReserved(ids) {
    await problemClient.post(`${PROBLEM_ADMIN_SERVICE_URL}/internal/problems/publish-reserved`, { ids });
}

/** The id of the daily problem of a day such as 2026-12-29. Undefined if there was none. */
async function fetchDailyProblem(date) {
    const response = await problemClient.get(`${PROBLEM_ADMIN_SERVICE_URL}/internal/daily/${date}`);
    return response.data.data.problemId;
}

module.exports = {
    checkAnswers,
    pickQuestions,
    showQuestions,
    fetchDailyProblem,
    fetchContestProblem,
    fetchLoop,
    pickProblems,
    publishReserved,
    fetchProblemDetails,
    fetchProjectRunInfo
}
