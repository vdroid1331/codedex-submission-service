const { createSubmissionSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

async function createSubmission(req, res) {
    const response = await this.submissionService.addSubmission({ ...parseBody(createSubmissionSchema, req.body), userId: req.user.id });
    return res.status(201).send({
        error: {},
        data: response,
        success: true,
        message: 'Created submission successfully'
    })
}

async function getSubmission(req, res) {
    const response = await this.submissionService.getResultFor(req.user, req.params.id);
    return res.send({
        error: {},
        data: response,
        success: true,
        message: 'Fetched submission successfully'
    })
}

module.exports =  {
    createSubmission,
    getSubmission
};
