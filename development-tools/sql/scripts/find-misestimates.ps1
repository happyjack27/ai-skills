param([Parameter(Mandatory)][string]$Plan, [double]$Ratio = 4, [long]$MinRows = 300)
$x = [xml](Get-Content $Plan -Raw); $ns = New-Object System.Xml.XmlNamespaceManager($x.NameTable); $ns.AddNamespace('p', 'http://schemas.microsoft.com/sqlserver/2004/07/showplan')
function Sum-Attr($n, $a) { $s = 0.0; foreach ($t in $n.SelectNodes('p:RunTimeInformation/p:RunTimeCountersPerThread', $ns)) { $v = $t.GetAttribute($a); if ($v) { $s += [double]$v } }; $s }
$out = foreach ($o in $x.SelectNodes('//p:RelOp', $ns)) {
  $act = Sum-Attr $o 'ActualRows'; $exec = Sum-Attr $o 'ActualExecutions'; if ($exec -lt 1) { $exec = 1 }
  $est = [double]$o.GetAttribute('EstimateRows')
  # EstimateRows in the plan XML is the estimate for ALL executions of the operator (SSMS divides it by executions to show "per execution"),
  # so compare it directly with the actual rows summed over all executions. Do not multiply by executions.
  $estTotal = $est
  if ($act -ge $MinRows -or $estTotal -ge $MinRows) {
    $r = [math]::Max($act / [math]::Max($estTotal, 1), $estTotal / [math]::Max($act, 1))
    if ($r -ge $Ratio) {
      $obj = $o.SelectSingleNode('p:IndexScan/p:Object', $ns)
      [pscustomobject]@{ Node = $o.GetAttribute('NodeId'); Op = $o.GetAttribute('PhysicalOp'); Table = $(if ($obj) { $obj.GetAttribute('Table') -replace '[\[\]]', '' } else { '' }); Est = [long]$estTotal; Actual = [long]$act; Factor = [math]::Round($r, 1); Under = ($act -gt $estTotal) }
    }
  }
}
$out | Sort-Object Node | Format-Table -AutoSize | Out-String -Width 200
