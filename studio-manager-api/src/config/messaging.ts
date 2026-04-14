import { Client, Consumer, Partitioning, PollingStrategy } from 'apache-iggy';
import { env } from './env';
import { logger } from './logger';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EventEnvelope<T = unknown> {
  id: string;
  type: string;
  payload: T;
  timestamp: string;
}

export interface ConsumerOptions {
  streamName: string;
  topicName: string;
  /** Milliseconds between polls (default: 1000) */
  pollInterval?: number;
  handler: (envelope: EventEnvelope) => Promise<void>;
}

// ─── Singleton ────────────────────────────────────────────────────────────────

let _client: Client | null = null;

export function getMessaging(): Client | null {
  return _client;
}

export async function connectMessaging(): Promise<void> {
  if (!env.IGGY_ENABLED) {
    logger.info('Iggy is disabled');
    return;
  }

  const [host, port] = env.IGGY_TCP_URL.split(':');

  try {
    logger.info({ tcpUrl: env.IGGY_TCP_URL }, 'Connecting to Iggy');

    const client = new Client({
      transport: 'TCP',
      options: {
        host,
        port: parseInt(port, 10),
      },
      reconnect: {
        enabled: true,
        interval: 5000,
        maxRetries: 1,
      },
      heartbeatInterval: 5000,
      credentials: {
        username: env.IGGY_USERNAME,
        password: env.IGGY_PASSWORD,
      },
    });

    _client = client;
    // Force connect + login eagerly. The apache-iggy client defers login until
    // "first command" — in practice the first message.send() can hang forever
    // with no resolve and no reject, silently swallowing fire-and-forget
    // publishes. ping() triggers the lazy connect so failures surface here.
    try {
      await client.system.ping();
      logger.info('Iggy connected and authenticated');
    } catch (pingErr) {
      logger.error({ err: pingErr }, 'Iggy ping failed at startup — publishes will hang. Disabling client.');
      _client = null;
    }
  } catch (err) {
    logger.warn({ err }, 'Iggy not available — messaging disabled');
  }
}

export async function disconnectMessaging(): Promise<void> {
  _client = null;
}

// ─── Stream / Topic helpers ───────────────────────────────────────────────────

export async function ensureStreamAndTopic(
  streamName: string,
  topicName: string,
  partitions = 1,
): Promise<void> {
  if (!env.IGGY_ENABLED || !_client) return;
  try {
    await _client.system.ping();
    const stream = await _client.stream.ensure(streamName);
    logger.info({ stream: streamName, id: stream.id }, 'Stream ensured');
    const topic = await _client.topic.ensure(stream.id, topicName, partitions, 1);
    logger.info({ topic: topicName, id: topic.id }, 'Topic ensured');
  } catch (err) {
    logger.warn({ err, streamName, topicName }, 'Failed to ensure stream/topic');
  }
}

// ─── Event helpers ────────────────────────────────────────────────────────────

/**
 * Publish a typed event envelope. Fire-and-forget — never throws.
 * Silently skips if Iggy is disabled or not connected.
 */
export function publishEvent<T>(
  streamName: string,
  topicName: string,
  eventType: string,
  payload: T,
): void {
  if (!env.IGGY_ENABLED || !_client) {
    logger.warn({ eventType, iggyEnabled: env.IGGY_ENABLED, hasClient: !!_client }, 'publishEvent skipped — iggy disabled or not connected');
    return;
  }

  const envelope: EventEnvelope<T> = {
    id: crypto.randomUUID(),
    type: eventType,
    payload,
    timestamp: new Date().toISOString(),
  };

  const messageBuffer = Buffer.from(JSON.stringify(envelope), 'utf-8');

  // Fire-and-forget — do not await. Wrap in a 5s timeout race because the
  // apache-iggy TCP send can hang indefinitely on connection issues, which
  // would silently swallow the publish. The race guarantees a log either way.
  logger.info({ eventType, streamName, topicName, envelopeId: envelope.id }, 'publishEvent sending');
  const sendPromise = _client.message.send({
    streamId: streamName,
    topicId: topicName,
    partition: Partitioning.Balanced,
    messages: [{ id: Date.now(), headers: [], payload: messageBuffer }],
  });
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('publishEvent timed out after 5s')), 5000),
  );
  Promise.race([sendPromise, timeoutPromise])
    .then(() => {
      logger.info({ eventType, envelopeId: envelope.id }, 'publishEvent sent OK');
    })
    .catch((err) => {
      logger.warn({ eventType, err: (err as Error)?.message ?? err }, 'Failed to publish event');
    });
}

/**
 * Start a polling consumer loop.
 * Designed for a dedicated consumer process (src/consumer/index.ts).
 * Stops gracefully on SIGINT / SIGTERM.
 * Returns a stop() function.
 */
export function startConsumer(options: ConsumerOptions): () => void {
  const { streamName, topicName, pollInterval = 1000, handler } = options;
  let running = true;
  let timeout: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    running = false;
    if (timeout) clearTimeout(timeout);
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  async function poll(): Promise<void> {
    if (!running || !_client) return;

    try {
      const polledMessages = await _client.message.poll({
        streamId: streamName,
        topicId: topicName,
        consumer: Consumer.Single,
        partitionId: 0,
        pollingStrategy: PollingStrategy.Next,
        count: 10,
        autocommit: true,
      });

      if (polledMessages?.messages.length) {
        logger.info({ count: polledMessages.messages.length }, 'Received messages');
        for (const message of polledMessages.messages) {
          try {
            const envelope = JSON.parse(
              Buffer.from(message.payload).toString('utf-8'),
            ) as EventEnvelope;
            await handler(envelope);
          } catch (err) {
            logger.error({ err }, 'Failed to handle message');
          }
        }
      }
    } catch (err) {
      logger.error({ err }, 'Consumer poll error');
    }

    if (running) {
      timeout = setTimeout(poll, pollInterval);
    }
  }

  poll();
  return stop;
}
