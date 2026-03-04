Add a new REST API endpoint to the Multi-Agent Brain server.

Add the route in `src/server.ts` following the existing patterns:
1. Use typed Fastify generics for Params/Querystring
2. Query through repository modules
3. Add tests using `fastify.inject()` in `tests/server.test.ts`
4. Run `npm test` to verify

Endpoint: $ARGUMENTS
