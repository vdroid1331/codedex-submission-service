const ok = (data, rest) => ({ error: {}, data, success: true, message: 'Fetched successfully', ...rest });

async function listSubmissions(req, res) {
    const { submissions, next } = await this.historyService.list(req.user.id, req.query);
    return res.send(ok(submissions, { next }));
}

async function getActivity(req, res) {
    return res.send(ok(await this.historyService.getActivity(req.params.userId)));
}

async function getProgress(req, res) {
    return res.send(ok(await this.historyService.getProgress(req.params.userId)));
}

module.exports = { listSubmissions, getActivity, getProgress };
