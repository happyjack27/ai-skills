param(
    [Parameter(Mandatory=$true)][string[]]$IPAddress,
    [string]$Output = '.\IPReputation',
    [switch]$IncludeAbuseIPDB,
    [switch]$IncludeGreyNoise,
    [switch]$IncludeVirusTotal,
    [switch]$IncludeOTX
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Path $Output -Force | Out-Null

function Convert-IPv4ToUint32([string]$Address) {
    $bytes = ([System.Net.IPAddress]::Parse($Address)).GetAddressBytes()
    [array]::Reverse($bytes)
    return [uint32][System.BitConverter]::ToUInt32($bytes, 0)
}

function Test-InCIDR([string]$Address,[string]$CIDR) {
    $parts = $CIDR.Split('/')
    if ($parts.Count -ne 2) { return $false }
    $prefix = [int]$parts[1]
    if ($prefix -lt 0 -or $prefix -gt 32) { return $false }
    $ip = Convert-IPv4ToUint32 $Address
    $network = Convert-IPv4ToUint32 $parts[0]
    $mask = if ($prefix -eq 0) { [uint32]0 } else { [uint32]([uint64]0xffffffff -shl (32 - $prefix)) }
    return (($ip -band $mask) -eq ($network -band $mask))
}

$blockSources = [ordered]@{
    SpamhausDROP = 'https://www.spamhaus.org/drop/drop.txt'
    BlocklistDE = 'https://lists.blocklist.de/lists/all.txt'
}
$cidrs = @{}
$exactLists = @{}

foreach ($name in $blockSources.Keys) {
    try {
        $text = (Invoke-WebRequest -Uri $blockSources[$name] -TimeoutSec 30 -UseBasicParsing).Content
        if ($name -eq 'SpamhausDROP') {
            $cidrs[$name] = @(
                $text -split "`r?`n" |
                    Where-Object { $_ -match '^[0-9]{1,3}(?:\.[0-9]{1,3}){3}/[0-9]{1,2}' } |
                    ForEach-Object { ($_ -split '[\s;]')[0] }
            )
        } else {
            $exactLists[$name] = @(
                $text -split "`r?`n" |
                    Where-Object { $_ -match '^[0-9]{1,3}(?:\.[0-9]{1,3}){3}$' } |
                    ForEach-Object { $_.Trim() }
            )
        }
    } catch {
        $cidrs[$name] = @()
        $exactLists[$name] = @()
    }
}

$rows = foreach ($ip in $IPAddress) {
    $row = [ordered]@{IPAddress=$ip}
    $ptr = Resolve-DnsName -Name $ip -Type PTR -ErrorAction SilentlyContinue
    $row.PTR = if ($ptr) { (@($ptr.NameHost) -join ';') } else { '' }

    $spamhausMatch = @($cidrs.SpamhausDROP | Where-Object { Test-InCIDR $ip $_ })
    $row.SpamhausDROP = if ($spamhausMatch.Count) { $spamhausMatch -join ';' } else { 'No' }
    $row.BlocklistDE = if ($exactLists.BlocklistDE -contains $ip) { 'Yes' } else { 'No' }

    $reverse = ([string[]]$ip.Split('.'))
    [array]::Reverse($reverse)
    $reverseName = ($reverse -join '.') + '.zen.spamhaus.org'
    try {
        $zen = Resolve-DnsName -Name $reverseName -Type A -ErrorAction Stop |
            Select-Object -ExpandProperty IPAddress -Unique
        $row.SpamhausZen = (@($zen) -join ';')
    } catch {
        $row.SpamhausZen = 'No'
    }

    try {
        $cymruName = ($reverse -join '.') + '.origin.asn.cymru.com'
        $cymru = Resolve-DnsName -Name $cymruName -Type TXT -ErrorAction Stop |
            Select-Object -ExpandProperty Strings -Unique
        $row.TeamCymru = (@($cymru) -join ';')
    } catch {
        $row.TeamCymru = ''
    }

    if ($IncludeOTX) {
        try {
            $otx = Invoke-RestMethod -Uri "https://otx.alienvault.com/api/v1/indicators/IPv4/$ip/general" -TimeoutSec 20
            $row.OTXPulses = [int]$otx.pulse_info.count
            $row.OTXReputation = [int]$otx.reputation
        } catch {
            $row.OTXPulses = ''
            $row.OTXReputation = ''
        }
    }

    if ($IncludeAbuseIPDB) {
        $key = $env:ABUSEIPDB_API_KEY
        if (-not $key) {
            $row.AbuseIPDB = 'API key unavailable'
        } else {
            try {
                $r = Invoke-RestMethod -Uri 'https://api.abuseipdb.com/api/v2/check' `
                    -Headers @{Key=$key;Accept='application/json'} `
                    -Body @{ipAddress=$ip;maxAgeInDays=90} -TimeoutSec 20
                $row.AbuseIPDB = "$($r.data.abuseConfidenceScore)% / $($r.data.totalReports) reports"
            } catch {
                $row.AbuseIPDB = 'Lookup failed'
            }
        }
    }

    if ($IncludeGreyNoise) {
        $key = $env:GREYNOISE_API_KEY
        $uri = if ($key) {
            "https://api.greynoise.io/v3/community/ip/$ip"
        } else {
            "https://api.greynoise.io/v3/community/ip/$ip"
        }
        try {
            $headers = if ($key) { @{key=$key} } else { @{} }
            $r = Invoke-RestMethod -Uri $uri -Headers $headers -TimeoutSec 20
            $row.GreyNoise = "$($r.classification) / $($r.noise) / $($r.riot)"
        } catch {
            $row.GreyNoise = 'Unavailable'
        }
    }

    if ($IncludeVirusTotal) {
        $key = $env:VIRUSTOTAL_API_KEY
        if (-not $key) {
            $row.VirusTotal = 'API key unavailable'
        } else {
            try {
                $r = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/ip_addresses/$ip" `
                    -Headers @{`x-apikey=$key} -TimeoutSec 20
                $row.VirusTotal = ($r.data.attributes.last_analysis_stats | ConvertTo-Json -Compress)
            } catch {
                $row.VirusTotal = 'Lookup failed'
            }
        }
    }

    [pscustomobject]$row
}

$rows | Export-Csv -LiteralPath (Join-Path $Output 'IP-Reputation.csv') -NoTypeInformation -Encoding UTF8
$rows | Format-Table -AutoSize
