// Submits programs with a known verdict through the public API and checks what
// gets saved. All services have to be running, and the sample problem seeded.
const { PORT, PROBLEM_ADMIN_SERVICE_URL } = require('../src/config/serverConfig');

const SUBMISSIONS_URL = `http://localhost:${PORT}/api/v1/submissions`;
const PROBLEM_TITLE = 'Maximum Subarray';

const cpp = (body) => `class Solution {\npublic:\n    int maxSubArray(vector<int>& nums) {\n${body}\n    }\n};`;
const java = (body) => `class Solution {\n    public int maxSubArray(int[] nums) {\n${body}\n    }\n}`;
const python = (body) => `class Solution:\n    def maxSubArray(self, nums):\n${body.split('\n').map(line => `        ${line}`).join('\n')}`;

const kadaneCpp = 'int best = nums[0], cur = 0; for (int x : nums) { cur = max(cur + x, x); best = max(best, cur); } return best;';
const kadaneJava = 'int best = nums[0], cur = 0; for (int x : nums) { cur = Math.max(cur + x, x); best = Math.max(best, cur); } return best;';
const kadanePython = 'best, cur = nums[0], 0\nfor x in nums:\n    cur = max(cur + x, x)\n    best = max(best, cur)\nreturn best';

// [name, language, expected verdict, code, expected number of passed tests]
const cases = [
    ['correct', 'CPP', 'AC', cpp(kadaneCpp)],
    ['correct', 'JAVA', 'AC', java(kadaneJava)],
    ['correct', 'PYTHON', 'AC', python(kadanePython)],

    ['passes only test 1', 'CPP', 'WA', cpp('return 6;'), 1],
    ['passes only test 1', 'JAVA', 'WA', java('return 6;'), 1],
    ['passes only test 1', 'PYTHON', 'WA', python('return 6'), 1],

    ['infinite loop', 'CPP', 'TLE', cpp('volatile int x = 0; while (true) x = x + 1; return 0;')],
    ['infinite loop', 'JAVA', 'TLE', java('int x = 0; while (x >= 0) x = (x + 1) % 7; return x;')],
    ['infinite loop', 'PYTHON', 'TLE', python('while True: pass')],

    ['uses too much memory', 'CPP', 'MLE', cpp('vector<string> v; while (true) v.push_back(string(1 << 20, 120)); return 0;')],
    ['uses too much memory', 'JAVA', 'MLE', java('List<int[]> l = new ArrayList<>(); while (l.size() >= 0) l.add(new int[1 << 18]); return 0;')],
    ['uses too much memory', 'PYTHON', 'MLE', python('l = []\nwhile True: l.append(bytearray(1 << 20))')],

    ['crashes', 'CPP', 'RE', cpp('throw 1;')],
    ['crashes', 'JAVA', 'RE', java('return nums[nums.length];')],
    ['crashes', 'PYTHON', 'RE', python('return nums[len(nums)]')],

    ['syntax error', 'CPP', 'CE', cpp('return 0')],
    ['syntax error', 'JAVA', 'CE', java('return 0')],
    ['syntax error', 'PYTHON', 'CE', python('return (0')],

    ['logs to stderr', 'CPP', 'AC', cpp(`cerr << "debug"; ${kadaneCpp}`)],
    ['logs to stderr', 'JAVA', 'AC', java(`System.err.println("debug"); ${kadaneJava}`)],
    ['logs to stderr', 'PYTHON', 'AC', python(`import sys\nprint("debug", file=sys.stderr)\n${kadanePython}`)],

    ['single quotes in code', 'PYTHON', 'AC', python(`s = 'it"s $(whoami) \`id\`'\n${kadanePython}`)],
    ['prints forever', 'PYTHON', 'RE', python('while True: print("x" * 1000)')],
    ['fork bomb', 'PYTHON', 'TLE', python('import os\nwhile True:\n    try: os.fork()\n    except OSError: pass')],
    ['is not root', 'PYTHON', 'AC', python(`import os\nassert os.getuid() != 0\n${kadanePython}`)],
    // Passes only if every connection attempt fails
    ['has no network', 'PYTHON', 'AC', python(`import socket\ntry:\n    socket.create_connection(("1.1.1.1", 53), timeout=1)\nexcept OSError: pass\nelse: raise Exception("connected")\n${kadanePython}`)]
];

async function request(url, options) {
    const response = await fetch(url, options);
    const body = await response.json();
    if(!response.ok) throw new Error(`${response.status} from ${url}: ${body.message}`);
    return body.data;
}

async function findProblem(title) {
    for(let page = 1; ; page++) {
        const problems = await request(`${PROBLEM_ADMIN_SERVICE_URL}/api/v1/problems?limit=100&page=${page}`);
        const problem = problems.find(problem => problem.title === title);
        if(problem || problems.length === 0) return problem;
    }
}

async function judge(problemId, language, code) {
    const { submissionId } = await request(SUBMISSIONS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'verdict-script', problemId, language, code })
    });
    const deadline = Date.now() + 120000;
    while(Date.now() < deadline) {
        const result = await request(`${SUBMISSIONS_URL}/${submissionId}`);
        if(result.status !== 'PENDING') return result;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`No verdict for ${submissionId} after 2 minutes`);
}

async function main() {
    const problem = await findProblem(PROBLEM_TITLE);
    if(!problem) throw new Error(`Run "npm run seed" in code-dex-problem-service first`);

    const results = await Promise.all(cases.map(async ([name, language, expected, code, passed]) => {
        const result = await judge(problem._id, language, code);
        const ok = result.status === expected && (passed === undefined || result.passed === passed);
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${language.padEnd(6)} ${name}: ${result.status} (${result.passed}/${result.total}, ${result.timeMs} ms)`);
        if(!ok) console.log(`     expected ${expected}. ${result.message}`);
        return ok;
    }));

    const failures = results.filter(ok => !ok).length;
    console.log(`\n${results.length - failures} of ${results.length} as expected`);
    process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
