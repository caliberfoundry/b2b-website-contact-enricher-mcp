import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { Actor, log } from 'apify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { enrichCompanyDomain } from './enricher.js';
import { createEnricherMcpServer } from './mcpServer.js';

const ActorInputSchema = z.object({
  domains: z.array(z.string().min(3)).min(1).max(200),
  crawlContactPages: z.boolean().optional().default(true),
  verifyMx: z.boolean().optional().default(true),
  checkLlmsTxt: z.boolean().optional().default(true),
  timeoutMs: z.number().int().min(1000).max(30000).optional().default(8000),
});

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 1024 * 1024) throw new Error('Request payload exceeds 1MB limit');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : undefined;
}

/**
 * Starts the Apify Standby Server Actor HTTP listener at /mcp with multi-tenant PPE billing.
 */
export async function startStandbyEnricherMcpServer(options?: {
  port?: number;
  allowPrivateHosts?: boolean;
  chargeFn?: (requestId?: string) => Promise<{ allowed: boolean; reason?: string }>;
}): Promise<{ httpServer: http.Server; port: number; close: () => Promise<void> }> {
  const targetPort = options?.port ?? (Actor.config.get('standbyPort') || 8080);

  const chargeFn =
    options?.chargeFn ??
    (async (requestId?: string) => {
      const pricingInfo = Actor.getChargingManager().getPricingInfo();
      if (!pricingInfo.isPayPerEvent) return { allowed: true };
      const result = await Actor.charge({
        eventName: 'domain-enriched',
        count: 1,
        requestId,
        idempotencyKey: requestId ? `req-${requestId}-${crypto.randomUUID()}` : crypto.randomUUID(),
      });
      return result.chargedCount < 1
        ? { allowed: false, reason: 'Pay-per-event budget limit reached.' }
        : { allowed: true };
    });

  const httpServer = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers['x-apify-container-server-readiness-probe']) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Readiness probe OK\n');
      return;
    }
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', mode: 'standby-mcp' }));
      return;
    }
    if (reqUrl.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found', expectedMcpPath: '/mcp' }));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'method_not_allowed', message: 'Standby /mcp expects POST JSON-RPC.' }));
      return;
    }

    const reqIdHdr = req.headers['x-actor-request-id'] ?? req.headers['x-apify-request-id'];
    const apifyRequestId = Array.isArray(reqIdHdr) ? reqIdHdr[0] : reqIdHdr;

    try {
      const parsedBody = await readJsonBody(req);
      const server = createEnricherMcpServer({
        allowPrivateHosts: options?.allowPrivateHosts ?? process.env.ALLOW_PRIVATE_FETCH === 'true',
        onBillableDomain: () => chargeFn(apifyRequestId),
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (err) {
      log.error('Standby B2B enricher MCP request failed', { error: err instanceof Error ? err.message : String(err) });
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'internal_error' }));
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(targetPort, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });

  const addr = httpServer.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : targetPort;
  return {
    httpServer,
    port: boundPort,
    close: () => new Promise<void>((resolve, reject) => httpServer.close((e) => (e ? reject(e) : resolve()))),
  };
}

/**
 * Executes batch domain enrichment with PPE billing, pushing Dataset rows and writing SUMMARY.
 */
export async function runBatchEnrichment(
  rawInput: unknown,
  allowPrivateHosts = false
): Promise<{ enriched: number; stoppedByBudget: boolean }> {
  const inputObj = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {};
  const parsed = ActorInputSchema.parse({
    ...inputObj,
    domains:
      Array.isArray(inputObj.domains) && inputObj.domains.length > 0
        ? inputObj.domains
        : ['apify.com', 'caliberfoundry.com'],
  });

  const isPayPerEvent = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let enriched = 0;
  let stoppedByBudget = false;

  for (const domainOrUrl of parsed.domains) {
    let limitReached = false;
    if (isPayPerEvent) {
      const charge = await Actor.charge({
        eventName: 'domain-enriched',
        count: 1,
        idempotencyKey: `dom-${crypto.createHash('sha256').update(domainOrUrl).digest('hex').slice(0, 14)}-${enriched}`,
      });
      if (charge.chargedCount < 1) {
        stoppedByBudget = true;
        break;
      }
      limitReached = charge.eventChargeLimitReached;
    }

    const report = await enrichCompanyDomain({
      domainOrUrl,
      crawlContactPages: parsed.crawlContactPages,
      verifyMx: parsed.verifyMx,
      checkLlmsTxt: parsed.checkLlmsTxt,
      timeoutMs: parsed.timeoutMs,
      allowPrivateHosts,
    });
    await Actor.pushData(report);
    enriched += 1;

    if (limitReached) {
      stoppedByBudget = enriched < parsed.domains.length;
      break;
    }
  }

  const summary = { enriched, stoppedByBudget };
  await Actor.setValue('SUMMARY', summary);
  return summary;
}

async function main(): Promise<void> {
  await Actor.init();

  const isStandby = process.env.APIFY_META_ORIGIN === 'STANDBY' || process.env.MCP_STANDBY_MODE === 'true';
  if (isStandby) {
    const standby = await startStandbyEnricherMcpServer();
    log.info('B2B Website Contact Enricher running in Standby MCP mode', { port: standby.port });
    const shutdown = async () => {
      await standby.close();
      await Actor.exit();
    };
    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
    return;
  }

  try {
    const rawInput = await Actor.getInput();
    const summary = await runBatchEnrichment(rawInput, process.env.ALLOW_PRIVATE_FETCH === 'true');
    log.info('Batch B2B enrichment finished', summary);
  } finally {
    await Actor.exit();
  }
}

const isEntrypoint = process.argv[1]?.endsWith('main.js') || process.argv[1]?.endsWith('main.ts');
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
