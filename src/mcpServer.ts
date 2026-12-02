import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { enrichCompanyDomain } from './enricher.js';

export interface McpServerOptions {
  allowPrivateHosts?: boolean;
  onBillableDomain?: () => Promise<{ allowed: boolean; reason?: string }>;
}

/**
 * Builds an MCP server exposing read-only B2B domain enrichment and tech-stack inspection tools.
 */
export function createEnricherMcpServer(options?: McpServerOptions): McpServer {
  const server = new McpServer({
    name: 'caliberfoundry-b2b-website-contact-enricher',
    version: '1.0.0',
  });

  server.registerTool(
    'enrich_company_domain',
    {
      title: 'Enrich B2B Company Domain (Emails + MX + Socials + Stack)',
      description: 'Extracts public contact emails with DNS MX verification, phone numbers, social links, llms.txt presence, and CMS/marketing tech stack.',
      inputSchema: {
        domain: z.string().min(3).describe('Public company domain or URL (e.g. caliberfoundry.com).'),
        crawlContactPages: z.boolean().optional().default(true).describe('Also check /contact, /about, and /privacy.'),
        verifyMx: z.boolean().optional().default(true).describe('Verify live DNS MX records.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ domain, crawlContactPages, verifyMx }) => {
      if (options?.onBillableDomain) {
        const charge = await options.onBillableDomain();
        if (!charge.allowed) {
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ error: 'charge_limit_reached', reason: charge.reason }) }],
          };
        }
      }
      const report = await enrichCompanyDomain({
        domainOrUrl: domain,
        crawlContactPages,
        verifyMx,
        checkLlmsTxt: true,
        allowPrivateHosts: options?.allowPrivateHosts ?? false,
      });
      return { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] };
    }
  );

  server.registerTool(
    'detect_website_tech_stack',
    {
      title: 'Detect Website Tech Stack & AI Readiness',
      description: 'Probes homepage HTML/headers and /llms.txt for CMS, e-commerce, analytics, payment, and AI-discovery signals.',
      inputSchema: {
        domain: z.string().min(3).describe('Public domain or URL to inspect.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ domain }) => {
      if (options?.onBillableDomain) {
        const charge = await options.onBillableDomain();
        if (!charge.allowed) {
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ error: 'charge_limit_reached', reason: charge.reason }) }],
          };
        }
      }
      const report = await enrichCompanyDomain({
        domainOrUrl: domain,
        crawlContactPages: false,
        verifyMx: false,
        checkLlmsTxt: true,
        allowPrivateHosts: options?.allowPrivateHosts ?? false,
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                domain: report.domain,
                httpStatus: report.httpStatus,
                title: report.title,
                techStack: report.techStack,
                hasLlmsTxt: report.hasLlmsTxt,
                error: report.error,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}
