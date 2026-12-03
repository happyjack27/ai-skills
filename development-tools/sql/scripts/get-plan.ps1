<#
.SYNOPSIS
  Summarize a SQL Server execution plan (estimated without running, or actual) so the algorithm can be judged before timing anything.
.EXAMPLE
  .\get-plan.ps1 -Database MyDb -Sql "SELECT * FROM dbo.SomeView WHERE FK_Payroll = 'x'" -Estimated
  .\get-plan.ps1 -Server SQL-STG -Database MyDb -Sql "SELECT COUNT(*) FROM dbo.SomeView" -SavePlan C:\temp\full.sqlplan
.NOTES
  Windows authentication only. -Estimated uses SET SHOWPLAN_XML (nothing executes; safe on any size). Without it the query runs
  once with SET STATISTICS XML ON, which adds actual rows, executions and CPU per operator.
#>
param(
  [string]$Server = 'SQL-STG',
  [Parameter(Mandatory)][string]$Database,
  [Parameter(Mandatory)][string]$Sql,
  [switch]$Estimated,
  [int]$TimeoutSec = 900,
  [int]$MinRows = 10000,
  [string]$SavePlan,
  [string]$PlanMatching
)
$ErrorActionPreference = 'Stop'
$cs = "Server=$Server;Database=$Database;Integrated Security=True;TrustServerCertificate=True"
$c = New-Object System.Data.SqlClient.SqlConnection $cs; $c.Open(); $cmd = $c.CreateCommand(); $cmd.CommandTimeout = $TimeoutSec
$mode = if ($Estimated) { 'SHOWPLAN_XML' } else { 'STATISTICS XML' }
$cmd.CommandText = "SET $mode ON"; [void]$cmd.ExecuteNonQuery()
$cmd.CommandText = $Sql
$plan = $null; $plans = @(); $sw = [Diagnostics.Stopwatch]::StartNew()
$rd = $cmd.ExecuteReader()
do {
  if ($rd.FieldCount -eq 1 -and $rd.GetName(0) -like 'Microsoft SQL Server 2005 XML Showplan') { while ($rd.Read()) { $plans += [string]$rd[0] } }
  else { while ($rd.Read()) { } }
} while ($rd.NextResult())
$rd.Close(); $sw.Stop(); $c.Close()
# A procedure or sp_executesql call returns one plan per statement. Pick the one whose statement text matches -PlanMatching
# (for example '#StagedQuery' for a generated Select procedure), otherwise the last plan returned.
if ($PlanMatching) { $plan = $plans | Where-Object { $_ -match [regex]::Escape($PlanMatching) } | Select-Object -First 1 } else { $plan = $plans | Select-Object -Last 1 }
if (-not $plan) { throw "No plan returned$(if ($PlanMatching) { " matching '$PlanMatching' (plans returned: $($plans.Count))" })" }
if ($plans.Count -gt 1) { "NOTE: $($plans.Count) statement plans were returned; showing $(if ($PlanMatching) { "the first matching '$PlanMatching'" } else { 'the last' })." }
if ($SavePlan) { [IO.File]::WriteAllText($SavePlan, $plan) }

