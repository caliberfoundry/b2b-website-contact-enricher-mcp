export interface ExtractedEmail {
  email: string;
  roleBased: boolean;
}

export interface SocialLinks {
  linkedin: string | null;
  twitter: string | null;
  github: string | null;
  instagram: string | null;
  facebook: string | null;
  youtube: string | null;
}

const ROLE_PREFIXES = new Set([
  'info',
  'hello',
  'hi',
  'contact',
  'support',
  'help',
  'sales',
  'team',
  'engineering',
  'careers',
  'jobs',
  'press',
  'media',
  'billing',
  'admin',
  'office',
  'legal',
  'privacy',
  'security',
  'partners',
  'partnerships',
]);

const IGNORED_EMAIL_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|ico|css|js|woff2?|ttf|eot|pdf)$/i;
const IGNORED_EMAIL_DOMAINS = /^(example\.(com|org|net)|sentry\.io|wixpress\.com|yourdomain\.com|email\.com)$/i;

const TECH_FINGERPRINTS: ReadonlyArray<[string, RegExp]> = [
  ['Shopify', /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i],
  ['WooCommerce', /woocommerce|wc-block|wp-json\/wc\//i],
  ['WordPress', /\/wp-content\/|\/wp-includes\/|<meta[^>]+generator[^>]+WordPress/i],
  ['Webflow', /webflow\.com|data-wf-domain/i],
  ['Next.js', /__NEXT_DATA__|\/_next\/static\//i],
  ['HubSpot', /js\.hs-scripts\.com|hsforms\.net|hubspot\.com/i],
  ['Klaviyo', /static\.klaviyo\.com|klaviyo\.com/i],
  ['Google Analytics 4', /googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{6,}/i],
  ['Google Tag Manager', /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]+/i],
  ['Meta Pixel', /connect\.facebook\.net\/.*fbevents\.js|fbq\(['"]init/i],
  ['Stripe', /js\.stripe\.com|checkout\.stripe\.com/i],
  ['Intercom', /widget\.intercom\.io|intercomSettings/i],
  ['Cloudflare', /challenges\.cloudflare\.com|cloudflareinsights\.com|__cf_bm|cf-ray/i],
];

/**
 * Extracts <title> and meta description from an HTML document.
 */
export function extractPageMetadata(html: string): { title: string | null; description: string | null } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || null;

  const metaMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  const description = metaMatch?.[1]?.replace(/\s+/g, ' ').trim() || null;

  return { title, description };
}

/**
 * Extracts clean public business emails and classifies role-based addresses.
 */
export function extractEmails(html: string): ExtractedEmail[] {
  const decoded = html.replace(/mailto:/gi, ' ').replace(/&#64;/g, '@').replace(/\[at\]/gi, '@');
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,14}/g;
  const seen = new Set<string>();
  const out: ExtractedEmail[] = [];

  for (const raw of decoded.matchAll(emailRe)) {
    const email = raw[0].toLowerCase().replace(/^\.+|\.+$/g, '');
    const [local, dom] = email.split('@');
    if (!local || !dom) continue;
    if (IGNORED_EMAIL_EXTENSIONS.test(email) || IGNORED_EMAIL_DOMAINS.test(dom)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({ email, roleBased: ROLE_PREFIXES.has(local) });
  }
  return out;
}

/**
 * Extracts public telephone numbers from tel: links in HTML.
 */
export function extractPhones(html: string): string[] {
  const phones = new Set<string>();
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    const cleaned = m[1].replace(/[^\d+().\-\s]/g, '').trim();
    if (cleaned.replace(/\D/g, '').length >= 7) phones.add(cleaned);
  }
  return Array.from(phones).slice(0, 6);
}

/**
 * Extracts canonical social profile URLs from HTML anchors.
 */
export function extractSocialLinks(html: string): SocialLinks {
  const pick = (re: RegExp): string | null => {
    const m = html.match(re);
    return m ? m[0].replace(/["')\s]+$/g, '') : null;
  };
  return {
    linkedin: pick(/https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/[a-zA-Z0-9._%-]+/i),
    twitter: pick(/https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/(?!intent|share|home|search)[a-zA-Z0-9_]+/i),
    github: pick(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i),
    instagram: pick(/https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/)[a-zA-Z0-9._]+/i),
    facebook: pick(/https?:\/\/(?:www\.)?facebook\.com\/(?!sharer|share\.php)[a-zA-Z0-9._-]+/i),
    youtube: pick(/https?:\/\/(?:www\.)?youtube\.com\/(?:@|c\/|channel\/)[a-zA-Z0-9._-]+/i),
  };
}

/**
 * Detects web frameworks, e-commerce platforms, analytics pixels, and SaaS scripts from HTML and headers.
 */
export function detectTechStack(html: string, headersRecord: Record<string, string>): string[] {
  const combined = `${html}\n${Object.entries(headersRecord).map(([k, v]) => `${k}:${v}`).join('\n')}`;
  const detected: string[] = [];
  for (const [name, pattern] of TECH_FINGERPRINTS) {
    if (pattern.test(combined)) detected.push(name);
  }
  return detected;
}
