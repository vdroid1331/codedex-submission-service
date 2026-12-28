const BaseError = require('./baseError');
const { StatusCodes } = require('http-status-codes');

class ServiceUnavailableError extends BaseError {
    constructor(serviceName) {
        super('ServiceUnavailable', StatusCodes.SERVICE_UNAVAILABLE, `The ${serviceName} is not available right now`, {});
    }
}

module.exports = ServiceUnavailableError;