$x = [xml]$plan; $ns = New-Object System.Xml.XmlNamespaceManager($x.NameTable); $ns.AddNamespace('p', 'http://schemas.microsoft.com/sqlserver/2004/07/showplan')
function Sum-Attr($node, $attr) { $s = 0.0; foreach ($t in $node.SelectNodes('p:RunTimeInformation/p:RunTimeCountersPerThread', $ns)) { $v = $t.GetAttribute($attr); if ($v) { $s += [double]$v } }; $s }
$st = $x.SelectSingleNode('//p:StmtSimple', $ns)
$qp = $st.SelectSingleNode('p:QueryPlan', $ns)
$dop = $qp.GetAttribute('DegreeOfParallelism'); if (-not $dop) { $dop = '1 (serial)' }
"MODE: $(if ($Estimated) { 'estimated (nothing executed)' } else { "actual, ran in {0:N1}s" -f $sw.Elapsed.TotalSeconds })  estCost=$($st.GetAttribute('StatementSubTreeCost'))  DOP=$dop"
$abort = $st.GetAttribute('StatementOptmEarlyAbortReason')
"OPTIMIZER: level=$($st.GetAttribute('StatementOptmLevel')) earlyAbort=$(if ($abort) { $abort } else { 'none' }) compile=$($qp.GetAttribute('CompileTime'))ms operators=$($x.SelectNodes('//p:RelOp', $ns).Count)"
if ($abort -eq 'TimeOut') { "WARNING: the optimizer ran out of time and stopped searching, so this plan is the best found so far, not the best. Reduce the query's complexity (fewer joins and repeated view expansions) instead of tuning indexes; a materialized table removes the problem." }
if ($abort -eq 'MemoryLimitExceeded') { "WARNING: the optimizer ran out of memory while compiling; simplify the query." }
$mg = $qp.SelectSingleNode('p:MemoryGrantInfo', $ns); if ($mg) { "memory grant KB: requested=$($mg.GetAttribute('RequestedMemory')) granted=$($mg.GetAttribute('GrantedMemory'))" }
foreach ($w in $x.SelectNodes('//p:Warnings/*', $ns)) { "WARNING: " + $w.LocalName + ' ' + (($w.Attributes | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ' ') }
foreach ($w in $x.SelectNodes('//p:PlanAffectingConvert', $ns)) { "WARNING: implicit conversion that affects the plan: $($w.GetAttribute('Expression'))" }

$rows = foreach ($o in $x.SelectNodes('//p:RelOp', $ns)) {
  $pop = $o.GetAttribute('PhysicalOp')
  $own = $o.SelectSingleNode('p:IndexScan/p:Object', $ns)
  $isAccess = $pop -match 'Scan|Seek|Lookup'
  $idx = $o.SelectSingleNode('p:IndexScan', $ns)
  $est = [double]$o.GetAttribute('EstimateRows'); $exec = [double]$o.GetAttribute('EstimateExecutions'); if ($exec -le 0) { $exec = 1 }
  $estRead = if ($o.GetAttribute('EstimatedRowsRead')) { [double]$o.GetAttribute('EstimatedRowsRead') } else { $est }
  $act = Sum-Attr $o 'ActualRows'; $actRead = Sum-Attr $o 'ActualRowsRead'; if ($actRead -eq 0) { $actRead = $act }
  $actExec = Sum-Attr $o 'ActualExecutions'
  [pscustomobject]@{
    Id = $o.GetAttribute('NodeId'); Op = $pop; Logical = $o.GetAttribute('LogicalOp')
    Table = $(if ($own) { ($own.GetAttribute('Table') -replace '[\[\]]', '') } else { '' })
    Index = $(if ($own) { ($own.GetAttribute('Index') -replace '[\[\]]', '') } else { '' })
    TableRows = $(if ($o.GetAttribute('TableCardinality')) { [double]$o.GetAttribute('TableCardinality') } else { 0 })
    SeekPred = [bool]$o.SelectSingleNode('p:IndexScan/p:SeekPredicates', $ns)
    EstRows = $est; EstExec = $exec; EstTotalRead = $estRead * $exec
    ActRows = $act; ActRead = $actRead; ActExec = $actExec
    CpuMs = Sum-Attr $o 'ActualCPUms'
    Access = $isAccess
  }
}
$hasActual = ($rows | Measure-Object ActRows -Sum).Sum -gt 0
"`n== Access to large tables (>= $MinRows rows): scans with no seek predicate are the usual defect"
$big = $rows | Where-Object { $_.Access -and $_.TableRows -ge $MinRows }
if ($big) {
  $big | Sort-Object { if ($hasActual) { $_.ActRead } else { $_.EstTotalRead } } -Descending | ForEach-Object {
    $kind = if ($_.Op -match 'Seek' -and $_.SeekPred) { 'SEEK' } elseif ($_.Op -match 'Lookup') { 'LOOKUP' } else { 'SCAN' }
    $reads = if ($hasActual) { "actualRead={0:N0} (estRead={1:N0}) execs={2:N0}" -f $_.ActRead, $_.EstTotalRead, $_.ActExec } else { "estRead={0:N0} estExecs={1:N0}" -f $_.EstTotalRead, $_.EstExec }
    "{0,-6} {1,-30} idx={2,-40} tableRows={3,10:N0}  {4}" -f $kind, $_.Table, $_.Index, $_.TableRows, $reads
  }
} else { '(none)' }
"`n== Shape flags"
$flags = @()
foreach ($r in $rows) {
  if ($r.Op -match 'Spool') { $flags += "SPOOL  node $($r.Id) $($r.Logical) $($r.Op): rows=$([long]$(if($hasActual){$r.ActRows}else{$r.EstRows*$r.EstExec})) est=$([long]$r.EstRows) -> a spool usually means a missing or non-covering index (temporary index built at run time)" }
  if ($r.Op -eq 'Key Lookup' -or ($r.Op -match 'Lookup')) { $flags += "LOOKUP node $($r.Id) on $($r.Table).$($r.Index): execs=$([long]$(if($hasActual){$r.ActExec}else{$r.EstExec})) -> consider an included-column (covering) index" }
  if ($r.Op -match '^Sort|Distinct Sort') { $flags += "SORT   node $($r.Id): rows=$([long]$(if($hasActual){$r.ActRows}else{$r.EstRows}))" }
  if ($hasActual -and $r.Access -eq $false -and $r.EstRows -ge 1 -and $r.ActRows -gt 0) { $ratio = [math]::Max($r.ActRows / [math]::Max($r.EstRows * [math]::Max($r.ActExec, 1), 1), ($r.EstRows * [math]::Max($r.ActExec, 1)) / [math]::Max($r.ActRows, 1)); if ($ratio -ge 100 -and $r.ActRows -ge 1000) { $flags += "MISESTIMATE node $($r.Id) $($r.Op): est=$([long]($r.EstRows*[math]::Max($r.ActExec,1))) actual=$([long]$r.ActRows) (x$([int]$ratio))" } }
}
$flags | Select-Object -First 25
if (-not $flags) { '(none)' }
$mi = $x.SelectNodes('//p:MissingIndex', $ns)
if ($mi.Count) { "`n== Missing index hints from the optimizer (treat as evidence, not instructions)"; foreach ($m in $mi) { "{0}.{1}: equality=[{2}] inequality=[{3}] include=[{4}]" -f $m.GetAttribute('Schema'), $m.GetAttribute('Table'), (($m.SelectNodes('p:ColumnGroup[@Usage="EQUALITY"]/p:Column', $ns) | % { $_.GetAttribute('Name') }) -join ','), (($m.SelectNodes('p:ColumnGroup[@Usage="INEQUALITY"]/p:Column', $ns) | % { $_.GetAttribute('Name') }) -join ','), (($m.SelectNodes('p:ColumnGroup[@Usage="INCLUDE"]/p:Column', $ns) | % { $_.GetAttribute('Name') }) -join ',') } }
if ($hasActual) {
  "`n== Heaviest operators by cumulative CPU ms (row-mode CPU includes children; subtract the child to find the operator's own cost)"
  $rows | Sort-Object CpuMs -Descending | Select-Object -First 8 | Format-Table Id, Op, Table, ActRows, EstRows, CpuMs -AutoSize | Out-String -Width 200
}
