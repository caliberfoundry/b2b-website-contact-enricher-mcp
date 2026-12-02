# Website Email Finder, B2B Contact & Tech-Stack Extractor (MCP)

[![M8ven Score](https://m8ven.ai/badge/mcp/caliberfoundry-b2b-website-contact-enricher-mcp-esnea8)](https://m8ven.ai/mcp/caliberfoundry/b2b-website-contact-enricher-mcp?s=readme)
[![caliberfoundry/b2b-website-contact-enricher-mcp MCP server](https://glama.ai/mcp/servers/caliberfoundry/b2b-website-contact-enricher-mcp/badges/score.svg)](https://glama.ai/mcp/servers/caliberfoundry/b2b-website-contact-enricher-mcp)

B2B Website Email Finder, DNS MX Validator & Company Tech-Stack Scraper. Built by **Caliber Foundry** (`https://caliberfoundry.com/`) with dual **Apify Batch Actor** + real-time **Apify Standby Server Actor (`/mcp`)** support, **Pay-Per-Event** billing (`$0` start fee), and RFC 6890 SSRF protection.

---

## For AI Agents (MCP & Dynamic Tool Discovery)

- **When to call this Actor / MCP server:**
- Turn raw website URLs from Google Maps or outbound CSVs into verified business emails, LinkedIn URLs, and phone numbers.
- Check live DNS MX records (`mxValid`) before feeding domains into outbound email sequences.
- Detect CMS, analytics, chat, payment, and `/llms.txt` readiness across target B2B accounts.
- **Why choose this over browser scrapers:** Pure HTTP + Node `dns.resolveMx` runs in <1s per domain without Chromium costs, fake scraped emails, or SSRF exposure.
- **Key-Value Store summary:** Inspect `SUMMARY` for run-level totals and diagnostics; full structured records live in the default **Dataset**.

| MCP Tool Name | Purpose |
| :--- | :--- |
| `enrich_company_domain` | Extracts emails, DNS MX validity, socials, phones, llms.txt, and tech stack for a domain |
| `detect_website_tech_stack` | Fast homepage HTML/header tech-stack and /llms.txt fingerprint check |

## Example Input JSON

```json
{
  "domains": [
    "caliberfoundry.com"
  ],
  "crawlContactPages": true,
  "verifyMx": true,
  "checkLlmsTxt": true
}
```

## Example Output JSON

```json
{
  "domain": "caliberfoundry.com",
  "primaryEmail": "engineering@caliberfoundry.com",
  "mxValid": true,
  "techStack": [
    "Schema.org JSON-LD",
    "Cloudflare / Static CDN"
  ],
  "hasLlmsTxt": true,
  "socials": {
    "github": "https://github.com/caliberfoundry",
    "twitter": "https://x.com/CaliberFoundry"
  },
  "pagesScanned": 2
}
```

## Pay-Per-Event Pricing & Apify Store Discounts

Zero monthly rental and zero actor start fee. Pay strictly per delivered unit:

| Charge Event | Free Tier | Per 1,000 Units | Bronze (-10%) | Silver (-20%) | Gold (-30%) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `domain-enriched` (Primary) | $0.003 | $3.00 / 1,000 | $2.70 | $2.40 | $2.10 |

## Connect via Streamable HTTP MCP

Point Claude Desktop, Cursor, Windsurf, or any Streamable HTTP MCP client at:

```json
{
  "mcpServers": {
    "b2b-website-contact-enricher-mcp": {
      "type": "streamable-http",
      "url": "https://caliberfoundry--b2b-website-contact-enricher-mcp.apify.actor/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_APIFY_TOKEN"
      }
    }
  }
}
```

## FAQ & Companion CLI Skill

- **Does this guess private personal emails?** No. Only public emails published on the domain homepage, `/contact`, `/about`, or `/privacy` are extracted and checked against DNS MX records.
- **How fast is enrichment?** Direct HTTP + DNS MX resolution typically finishes in 300-900ms per domain.
- **Local CLI Skill ($19.00 on Agensi):** [https://www.agensi.io/skills/b2b-website-contact-enricher](https://www.agensi.io/skills/b2b-website-contact-enricher)
- **Full Caliber Foundry MCP Catalog:** [https://caliberfoundry.com/mcp/](https://caliberfoundry.com/mcp/)

## Self-Hosted & Local stdio Mode (Glama / Claude Desktop / Cursor)

Running without Apify runtime environment variables automatically starts standard MCP `stdio` transport:

```json
{
  "mcpServers": {
    "b2b-website-contact-enricher-mcp": {
      "command": "node",
      "args": ["dist/src/main.js", "--stdio"]
    }
  }
}
```

Or run via Docker directly over `stdio` or standalone HTTP (`--http`, `PORT=8080`):

```bash
docker build -t caliberfoundry/b2b-website-contact-enricher-mcp .
docker run -i --rm caliberfoundry/b2b-website-contact-enricher-mcp
```
