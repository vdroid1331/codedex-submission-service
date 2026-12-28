const BaseError = require('./baseError');
const { StatusCodes } = require('http-status-codes');

class NotFoundError extends BaseError {
    constructor(resourceName, resourceValue) {
        super('NotFound', StatusCodes.NOT_FOUND, `${resourceName} ${resourceValue} not found`, { resourceName, resourceValue });
    }
}

module.exports = NotFoundError;
