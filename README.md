# CodeDex submission service

Accepts submissions, sends them to the evaluator through `SubmissionQueue`, and saves the verdicts that come back through `EvaluationQueue`. It also runs the contests, practice interviews, timed tests and loops, and saves the answers to questions. [codedex-infra](https://github.com/vdroid1331/codedex-infra) explains how to run it with the other services.

All routes but `/health`, `/activity`, `/ratings`, and looking at contests and standings need an access token of the [auth service](https://github.com/vdroid1331/codedex-auth-service) in `Authorization: Bearer …`. It decides who the user is. Submissions and runs of others look as if they didn't exist, unless the user has `submission:read:any`.

| Route | What it does |
|---|---|
| `POST /api/v1/submissions` | Takes `problemId`, `language` and `code`, and optionally a `contestId` or an `interviewId`. Answers with the submission's id, before it is judged |
| `GET /api/v1/submissions` | The user's own, newest first, without code. `problemId`, `status` and `language` narrow the list. `page` starts at 1 and `limit` can be up to 100. The answer has a `pagination` object with `page`, `limit`, `total` and `totalPages` |
| `GET /api/v1/submissions/:id` | The code and the status, and the verdict once there is one |
| `GET /api/v1/submissions/:id/ranking` | How the time and memory of an accepted submission compare with others: a histogram, and how many percent needed more |
| `GET /api/v1/activity/acceptance?problemIds=…` | For everyone: how many submissions of up to 100 problems were accepted, without contests. Counted again after a minute |
| `GET /api/v1/activity/:userId` | For everyone: submissions per day in the last year, streaks, languages, and the solved problems, last one first, with `page` and `limit` |
| `POST /api/v1/runs` | Takes the same, and optionally `input`. Runs the code on that input, or on the sample tests, and answers with a run id. Nothing is saved |
| `GET /api/v1/runs/:id` | The output of a run, for 10 minutes |
| `POST /api/v1/project-runs` | Takes `project` and `milestone`, and runs the tests of that milestone on the user's saved files. Without `milestone`, it runs the program. One at a time for each user: a second one gets a 409 |
| `GET /api/v1/project-runs/:id` | The result, for 10 minutes |
| `GET /internal/users/:id/progress` | For the problem service: which problems the user solved or tried |
| `GET /internal/users/:id/help` | For the AI service, with `submissionId` or `problemId`: the user's submission. Refuses it for problems of a contest that isn't over, also a virtual one of the user, and for everything during an interview |
| `GET /internal/users/:id/attempts/:attemptId`, `GET /internal/users/:id/stories/:storyId` | For the AI service: a written answer with its model answer, or a story. Only those of this user, and not during an interview |
| `GET /internal/users/:id/interviews/:interviewId` | For the AI interviewer: the time, the tries and the best code for each problem. Refuses it for problems of a contest that isn't over |
| `GET /internal/contests/:id/matches/:matchId` | For the AI service: two solutions that look alike, without names |
| `GET /health` | Whether MongoDB and Redis can be reached |

These are for the admin panel, below `/api/v1/admin`. Changes are written to the audit log of the auth service first, and don't happen if that fails:

| Route | Permission | What it does |
|---|---|---|
| `GET /submissions` | `submission:read:any` | Submissions of everyone, by user, problem, verdict, language and date |
| `POST /submissions/:id/rejudge` | `submission:rejudge` | Judges one again |
| `GET /rejudges/count`, `POST /rejudges`, `GET /rejudges` | `submission:rejudge` | Counts what would be judged again for a problem, does it, and shows how far it is |
| `GET /stats` | `queue:manage` | The numbers of the dashboard |
| `GET /queues`, `POST /queues/:name/pause`, `/resume`, `/retry` | `queue:manage` | The queues and evaluators |
| `GET /queues/:name/failed`, `POST /queues/:name/jobs/:jobId/retry` | `queue:manage` | Failed jobs and their errors |

## Contests

Below `/api/v1`. Guests can read contests, standings and ratings:

| Route | What it does |
|---|---|
| `GET /contests` | In pages. `list` is `current` or `past` |
| `GET /contests/:id` | One contest. Its problems are only in it after the start |
| `POST`, `DELETE /contests/:id/registration` | Joins, also while it runs, or leaves before the start |
| `POST /contests/:id/virtual` | Starts a virtual contest, once the real one is over |
| `GET /contests/:id/problems/:problemId` | A problem, for participants |
| `GET /contests/:id/standings` | In pages. With `virtual=true`, as they were after the same time, with the user in them |
| `GET /ratings`, `/ratings/:userId`, `/ratings/:userId/changes` | The best users, and the ratings of one |

With `contest:manage`, below `/api/v1/admin`:

| Route | What it does |
|---|---|
| `GET`, `POST /contests`, `GET`, `PUT`, `DELETE /contests/:id` | Contests, and drafts of them. Only drafts can be deleted |
| `PUT /contests/:id/published` | Shows it to everyone, or hides it again before the start |
| `POST /contests/:id/announcements` | A message to everyone in it |
| `GET /contests/:id/matches`, `GET`, `PUT /contests/:id/matches/:matchId` | Solutions that look alike, and the decision about them |
| `POST /contests/:id/ratings` | Changes the ratings, once all matches are decided |

- **Time** is always the server's. A submission counts for the moment it arrives, not for when it is judged.
- **Points:** more win. With the same points, the smaller penalty is ahead: the time of the last solved problem, and some minutes for each wrong try on a solved one.
- **Standings** are a Redis sorted set for paging and ranks. MongoDB has the results of each participant, so the set can always be made again.
- **Freeze:** in the last minutes there is a second set without new results. Everyone still sees their own. The ranking of a submission is refused until the end too, because it would tell how many others solved the problem.
- **The end:** `ContestQueue` looks every 5 seconds for contests that are over. Once everything is judged, it publishes the reserved problems, which then get their numbers, and compares the solutions.
- **Matches** are found with winnowing, like in MOSS, on code without names, texts, numbers and comments. Code that many share, and starter code, doesn't count. The program only suggests: a person looks at both solutions and decides.
- **Notifications:** participants are told 15 minutes before the start, and about announcements, being disqualified and their new rating. They go to the auth service through `NotificationQueue`.
- **Ratings** start at 1500 and change like on Codeforces. The changes of a contest are saved before they are applied, so a crash in between can't apply them twice.

## Practice interviews

Below `/api/v1`, and only for the user's own:

| Route | What it does |
|---|---|
| `GET /interviews` | In pages, newest first |
| `POST /interviews` | Starts one. Takes `kind` (`coding`, `sql`, `design`, `talk` or `page`), `minutes`, `count`, and optionally `difficulty` and, with `premium:use`, `company` |
| `GET /interviews/allowance` | How many more can be started, and which one is running |
| `GET /interviews/:id` | One, with what was solved. Once it is over, also with a score |
| `POST /interviews/:id/end` | Ends it early |

- **Problems** are random ones that the user hasn't solved, and never from a contest that isn't over.
- **One at a time:** a unique index allows only one open interview per user, even if two requests come at once.
- **Free** users can start 3 in 30 days. With premium, there is no limit.
- **Score:** a solved problem gives 70 of 100 points, up to 20 more for speed, and 10 without a wrong try. For others, passed tests give up to 30. It is computed from the submissions and not stored.
- **Pages** give 80 points for passing all tests, and up to 20 more for speed. Questions of the kind `talk` have no score.
- **System design** has one question and no score. The answer that is sent with the `interviewId` ends the interview, and the first one counts.

## Loops

All rounds of an interview. The problem service has the rounds of each loop, and here is how far a user is. Below `/api/v1`, and only for the user's own:

| Route | What it does |
|---|---|
| `GET /loop-runs` | In pages, newest first |
| `POST /loop-runs` | Starts one. Takes the `slug` of the loop. Loops of a company need `premium:use` |
| `GET /loop-runs/allowance` | How many more can be started, and which one is open |
| `GET /loop-runs/:id` | One, with the state of each round, and the report once it is over |
| `POST /loop-runs/:id/rounds/:index/start`, `.../skip` | The next round. The first has the index 0 |
| `POST /loop-runs/:id/end` | Ends it early |

- **A round is a timed test, an interview or both,** started with the same clock. The run only keeps their ids, so results are never saved twice.
- **Rounds come in order,** on any day. Only the clock inside a round runs.
- **One at a time:** a unique index allows only one open loop per user.
- **Free** users can start one in 30 days. Its interviews don't count against the 3 free ones.
- **Design and talks** have no score, and a wrong answer costs nothing in the tests of a loop.

## Answers and timed tests

Questions with options, a number or a text need no judge. Below `/api/v1`, and only for the user's own:

| Route | What it does |
|---|---|
| `GET /attempts` | The answers, in pages, newest first. `problemId` narrows them |
| `POST /attempts` | Takes `problemId`, `answer`, the `day` of the question, if it has one, and the `interviewId` in an interview, and says whether it is right. A right one comes with the explanation, a written one with the model answer. For a page, the answer says which tests passed in the browser, and brings no coins |
| `GET /attempts/:id` | One answer |
| `POST /attempts/:id/reveal` | Shows what is right after a wrong answer |
| `PUT /attempts/:id/checklist` | What the user ticked for a written answer |
| `GET /stories` | The user's stories for interviews, in pages, the last one changed first. `problemId` narrows them to one question |
| `POST /stories` | Takes `title`, the parts `situation`, `task`, `action`, `result` and `learned`, and the `problemIds` that it answers. A user can have 200 |
| `GET /stories/:id`, `PUT /stories/:id`, `DELETE /stories/:id` | One story. Only its owner can read it, no admin |
| `GET /assessments` | The timed tests, in pages, newest first |
| `POST /assessments` | Starts one, with random questions or those of a list |
| `GET /assessments/running` | The one that is running, if any |
| `GET /assessments/:id` | The questions and what was answered. Once it is over, also what was right, and the marks |
| `PUT /assessments/:id/answers` | Saves answers while it runs |
| `POST /assessments/:id/end` | Ends it early |

- **What is right** is only in the problem service. This service asks it for each answer, and while a test runs, it says nothing about right or wrong.
- **Looking first doesn't count:** after the right answer was shown, a right one counts from the next day on.
- **Written answers** are done, not solved, because nobody checks them. No answer brings coins. All of them count for the calendar, and right ones for streaks.
- **Designs** have a text for each step, the estimates and the drawing, which is the JSON of its shapes. The problem service checks the estimates, and never gets the drawing.
- **Questions that change every day** are checked with the numbers of their day. That can be today or yesterday, for those who began before midnight. An old answer is shown with what was asked then. A timed test uses the day it began.
- **Time** is the server's. A test that is over takes no answers, also if nobody ended it. Only one can run for each user: a unique index makes sure of that.
- **Marks** can be negative for wrong answers. A question without an answer never costs any.

## Run it

You need Node.js 24, MongoDB and Redis.

    npm install
    cp .env.example .env
    npm start

Fill in `INTERNAL_API_KEY` in `.env` first, with the same value as in the other services.

`npm run lint` checks the code. `npm test` skips the tests of the admin panel, of contests and of interviews unless it gets databases **that it may empty**:

    TEST_DB_URL=mongodb://127.0.0.1:27017/codedex_submissions_test TEST_REDIS_PORT=6379 npm test

These need all services running, the sample problems, and an access token in `CHECK_TOKEN`: `npm run --silent cli -- check-token` in the auth service prints one.

| Command | What it checks |
|---|---|
| `npm run verdicts` | 117 programs with known verdicts |
| `npm run runs` | Runs on sample tests and on own inputs |
| `node scripts/recovery.js` | That a submission survives a crash of the evaluator. The file explains how |

## Streaks and rankings

- Days that were filled in with coins count, too. They come from the auth service. Without it, streaks are shorter for a while, and everything else still works.
- A submission counts for the day it was in India, wherever the user is. The day comes from the time of the submission, so older ones follow the same rule. A streak is days in a row with an accepted submission. Today's can still be missing.
- A ranking compares with the best result of each other user for the same problem and language, so nobody counts twice. It needs at least 5 of them.
- **Coins:** an accepted submission goes into `DailyQueue`. If it solved the daily problem on its day, the auth service hears about it through `CoinQueue`, like about everyone in a rated contest. Both queues try again after an error.

## When something fails

- A submission is saved first and then queued. Every minute, submissions that have had no verdict for two minutes and are in no queue are queued again, up to three times.
- Only the first verdict of a submission is saved. If a job runs twice, the second result is ignored.
- Judging again has a lower priority than new submissions. The old verdict stays until there is a new one, and also if the judge fails.
- `PENDING` means waiting, `RUNNING` means that the evaluator has started.
