# Web log indicator patterns

Match the decoded URL and raw request line. Report exact matches; do not
count one request more than once in unique-incident totals.

## Sensitive files and configuration

- `.env`, `.env.local`, `.env.production`, `.env.backup`, `.env.bak`
- `.git/`, `.git/config`, `.gitignore`
- `/WEB-INF/`, `/META-INF/`, `web.xml`, `context.xml`, `server.xml`
- `application.properties`, `application.yml`, `application.yaml`
- `.htaccess`, `.htpasswd`, `php.ini`
- `/etc/passwd`, `/etc/shadow`, `/proc/self/`, `win.ini`
- `.ssh/authorized_keys`, private key names
- backup/swap/temp variants: `.bak`, `.backup`, `.old`, `.save`, `.swp`, `~`,
  `.zip`, `.tar`, `.tar.gz`, `.sql`
- framework/admin: `phpmyadmin`, `wp-admin`, `wp-login.php`, `/manager`,
  `/host-manager`, `/console`
- deployment/config: `catalina.properties`, `tomcat-users.xml`, `server.xml`,
  `context.xml`, JNDI settings, datasource files

## Traversal

- `../`, `..\`, repeated or mixed separators
- `%2e`, `%252e`, `%c0%ae`, double-encoded traversal
- `WEB-INF`, `META-INF`, `/etc/passwd`, `win.ini`
- `/proc/self/environ`, `/proc/self/cmdline`

## Injection

- SQL: `union select`, `waitfor delay`, `sleep(`, `benchmark(`, `pg_sleep(`
- XSS: `<script`, `javascript:`, encoded script tags, `alert(`, event handlers
- JNDI/Log4Shell: `${jndi:`, `lower:`, `upper:`, LDAP/RMI/DNS payload variants
- Server-side template: `${{`, `${T(java`, `freemarker`, `ognl`
- Command: `/bin/sh`, `/bin/bash`, `cmd.exe`, `powershell.exe`, `whoami`,
  `uname`, `wget`, `curl`, `base64`
- Potential shell names: `webshell`, `shell.jsp`, `cmd.jsp`, `wso`, `c99`,
  `r57`, `.aspx`, uncommon executable upload names

## HTTP behavior

- 400/401/403 burst from one IP
- 404 burst or systematic name enumeration
- 500 burst correlated with a payload URL or process crash
- PUT, DELETE, PATCH, TRACE, CONNECT, or unexpected POST
- Very large response bytes
- POST followed by redirect or 200 where a GET is normally expected
- Repeated requests with identical payload but changing encodings

## Proxy and header indicators

- A source IP does not match `X-Forwarded-For` trust policy
- Multiple client addresses appear after one proxy hop
- Proxy/AJP connection failures followed by requests
- Malformed AJP headers or oversized request headers
- Host-header mismatches or raw-IP Host values
- Referer containing JNDI, traversal, script, or shell syntax

## Time and correlation

For every match, retain:

- Local and UTC timestamp
- Host/virtual host
- Source IP and proxy/X-Forwarded-For value
- Method, URL, status, bytes, and User-Agent
- Apache/Tomcat source filename and line number
- Response change or application exception within five to fifteen minutes
- Firewall/EDR/process evidence if outbound or post-exploitation activity exists
