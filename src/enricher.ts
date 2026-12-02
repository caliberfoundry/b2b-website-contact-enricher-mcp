import dns from 'node:dns/promises';
import {
  detectTechStack,
  extractEmails,
  extractPageMetadata,
  extractPhones,
  extractSocialLinks,
  type ExtractedEmail,
  type SocialLinks,
} from './extractor.js';
import { assertSafePublicWebsiteUrl } from './ssrf.js';

export interface EnrichedDomainReport {
  domain: string;
  finalUrl: string;
  httpStatus: number | null;
  title: string | null;
  description: string | null;
  emails: ExtractedEmail[];
  primaryEmail: string | null;
  mxValid: boolean;
  mxRecords: string[];
  phones: string[];
  socials: SocialLinks;
  techStack: string[];
  hasLlmsTxt: boolean;
  pagesScanned: number;
  error: string | null;
  enrichedAt: string;
}

export interface EnrichDomainOptions {
  domainOrUrl: string;
  crawlContactPages?: boolean;
  verifyMx?: boolean;
  checkLlmsTxt?: boolean;
  timeoutMs?: number;
  allowPrivateHosts?: boolean;
  fetchImpl?: typeof fetch;
}

const USER_AGENT = 'CaliberFoundryEnricherBot/1.0 (+https://caliberfoundry.com)';

async function fetchPage(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<{ status: number; finalUrl: string; html: string; headers: Record<string, string> }> {
  const res = await fetchImpl(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const html = await res.text();
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  return { status: res.status, finalUrl: res.url || url, html: html.slice(0, 450000), headers };
}

/**
 * Enriches a B2B company domain with verified emails, DNS MX records, socials, llms.txt, and tech stack.
 */
export async function enrichCompanyDomain(options: EnrichDomainOptions): Promise<EnrichedDomainReport> {
  const enrichedAt = new Date().toISOString();
  const timeoutMs = options.timeoutMs ?? 8000;
  const fetchImpl = options.fetchImpl ?? fetch;

  let rootUrl: URL;
  try {
    rootUrl = await assertSafePublicWebsiteUrl(options.domainOrUrl, options.allowPrivateHosts ?? false);
  } catch (err) {
    return {
      domain: options.domainOrUrl.trim(),
      finalUrl: options.domainOrUrl.trim(),
      httpStatus: null,
      title: null,
      description: null,
      emails: [],
      primaryEmail: null,
      mxValid: false,
      mxRecords: [],
      phones: [],
      socials: { linkedin: null, twitter: null, github: null, instagram: null, facebook: null, youtube: null },
      techStack: [],
      hasLlmsTxt: false,
      pagesScanned: 0,
      error: err instanceof Error ? err.message : String(err),
      enrichedAt,
    };
  }

  const domain = rootUrl.hostname.toLowerCase();
  const emailMap = new Map<string, ExtractedEmail>();
  const phones = new Set<string>();
  const techSet = new Set<string>();
  let socials: SocialLinks = { linkedin: null, twitter: null, github: null, instagram: null, facebook: null, youtube: null };
  let title: string | null = null;
  let description: string | null = null;
  let finalUrl = rootUrl.toString();
  let httpStatus: number | null = null;
  let pagesScanned = 0;
  let rootError: string | null = null;

  try {
    const home = await fetchPage(rootUrl.toString(), timeoutMs, fetchImpl);
    httpStatus = home.status;
    finalUrl = home.finalUrl;
    pagesScanned += 1;

    const meta = extractPageMetadata(home.html);
    title = meta.title;
    description = meta.description;
    for (const e of extractEmails(home.html)) emailMap.set(e.email, e);
    for (const p of extractPhones(home.html)) phones.add(p);
    for (const t of detectTechStack(home.html, home.headers)) techSet.add(t);
    socials = extractSocialLinks(home.html);

    if (options.crawlContactPages ?? true) {
      const origin = new URL(home.finalUrl).origin;
      const subpaths = ['/contact', '/contact-us', '/about', '/privacy'];
      const subResults = await Promise.allSettled(
        subpaths.map((p) => fetchPage(`${origin}${p}`, Math.min(timeoutMs, 5000), fetchImpl))
      );
      for (const r of subResults) {
        if (r.status === 'fulfilled' && r.value.status >= 200 && r.value.status < 400) {
          pagesScanned += 1;
          for (const e of extractEmails(r.value.html)) emailMap.set(e.email, e);
          for (const p of extractPhones(r.value.html)) phones.add(p);
          for (const t of detectTechStack(r.value.html, r.value.headers)) techSet.add(t);
          const s = extractSocialLinks(r.value.html);
          socials = {
            linkedin: socials.linkedin ?? s.linkedin,
            twitter: socials.twitter ?? s.twitter,
            github: socials.github ?? s.github,
            instagram: socials.instagram ?? s.instagram,
            facebook: socials.facebook ?? s.facebook,
            youtube: socials.youtube ?? s.youtube,
          };
        }
      }
    }
  } catch (err) {
    rootError = err instanceof Error ? err.message : String(err);
  }

  let hasLlmsTxt = false;
  if (options.checkLlmsTxt ?? true) {
    try {
      const llmsRes = await fetchImpl(`${new URL(finalUrl).origin}/llms.txt`, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(Math.min(timeoutMs, 4000)),
      });
      if (llmsRes.ok) {
        const body = await llmsRes.text();
        hasLlmsTxt = body.trim().length > 20 && !/<html/i.test(body.slice(0, 200));
      }
    } catch {
      hasLlmsTxt = false;
    }
  }

  const emails = Array.from(emailMap.values()).sort((a, b) => Number(a.roleBased) - Number(b.roleBased));
  const sameDomainEmail = emails.find((e) => e.email.endsWith(`@${domain.replace(/^www\./, '')}`));
  const primaryEmail = sameDomainEmail?.email ?? emails[0]?.email ?? null;

  let mxRecords: string[] = [];
  let mxValid = false;
  if (options.verifyMx ?? true) {
    const mxHost = primaryEmail ? primaryEmail.split('@')[1] : domain.replace(/^www\./, '');
    try {
      const resolved = await dns.resolveMx(mxHost);
      mxRecords = resolved
        .sort((a, b) => a.priority - b.priority)
        .map((r) => r.exchange)
        .slice(0, 5);
      mxValid = mxRecords.length > 0;
    } catch {
      mxValid = false;
    }
  }

  return {
    domain,
    finalUrl,
    httpStatus,
    title,
    description,
    emails: emails.slice(0, 20),
    primaryEmail,
    mxValid,
    mxRecords,
    phones: Array.from(phones),
    socials,
    techStack: Array.from(techSet),
    hasLlmsTxt,
    pagesScanned,
    error: rootError,
    enrichedAt,
  };
}
