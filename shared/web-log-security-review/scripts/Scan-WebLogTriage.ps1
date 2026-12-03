param(
    [Parameter(Mandatory=$true)][string[]]$Path,
    [string]$Output = '.\WebLogTriage',
    [datetimeoffset]$StartTime,
    [datetimeoffset]$EndTime,
    [int]$WindowMinutes = 5
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Path $Output -Force | Out-Null

if ($PSBoundParameters.ContainsKey('StartTime') -xor $PSBoundParameters.ContainsKey('EndTime')) {
    throw 'StartTime and EndTime must be supplied together'
}
if ($PSBoundParameters.ContainsKey('StartTime') -and $EndTime -le $StartTime) {
    throw 'EndTime must be after StartTime'
}

$rules = @(
    @{Name='Traversal'; Pattern='(?:\.\.[/\\]|%2e%2e|%252e|/etc/passwd|/proc/self|win\.ini)'},
    @{Name='SQL injection'; Pattern='(?:union\s+(?:all\s+)?select|waitfor\s+delay|(?:sleep|benchmark|pg_sleep)\s*\()'},
    @{Name='JNDI lookup'; Pattern='(?:jndi\s*:|\$\{[^}]*jndi)'},
    @{Name='Command/shell'; Pattern='(?:/bin/(?:sh|bash)\b|cmd\.exe\b|powershell(?:\.exe)?\b|whoami\b|uname\b|wget(?:\.exe)?\b|curl(?:\.exe)?\b)'},
    @{Name='Sensitive file'; Pattern='(?:/\.env\b|/\.git(?:/|\b)|/WEB-INF/|/META-INF/|web\.xml\b|application\.properties\b|/phpmyadmin\b|/wp-admin\b|/wp-login\.php\b|/\.htaccess\b|/\.ssh/)'},
    @{Name='Tomcat administration'; Pattern='/(?:manager|host-manager)(?:/|\?|$)'},
    @{Name='Potential shell'; Pattern='/(?:webshell|cmd|shell|wso|c99|r57)\.(?:jsp|php|aspx?)\b'},
    @{Name='Script syntax'; Pattern='(?:<script|javascript:|base64)'}
)

$accessRegex = '^(?<ip>\S+)\s+\S+\s+\S+\s+\[(?<time>[^\]]+)\]\s+"(?<method>\S+)\s+(?<url>\S+)(?:\s+[^"\r\n]+)?"\s+(?<status>\d{3})\s+(?<bytes>\d+|-)'
$stats = @{}; $ipStats = @{}; $filesSeen = @{}; $issues = [System.Collections.Generic.List[object]]::new()
$findings = [System.Collections.Generic.List[object]]::new()
$total = 0L; $parsed = 0L; $inWindow = 0L

function Parse-LogTime([string]$Text) {
    $normalized = $Text.Trim() -replace '([+-]\d{2})(\d{2})$','$1:$2'
    $dt = [datetimeoffset]::MinValue
    if ([datetimeoffset]::TryParseExact($normalized,'dd/MMM/yyyy:HH:mm:ss zzz',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AllowWhiteSpaces,[ref]$dt)) {
        return $dt
    }
    if ([datetimeoffset]::TryParse($normalized,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AllowWhiteSpaces,[ref]$dt)) {
        return $dt
    }
    return $null
}

foreach ($root in $Path) {
    foreach ($file in (Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction Continue |
        Where-Object { $_.Name -match '(?i)(access|error|catalina|localhost|manager|stdout|stderr|\.log(?:\.|$)|\.txt$)' })) {
        if ($filesSeen.ContainsKey($file.FullName)) { continue }
        $filesSeen[$file.FullName] = $true
        $reader = $null
        $stream = $null
        try {
            $stream = [IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
            $reader = [IO.StreamReader]::new($stream)
            $lineNo = 0L
            while ($null -ne ($line = $reader.ReadLine())) {
                $lineNo++; $total++
                $m = [regex]::Match($line,$accessRegex)
                if (-not $m.Success) { continue }
                $dt = Parse-LogTime $m.Groups['time'].Value
                if ($null -eq $dt) { continue }
                if ($PSBoundParameters.ContainsKey('StartTime') -and
                    ($dt -lt $StartTime -or $dt -gt $EndTime)) { continue }
                $inWindow++; $parsed++

                $ip = $m.Groups['ip'].Value
                $status = [int]$m.Groups['status'].Value
                $url = $m.Groups['url'].Value
                $method = $m.Groups['method'].Value
                $decoded = $url
                for ($i=0;$i-lt3;$i++) {
                    try { $decoded = [uri]::UnescapeDataString($decoded.Replace('+',' ')) } catch { break }
                }

                if (-not $ipStats.ContainsKey($ip)) {
                    $ipStats[$ip] = @{Total=0;HTTP200=0;Non200=0;Errors=0;NotFound=0;First=$dt;Last=$dt;Codes=@{}}
                }
                $ipEntry = $ipStats[$ip]
                $ipEntry.Total++
                if ($status -eq 200) { $ipEntry.HTTP200++ } else { $ipEntry.Non200++ }
                if ($status -ge 400) { $ipEntry.Errors++ }
                if ($status -eq 404) { $ipEntry.NotFound++ }
                $ipEntry.Codes[$status] = 1 + [int]$ipEntry.Codes[$status]
                if ($dt -lt $ipEntry.First) { $ipEntry.First = $dt }
                if ($dt -gt $ipEntry.Last) { $ipEntry.Last = $dt }

                foreach ($rule in $rules) {
                    if ($decoded -match $rule.Pattern) {
                        $severity = 'Review'
                        if ($rule.Name -in 'Traversal','SQL injection','JNDI lookup','Command/shell','Potential shell') {
                            $severity = 'High'
                        }
                        $findings.Add([pscustomobject]@{
                            Severity=$severity; Category=$rule.Name; IP=$ip; Timestamp=$dt.ToString('yyyy-MM-dd HH:mm:ss zzz')
                            Method=$method; URL=$url; HTTPStatus=$status; File=$file.FullName; Line=$lineNo
                            OriginalEntry=$line
                        })
                    }
                }

                if ($method -match '^(PUT|DELETE|TRACE|CONNECT|PATCH)$') {
                    $findings.Add([pscustomobject]@{Severity='Review';Category='Unusual HTTP method';IP=$ip;Timestamp=$dt.ToString('yyyy-MM-dd HH:mm:ss zzz');Method=$method;URL=$url;HTTPStatus=$status;File=$file.FullName;Line=$lineNo;OriginalEntry=$line})
                }
            }
        } catch {
            $issues.Add([pscustomobject]@{File=$file.FullName;Error=$_.Exception.Message})
        } finally {
            if ($reader) { $reader.Dispose() }
            if ($stream) { $stream.Dispose() }
        }
    }
}

$ipReport = foreach ($ip in $ipStats.Keys) {
    $entry = $ipStats[$ip]
    $duration = [math]::Max(1,(($entry.Last-$entry.First).TotalSeconds))
    [pscustomobject]@{
        IP=$ip; HTTP200=$entry.HTTP200; Non200=$entry.Non200; Total=$entry.Total
        Errors=$entry.Errors; NotFound=$entry.NotFound
        Start=$entry.First.ToString('yyyy-MM-dd HH:mm:ss zzz')
        End=$entry.Last.ToString('yyyy-MM-dd HH:mm:ss zzz')
        RequestsPerSecond=[math]::Round($entry.Total/$duration,3)
        HTTP400=[int]$entry.Codes[400]; HTTP401=[int]$entry.Codes[401]
        HTTP403=[int]$entry.Codes[403]; HTTP404=[int]$entry.Codes[404]
        HTTP500=[int]$entry.Codes[500]
    }
}

if ($findings.Count) { $findings | Export-Csv (Join-Path $Output 'findings.csv') -NoTypeInformation -Encoding UTF8 } else { 'Severity,Category,IP,Timestamp,Method,URL,HTTPStatus,File,Line,OriginalEntry' | Set-Content (Join-Path $Output 'findings.csv') -Encoding UTF8 }
if ($ipReport) { $ipReport | Sort-Object Errors,NotFound -Descending | Export-Csv (Join-Path $Output 'IP-Statistics.csv') -NoTypeInformation -Encoding UTF8 } else { 'IP,HTTP200,Non200,Total,Errors,NotFound,Start,End,RequestsPerSecond,HTTP400,HTTP401,HTTP403,HTTP404,HTTP500' | Set-Content (Join-Path $Output 'IP-Statistics.csv') -Encoding UTF8 }
if ($issues.Count) { $issues | Export-Csv (Join-Path $Output 'read-errors.csv') -NoTypeInformation -Encoding UTF8 } else { 'File,Error' | Set-Content (Join-Path $Output 'read-errors.csv') -Encoding UTF8 }

@(
    "Files seen: $($filesSeen.Count)"
    "Lines scanned: $total"
    "Parsed access entries: $parsed"
    "Access entries in window: $inWindow"
    "Findings: $($findings.Count)"
    "Read errors: $($issues.Count)"
) | Set-Content (Join-Path $Output 'summary.txt') -Encoding UTF8
