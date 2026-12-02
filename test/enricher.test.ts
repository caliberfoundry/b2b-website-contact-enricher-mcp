import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Actor, Dataset } from 'apify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { enrichCompanyDomain } from '../src/enricher.js';
import { detectTechStack, extractEmails, extractSocialLinks } from '../src/extractor.js';
import { runBatchEnrichment, startStandbyEnricherMcpServer } from '../src/main.js';

function textOf(res: { content?: unknown; toolResult?: unknown }): string {
  const items = (res.content ?? []) as Array<{ type: string; text?: string }>;
  return items[0]?.text ?? '';
}

test('extractEmails filters asset extensions and classifies role vs personal emails', () => {
  const html = `
    <img src="hero@2x.png">
    <a href="mailto:engineering@caliberfoundry.com">Engineering</a>
    <span>Reach Alice at alice@caliberfoundry.com or sentry@sentry.io</span>
  `;
  const emails = extractEmails(html);
  assert.deepEqual(emails, [
    { email: 'engineering@caliberfoundry.com', roleBased: true },
    { email: 'alice@caliberfoundry.com', roleBased: false },
  ]);
});

test('detectTechStack and extractSocialLinks detect SaaS stack and socials', () => {
  const html = `
    <script src="https://cdn.shopify.com/s/files/theme.js"></script>
    <script src="https://static.klaviyo.com/onsite/js/klaviyo.js"></script>
    <a href="https://www.linkedin.com/company/caliber-foundry">LI</a>
    <a href="https://github.com/caliberfoundry">GH</a>
  `;
  const stack = detectTechStack(html, { 'cf-ray': 'abc123' });
  assert.ok(stack.includes('Shopify'));
  assert.ok(stack.includes('Klaviyo'));
  assert.ok(stack.includes('Cloudflare'));

  const socials = extractSocialLinks(html);
  assert.equal(socials.linkedin, 'https://www.linkedin.com/company/caliber-foundry');
  assert.equal(socials.github, 'https://github.com/caliberfoundry');
});

test('enrichCompanyDomain blocks private/SSRF targets when allowPrivateHosts is false', async () => {
  const report = await enrichCompanyDomain({
    domainOrUrl: 'http://127.0.0.1:8080',
    allowPrivateHosts: false,
  });
  assert.match(report.error ?? '', /Blocked private IP/);
  assert.equal(report.pagesScanned, 0);
});

test('Standby Server Actor (/mcp) handles readiness probe, billing, and budget cutoff', async () => {
  const mockSite = http.createServer((req, res) => {
    if (req.url === '/llms.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('# Mock Company\nAPI documentation for agents.');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<title>Mock Corp</title><a href="mailto:hello@mockcorp.example">Mail</a>');
  });
  await new Promise<void>((resolve) => mockSite.listen(0, '127.0.0.1', resolve));
  const addr = mockSite.address() as AddressInfo;

  let allow = true;
  const standby = await startStandbyEnricherMcpServer({
    port: 0,
    allowPrivateHosts: true,
    chargeFn: async () => (!allow ? { allowed: false, reason: 'Budget exhausted' } : { allowed: true }),
  });

  try {
    const probe = await fetch(`http://127.0.0.1:${standby.port}/`, {
      headers: { 'x-apify-container-server-readiness-probe': '1' },
    });
    assert.equal(probe.status, 200);

    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${standby.port}/mcp`));
    const client = new Client({ name: 'enricher-test-client', version: '1.0.0' });
    await client.connect(transport);

    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((t) => t.name).sort(), ['detect_website_tech_stack', 'enrich_company_domain']);

    const okRes = await client.callTool({
      name: 'detect_website_tech_stack',
      arguments: { domain: `http://127.0.0.1:${addr.port}` },
    });
    assert.equal(okRes.isError, undefined);
    const parsed = JSON.parse(textOf(okRes));
    assert.equal(parsed.title, 'Mock Corp');
    assert.equal(parsed.hasLlmsTxt, true);

    allow = false;
    const blocked = await client.callTool({
      name: 'enrich_company_domain',
      arguments: { domain: `http://127.0.0.1:${addr.port}` },
    });
    assert.equal(blocked.isError, true);
    assert.match(textOf(blocked), /charge_limit_reached/);
    await transport.close();
  } finally {
    await standby.close();
    await new Promise<void>((resolve) => mockSite.close(() => resolve()));
  }
});

test('Live integration + Batch Dataset & SUMMARY KVS test on caliberfoundry.com', async () => {
  const tmpStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'apify-enricher-test-'));
  process.env.CRAWLEE_STORAGE_DIR = tmpStorage;
  process.env.APIFY_LOCAL_STORAGE_DIR = tmpStorage;

  try {
    await Actor.init({ gracefulShutdown: false });
    const summary = await runBatchEnrichment({
      domains: ['https://caliberfoundry.com'],
      crawlContactPages: false,
      verifyMx: true,
      checkLlmsTxt: true,
      timeoutMs: 8000,
    });
    assert.equal(summary.enriched, 1);

    const dataset = await Dataset.open();
    const { items } = await dataset.getData();
    assert.equal(items.length, 1);
    assert.equal(items[0].domain, 'caliberfoundry.com');
    assert.equal(items[0].httpStatus, 200);
    assert.equal(items[0].mxValid, true);

    const kvsSummary = await Actor.getValue<Record<string, unknown>>('SUMMARY');
    assert.deepEqual(kvsSummary, { enriched: 1, stoppedByBudget: false });
  } finally {
    await Actor.exit({ exit: false });
    delete process.env.CRAWLEE_STORAGE_DIR;
    delete process.env.APIFY_LOCAL_STORAGE_DIR;
    await fs.rm(tmpStorage, { recursive: true, force: true });
  }
});
