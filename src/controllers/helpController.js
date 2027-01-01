async function checkHelp(req, res) {
    const data = await this.helpService.check(req.params.userId, req.query);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

async function getInterview(req, res) {
    const data = await this.helpService.checkInterview(req.params.userId, req.params.id, req.query.problemId);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

async function getAnswer(req, res) {
    const data = await this.helpService.getAnswer(req.params.userId, req.params.id);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

async function getStory(req, res) {
    const data = await this.helpService.getStory(req.params.userId, req.params.id);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

module.exports = { checkHelp, getAnswer, getInterview, getStory };
