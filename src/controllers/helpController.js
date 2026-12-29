async function checkHelp(req, res) {
    const data = await this.helpService.check(req.params.userId, req.query);
    return res.send({ error: {}, data, success: true, message: 'Checked successfully' });
}

module.exports = { checkHelp };
