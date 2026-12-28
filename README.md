# CodeDex submission service

Accepts submissions, sends them to the evaluator through `SubmissionQueue`, and saves the verdicts that come back through `EvaluationQueue`. [codedex-infra](https://github.com/vdroid1331/codedex-infra) explains how to run it with the other services.

| Route | What it does |
|---|---|
| `POST /api/v1/submissions` | Takes `userId`, `problemId`, `language` and `code`. Answers with the submission's id, before it is judged |
| `GET /api/v1/submissions/:id` | The status, and the verdict once there is one |
| `GET /health` | Whether MongoDB and Redis can be reached |

## Run it

You need Node.js 24, MongoDB and Redis.

    npm install
    cp .env.example .env
    npm start

Fill in `INTERNAL_API_KEY` in `.env` first, with the same value as in the problem and socket services.

`npm test` and `npm run lint` check the code. `npm run verdicts` submits 26 programs with known verdicts. All services have to be running.
