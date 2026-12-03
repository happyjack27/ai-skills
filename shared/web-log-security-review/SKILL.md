---
name: web-log-security-review
description: 'Use for suspicious inbound/outbound web log triage: Apache httpd access/error logs, reverse-proxy logs, and Apache Tomcat localhost access logs exported to Windows archives. Covers time-window filtering, sensitive file probes, traversal, injection, shell indicators, HTTP status/IP bursts, and source reputation correlation.'
---

# Web log security review

## Purpose

Perform repeatable, read-only triage of exported Apache and Tomcat logs on
Windows. Preserve raw copies, isolate an exact local time window, identify
attacker-style URL patterns, rank source IP/status behavior, and save exact
source rows for incident correlation.

## Scope

Included:

- Apache `access*.log`, `error*.log`, `ItmdCluster.log`, and rotated logs
- Apache reverse-proxy logs and Tomcat `localhost_access_log.*.txt`
- Extracted ZIP/7z content containing either log format
- Exact local-time filtering and source-IP HTTP 200/non-200 counts
- Sensitive-file/configuration probes
- Traversal, SQL, XSS, JNDI, command, shell, and unusual HTTP-method indicators
- Five-minute source-IP burst and 401/403/404/500 aggregation
- PTR, RDAP, ASN, AbuseIPDB, OTX, Spamhaus, and crawler verification

Out of scope:

- Live server login or SSH/log collection: use `ssh-servers`
- Live server changes or process isolation
- Claiming malicious intent from a reputation score alone
- Claiming that a source was a crawler without official range or FCrDNS verification
- Storing secrets or raw production logs in project memory

## Workflow

1. Inventory and hash source archives before extraction.
2. Extract archives read-only into a private analysis directory.
3. Identify Apache versus Tomcat formats and confirm log timezone.
4. Convert the requested human time range to explicit offsets, for example
   `2026-11-23T09:00:00-06:00` through `2026-11-23T14:00:00-06:00`.
5. Run `scripts/Scan-WebLogTriage.ps1` against the extracted root.
6. Remove duplicate cross-layer counts from incident totals. Apache and Tomcat
   rows are separate evidence surfaces, not independent unique incidents.
7. Review exact URL/status matches rather than trusting category counts alone.
8. Rank IPs by request count, error count, 404 burst, 401/403 burst, and 500 timing.
9. Separate high-risk behavior from benign infrastructure:
   - crawler: official published range or PTR/FCrDNS
   - pen test: written authorization, window, scanner range, and vendor
   - CDN/hosting/ISP: network owner context, not individual-user attribution
10. Query reputation sources only as corroboration:
    - AbuseIPDB exact-IP reports
    - AlienVault OTX pulse membership
    - Spamhaus DNS reputation
    - GreyNoise and VirusTotal where account access is available
11. Correlate 200/302/404/500 results with application logs, WAF, EDR, firewall,
    process, and network telemetry before calling an incident confirmed.
12. Save sanitized findings and exact source references under the working
    memory task, not raw production logs.

## Pattern Sources

- Open `references/indicator-patterns.md` for the reusable sensitive-file,
  injection, traversal, shell, admin, and unusual-method pattern catalog.
- Use exact URL, status, timestamp, source IP, and source file in findings.
- Treat successful-status payload responses as review candidates, not
  automatic exploitation success.

## Quality Standards

- Report both in-window line count and parsed access count.
- Report source and destination context; never expose credentials or log secrets.
- Do not promote provider reputation to a confirmed malicious actor.
- Verify a crawler by official range or forward-confirmed reverse DNS.
- Record UTC and local timestamps when time zones differ.
- Preserve source filenames and line numbers for every high-value match.
- Do not treat 404 recon alone as compromise.

## Validation Checklist

- [ ] Archive hashes and extraction inventory are recorded.
- [ ] The exact local start/end offsets are documented.
- [ ] Apache and Tomcat formats are both included.
- [ ] Non-access logs have a parseable timestamp before they enter findings.
- [ ] Every high-risk match has exact URL/status/source/line evidence.
- [ ] Reputation results are exact-IP matches, not neighboring-network guesses.
- [ ] Friendly scanner/crawler possibilities are compared against approved ranges.

## Resources

- [Indicator patterns](references/indicator-patterns.md)
- [Scanner script](scripts/Scan-WebLogTriage.ps1)
- `ssh-servers` for live read-only collection only
- `tomcat-server-config` for Tomcat configuration follow-up
- `ai-memory` for evidence/checkpoint storage
