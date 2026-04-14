import { Elysia } from 'elysia';
import { randomUUID } from 'node:crypto';
import { requestContext } from '../config/logger';

export const requestId = new Elysia({ name: 'request-id' })
  .derive({ as: 'global' }, ({ request }) => {
    const id = request.headers.get('x-request-id') ?? randomUUID();
    return { requestId: id };
  })
  .onBeforeHandle({ as: 'global' }, ({ requestId, set }) => {
    set.headers['x-request-id'] = requestId;
  })
  .onRequest(({ request }) => {
    const id = request.headers.get('x-request-id') ?? randomUUID();
    requestContext.enterWith({ requestId: id });
  });
