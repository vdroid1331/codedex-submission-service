async function checkHelp(req, res) {
    const data = await this.helpService.check(req.params.userId, req.query);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

async function getInterview(req, res) {
    const data = await this.helpService.checkInterview(req.params.userId, req.params.id, req.query.problemId);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

module.exports = { checkHelp, getInterview };
