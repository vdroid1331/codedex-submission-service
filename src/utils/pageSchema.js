/** ?page= and ?limit= of a list, for the schema of a route. */
const pageSchema = {
    page: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 }
};

module.exports = pageSchema;
