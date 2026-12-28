const { createRunSchema } = require('codedex-shared/contracts');
const { parseBody } = require('codedex-shared/server');

async function createRun(req, res) {
    const response = await this.runService.addRun({ ...parseBody(createRunSchema, req.body), userId: req.user.id });
    return res.status(202).send({
        error: {},
        data: response,
        success: true,
        message: 'Queued the run successfully'
    })
}

async function getRun(req, res) {
    const response = await this.runService.getResultFor(req.user, req.params.id);
    return res.send({
        error: {},
        data: response,
        success: true,
        message: 'Fetched the run successfully'
    })
}

module.exports = {
    createRun,
    getRun
};
