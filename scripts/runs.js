// Runs programs without submitting them, and checks the results. All services have to be
// running, and the sample problems seeded.
const assert = require('node:assert');

const { TABLE_LANGUAGES } = require('codedex-shared/contracts');

const { findProblem, run } = require('./client');

const python = body => `class Solution:\n    def maxSubArray(self, nums):\n        ${body}`;

const checks = {
    'the sample tests, with what the program prints': async ({ _id }) => {
        const { status, cases } = await run(_id, 'PYTHON', python('print("debug", file=sys.stderr); return 6'));
        assert.strictEqual(status, 'DONE');
        assert.ok(cases.length > 1);
        const [first, second] = cases;
        assert.deepStrictEqual([first.verdict, first.output, first.expected, first.error], ['AC', '6\n', '6', 'debug\n']);
        assert.strictEqual(second.verdict, 'WA');
    },
    'an input of the user': async ({ _id }) => {
        const { cases } = await run(_id, 'PYTHON', python('return sum(nums)'), '3\n1 2 3');
        assert.strictEqual(cases.length, 1);
        assert.deepStrictEqual([cases[0].output, cases[0].verdict, cases[0].expected], ['6\n', undefined, undefined]);
    },
    'an input the program cannot read': async ({ _id }) => {
        const { cases } = await run(_id, 'PYTHON', python('return 1'), '2\none two');
        assert.strictEqual(cases[0].verdict, 'RE');
        assert.match(cases[0].error, /ValueError/);
    },
    'a compile error': async ({ _id }) => {
        const { status, message, cases } = await run(_id, 'PYTHON', python('return (1'));
        assert.deepStrictEqual([status, cases], ['CE', []]);
        assert.match(message, /solution\.py/);
    },
    'a program that has to be stopped ends the run': async ({ _id }) => {
        const { status, cases } = await run(_id, 'PYTHON', python('while True: pass'));
        assert.deepStrictEqual([status, cases.map(({ verdict }) => verdict)], ['DONE', ['TLE']]);
    },
    'too much output': async ({ _id }) => {
        const { cases } = await run(_id, 'PYTHON', python('while True: print("x" * 1000)'));
        assert.deepStrictEqual([cases[0].verdict, cases[0].error], ['RE', 'Too much output']);
        assert.ok(cases[0].output.length < 11000);
    }
};

async function checkTables() {
    const { _id } = await findProblem('Customers Who Never Ordered');
    const code = { SQL: 'SELECT * FROM t;', MYSQL: 'SELECT * FROM t;', PANDAS: 'def solve(t): return t' };
    await Promise.all(TABLE_LANGUAGES.map(async language => {
        const { cases } = await run(_id, language, code[language], "CREATE TABLE t AS SELECT 1 AS a, NULL AS b, 'x,y' AS c;");
        assert.strictEqual(cases[0].output, 'a,b,c\n1,NULL,"x,y"\n', language);
        const broken = await run(_id, language, code[language], 'CREATE TABEL t;');
        assert.match(broken.cases[0].error, /The tables could not be made/, language);
    }));
}

async function main() {
    checks['tables of the user, in all three languages'] = checkTables;
    const problem = await findProblem('Maximum Subarray');
    const results = await Promise.all(Object.entries(checks).map(async ([name, check]) => {
        try {
            await check(problem);
            console.log(`ok   ${name}`);
            return true;
        } catch(error) {
            console.log(`FAIL ${name}: ${error.message}`);
            return false;
        }
    }));
    process.exitCode = results.every(Boolean) ? 0 : 1;
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
