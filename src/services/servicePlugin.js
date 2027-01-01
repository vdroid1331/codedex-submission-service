const { AI_QUEUE, COIN_QUEUE, EVALUATION_QUEUE, NOTIFICATION_QUEUE, PROJECT_RUN_QUEUE, RUN_QUEUE, SUBMISSION_QUEUE, VALIDATION_QUEUE } = require('codedex-shared/contracts');
const { createAuditor, createSettingsReader } = require('codedex-shared/server');
const fastifyPlugin = require('fastify-plugin');

const { fetchFilledDays } = require('../apis/authApi');
const { checkAnswers, fetchContestProblem, fetchLoop, fetchProblemDetails, fetchProjectRunInfo, pickProblems, pickQuestions, publishReserved, showQuestions } = require('../apis/problemAdminApi');
const { sendToUser } = require('../apis/socketApi');
const logger = require('../config/logger');
const redis = require('../config/redisConfig');
const { AUTH_SERVICE_URL, INTERNAL_API_KEY } = require('../config/serverConfig');
const { addProjectRunJob, getProjectRunJob } = require('../producers/projectRunQueueProducer');
const { addRunJob, getRunJob } = require('../producers/runQueueProducer');
const { addRejudgeJobs, addSubmissionJob, retryLostJob } = require('../producers/submissionQueueProducer');
const aiQueue = require('../queues/aiQueue');
const { coinQueue, queueDailyCheck, sendCoins } = require('../queues/coinQueue');
const { CONTEST_QUEUE, contestQueue, queueCompare, queueRatings } = require('../queues/contestQueue');
const evaluationQueue = require('../queues/evaluationQueue');
const { notificationQueue, notify, sendNotifications } = require('../queues/notificationQueue');
const projectRunQueue = require('../queues/projectRunQueue');
const { queueRejudge, queueRetryAll, REJUDGE_QUEUE, rejudgeQueue } = require('../queues/rejudgeQueue');
const runQueue = require('../queues/runQueue');
const submissionQueue = require('../queues/submissionQueue');
const validationQueue = require('../queues/validationQueue');
const AdminService = require('./adminService');
const AssessmentService = require('./assessmentService');
const AttemptService = require('./attemptService');
const ContestAdminService = require('./contestAdminService');
const ContestJobs = require('./contestJobs');
const { ContestService } = require('./contestService');
const HelpService = require('./helpService');
const HistoryService = require('./historyService');
const InterviewService = require('./interviewService');
const ProjectRunService = require('./projectRunService');
const LoopService = require('./loopService');
const QueueService = require('./queueService');
const RatingService = require('./ratingService');
const RejudgeService = require('./rejudgeService');
const RunService = require('./runService');
const StandingsService = require('./standingsService');
const StoryService = require('./storyService');
const SubmissionService = require('./submissionService');

async function servicePlugin(fastify, options) {
    const { submissionRepository, adminRepository, contestRepository, interviewRepository, attemptRepository, assessmentRepository, loopRunRepository, storyRepository } = fastify;
    const readSettings = createSettingsReader(redis);
    const audit = createAuditor({ url: AUTH_SERVICE_URL, key: INTERNAL_API_KEY, logger });

    const standingsService = new StandingsService({ contestRepository, redis });
    const contestService = new ContestService({ contestRepository, standingsService, fetchContestProblem });
    const historyService = new HistoryService({ submissionRepository, attemptRepository, getOpenContests: () => contestRepository.getOpenIds(), fetchFilledDays });
    const getSolved = async userId => (await historyService.getProgress(userId)).solved;
    const interviewService = new InterviewService({
        interviewRepository,
        pickProblems,
        // Designs are never solved, only done
        getSolved: async userId => {
            const { solved, done } = await historyService.getProgress(userId);
            return [...solved, ...done];
        },
        getSecretProblems: () => contestRepository.getOpenProblemIds(),
        checkNotInContest: (user, problemId) => contestService.checkEntry(user, { problemId }),
        showQuestions,
        getAttempt: (userId, id) => attemptRepository.get(userId, id)
    });
    const attemptService = new AttemptService({ attemptRepository, assessmentRepository, checkAnswers, showQuestions, readSettings, interviews: interviewService });
    fastify.decorate('attemptService', attemptService);
    const assessmentService = new AssessmentService({
        assessmentRepository, pickQuestions, checkAnswers, showQuestions, getSolved, readSettings,
        addAttempts: (assessment, checked) => attemptService.addAssessment(assessment, checked)
    });
    fastify.decorate('assessmentService', assessmentService);
    fastify.decorate('loopService', new LoopService({ loopRunRepository, interviewRepository, assessmentRepository, interviewService, assessmentService, fetchLoop }));
    const checkEntry = (user, code, options) => (code.interviewId ? interviewService : contestService).checkEntry(user, code, options);
    const updateStandings = participantId => standingsService.update(participantId);
    fastify.decorate('interviewService', interviewService);
    fastify.decorate('contestService', contestService);
    fastify.decorate('ratingService', new RatingService({ contestRepository }));
    fastify.decorate('contestAdminService', new ContestAdminService({ contestRepository, standingsService, fetchContestProblem, queueRatings, audit, notify }));
    fastify.decorate('contestJobs', new ContestJobs({
        contestRepository, standingsService, fetchProblemDetails, publishReserved, queueCompare, queueRatings, sendNotifications, sendCoins
    }));

    fastify.decorate('submissionService', new SubmissionService({
        submissionRepository,
        fetchProblemDetails,
        addSubmissionJob,
        retryLostJob,
        sendToUser,
        readSettings,
        checkEntry,
        updateStandings,
        queueDailyCheck
    }));
    fastify.decorate('storyService', new StoryService({ storyRepository }));
    fastify.decorate('historyService', historyService);
    fastify.decorate('helpService', new HelpService({
        submissionRepository, contestRepository, interviewRepository, interviewService, attemptRepository, storyRepository, showQuestions
    }));
    fastify.decorate('runService', new RunService({ fetchProblemDetails, addRunJob, getRunJob, readSettings, checkEntry }));

    fastify.decorate('projectRunService', new ProjectRunService({ fetchProjectRunInfo, addProjectRunJob, getProjectRunJob, readSettings }));

    const rejudgeService = new RejudgeService({ adminRepository, fetchProblemDetails, addSubmissionJobs: addRejudgeJobs, queueRejudge, audit, updateStandings, queueDailyCheck });
    const queueService = new QueueService({
        queues: {
            [SUBMISSION_QUEUE]: submissionQueue,
            [RUN_QUEUE]: runQueue,
            [PROJECT_RUN_QUEUE]: projectRunQueue,
            [EVALUATION_QUEUE]: evaluationQueue,
            [VALIDATION_QUEUE]: validationQueue,
            [REJUDGE_QUEUE]: rejudgeQueue,
            [CONTEST_QUEUE]: contestQueue,
            [NOTIFICATION_QUEUE]: notificationQueue,
            [COIN_QUEUE]: coinQueue,
            [AI_QUEUE]: aiQueue
        },
        redis, rejudgeService, queueRetryAll, audit
    });
    fastify.decorate('rejudgeService', rejudgeService);
    fastify.decorate('queueService', queueService);
    fastify.decorate('adminService', new AdminService({ adminRepository, countWaiting: () => queueService.countWaiting() }));
}

module.exports = fastifyPlugin(servicePlugin);
