const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Fetched successfully', ...rest });

async function listSubmissions(req, res) {
    const { submissions, pagination } = await this.historyService.list(req.user.id, req.query);
    return res.send(ok(submissions, { pagination }));
}

async function getActivity(req, res) {
    const { activity, pagination } = await this.historyService.getActivity(req.params.userId, req.query);
    return res.send(ok(activity, { pagination }));
}

async function getRanking(req, res) {
    return res.send(ok(await this.historyService.getRanking(req.user, req.params.id)));
}

async function getAcceptance(req, res) {
    return res.send(ok(await this.historyService.getAcceptance(req.query.problemIds.split(','))));
}

async function getProgress(req, res) {
    return res.send(ok(await this.historyService.getProgress(req.params.userId)));
}

module.exports = { listSubmissions, getAcceptance, getActivity, getProgress, getRanking };
