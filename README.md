# B2B Website Contact, MX-Email & Tech-Stack Enricher (Batch + Standby MCP)

[![M8ven Score](https://m8ven.ai/badge/mcp/caliberfoundry-b2b-website-contact-enricher-mcp-esnea8)](https://m8ven.ai/mcp/caliberfoundry/b2b-website-contact-enricher-mcp?s=readme)

Turn raw company domains from Google Maps, Crunchbase, or outbound CSV lists into **structured B2B contact intelligence, verified DNS MX mail status, social profiles, `/llms.txt` readiness, and marketing/CMS tech stack** without browser overhead.

Built by **Caliber Foundry** (`https://caliberfoundry.com/`). Works both as a fast **Apify Batch Actor** and as a real-time **Apify Server Actor (`/mcp`)** via `https://caliberfoundry--b2b-website-contact-enricher-mcp.apify.actor/mcp`.

## What This Actor Extracts Per Domain

1. **Public Emails + Role Classification:** Scans homepage + `/contact` + `/about` + `/privacy` (filtering out image asset false positives like `@2x.png`), marks role-based inboxes (`engineering@`, `sales@`, `hello@`, `support@`), and verifies **DNS MX records** via `dns.resolveMx`.
2. **Social Profiles & Phones:** Extracts LinkedIn company/personal URLs, X/Twitter, GitHub, Instagram, Facebook, YouTube, and international phone numbers (`tel:` + visible formatted text).
3. **Tech-Stack Fingerprints:** Detects Shopify, WooCommerce, WordPress, Webflow, Next.js, HubSpot, Klaviyo, Google Analytics 4, Google Tag Manager, Meta Pixel, Stripe, Intercom, and Cloudflare.
4. **AI-Readiness (`/llms.txt`):** Checks whether the company publishes `/llms.txt` for AI coding agents and LLM discovery.
5. **Standby MCP Server (`/mcp`):** Exposes `enrich_company_domain` and `detect_website_tech_stack`.

## Pricing (Pay-Per-Event)

| Tier | `domain-enriched` Price | Per 1,000 Domains |
| :--- | :--- | :--- |
| Free | `$0.003` | `$3.00` |
| Starter (Bronze) | `$0.0027` | `$2.70` |
| Scale (Silver) | `$0.0024` | `$2.40` |
| Business (Gold) | `$0.0021` | `$2.10` |
