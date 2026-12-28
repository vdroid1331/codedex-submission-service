// Checks that a submission survives a crash of the evaluator. The crash is up to the caller:
//   id=$(node scripts/recovery.js start)   returns once the program is running
//   kill the evaluator, and start it again
//   node scripts/recovery.js check $id     waits for the verdict, which has to be AC
const { findProblem, submit, waitForStatus, waitForVerdict } = require('./client');

// Correct, but takes a second for each test
const SLOW = `class Solution:
    def maxSubArray(self, nums):
        import time
        time.sleep(1)
        best = cur = nums[0]
        for x in nums[1:]:
            cur = max(cur + x, x)
            best = max(best, cur)
        return best`;

async function main([command, submissionId]) {
    if(command === 'start') {
        const { _id } = await findProblem('Maximum Subarray');
        const id = await submit(_id, 'PYTHON', SLOW);
        await waitForStatus(id, status => status === 'RUNNING');
        console.log(id);
    } else if(command === 'check' && submissionId) {
        const { status, passed, total } = await waitForVerdict(submissionId);
        console.log(`${status === 'AC' ? 'ok  ' : 'FAIL'} after a crash: ${status} (${passed}/${total})`);
        process.exitCode = status === 'AC' ? 0 : 1;
    } else {
        throw new Error('Usage: recovery.js start | recovery.js check <submission id>');
    }
}

// The connections of fetch would keep the script open for a while
main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
