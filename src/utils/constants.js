module.exports = {
    // Keep in sync with codeStubs.language in code-dex-problem-service
    LANGUAGES: ['CPP', 'JAVA', 'PYTHON'],

    // Keep in sync with Verdict in code-dex-evaluator-service.
    // CE is a compile error, IE means the judge itself failed.
    SUBMISSION_STATUSES: ['PENDING', 'AC', 'WA', 'TLE', 'MLE', 'RE', 'CE', 'IE']
}
