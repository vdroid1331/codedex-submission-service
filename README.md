# CodeDex submission service

Accepts submissions, sends them to the evaluator through `SubmissionQueue`, and saves the verdicts that come back through `EvaluationQueue`. [codedex-infra](https://github.com/vdroid1331/codedex-infra) explains how to run it with the other services.

All routes but `/health` and `/activity` need an access token of the [auth service](https://github.com/vdroid1331/codedex-auth-service) in `Authorization: Bearer …`. It decides who the user is. Submissions and runs of others look as if they didn't exist, unless the user has `submission:read:any`.

| Route | What it does |
|---|---|
| `POST /api/v1/submissions` | Takes `problemId`, `language` and `code`. Answers with the submission's id, before it is judged |
| `GET /api/v1/submissions` | The user's own, newest first, without code. `problemId`, `status` and `language` narrow the list. `page` starts at 1 and `limit` can be up to 100. The answer has a `pagination` object with `page`, `limit`, `total` and `totalPages` |
| `GET /api/v1/submissions/:id` | The code and the status, and the verdict once there is one |
| `GET /api/v1/activity/:userId` | For everyone: submissions per day in the last year, and the solved problems, last one first, with `page` and `limit` |
| `POST /api/v1/runs` | Takes the same, and optionally `input`. Runs the code on that input, or on the sample tests, and answers with a run id. Nothing is saved |
| `GET /api/v1/runs/:id` | The output of a run, for 10 minutes |
| `GET /internal/users/:id/progress` | For the problem service: which problems the user solved or tried |
| `GET /health` | Whether MongoDB and Redis can be reached |

## Run it

You need Node.js 24, MongoDB and Redis.

    npm install
    cp .env.example .env
    npm start

Fill in `INTERNAL_API_KEY` in `.env` first, with the same value as in the other services.

`npm test` and `npm run lint` check the code. These need all services running, the sample problems, and an access token in `CHECK_TOKEN`: `npm run --silent cli -- check-token` in the auth service prints one.

| Command | What it checks |
|---|---|
| `npm run verdicts` | 29 programs with known verdicts |
| `npm run runs` | Runs on sample tests and on own inputs |
| `node scripts/recovery.js` | That a submission survives a crash of the evaluator. The file explains how |

## When something fails

- A submission is saved first and then queued. Every minute, submissions that have had no verdict for two minutes and are in no queue are queued again, up to three times.
- Only the first verdict of a submission is saved. If a job runs twice, the second result is ignored.
- `PENDING` means waiting, `RUNNING` means that the evaluator has started.
