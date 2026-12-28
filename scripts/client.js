// What the check scripts in this folder use to call the running services. They need an access
// token in CHECK_TOKEN. In codedex-auth-service: npm run --silent cli -- check-token
const { isJudged } = require('codedex-shared/contracts');

const { PORT, PROBLEM_ADMIN_SERVICE_URL } = require('../src/config/serverConfig');

const API_URL = `http://localhost:${PORT}/api/v1`;
const AUTHORIZATION = { authorization: `Bearer ${process.env.CHECK_TOKEN}` };

async function request(url, body) {
    const response = await fetch(url, body ? {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...AUTHORIZATION },
        body: JSON.stringify(body)
    } : { headers: AUTHORIZATION });
    const answer = await response.json();
    if(!response.ok) throw new Error(`${response.status} from ${url}: ${answer.message}`);
    return answer.data;
}

async function findProblem(title) {
    for(let page = 1; ; page++) {
        const problems = await request(`${PROBLEM_ADMIN_SERVICE_URL}/api/v1/problems?limit=100&page=${page}`);
        const problem = problems.find(problem => problem.title === title);
        if(problem) return problem;
        if(problems.length === 0) throw new Error('Run "npm run seed" in code-dex-problem-service first');
    }
}

/** Asks for a result until `isDone` accepts it. */
async function waitFor(path, isDone) {
    const deadline = Date.now() + 120000;
    while(Date.now() < deadline) {
        const result = await request(`${API_URL}/${path}`);
        if(isDone(result)) return result;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`No result for ${path} after 2 minutes`);
}

async function submit(problemId, language, code) {
    const { submissionId } = await request(`${API_URL}/submissions`, { problemId, language, code });
    return submissionId;
}

const waitForStatus = (submissionId, isDone) => waitFor(`submissions/${submissionId}`, ({ status }) => isDone(status));
const waitForVerdict = submissionId => waitForStatus(submissionId, isJudged);

async function judge(problemId, language, code) {
    return waitForVerdict(await submit(problemId, language, code));
}

async function run(problemId, language, code, input) {
    const { runId } = await request(`${API_URL}/runs`, { problemId, language, code, input });
    return waitFor(`runs/${runId}`, ({ status }) => status !== 'PENDING');
}

module.exports = { findProblem, judge, run, submit, waitForStatus, waitForVerdict };
