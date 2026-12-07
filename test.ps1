# test.ps1

$body = @{
  presetId = "marketing_site"
  rawInput = "Hey, need a modern website quickly for my bakery. Keep it simple and clean with a full menu page and contact form. Maybe online orders ASAP if possible. Make sure it works well on mobile phones."
} | ConvertTo-Json

$res = Invoke-RestMethod -Uri "http://localhost:3000/api/analyze" -Method Post -ContentType "application/json" -Body $body

Write-Host "Mode:" $res.meta.mode "| Model:" $res.meta.modelUsed "| Latency:" "$($res.meta.latencyMs)ms"
Write-Host "Warning:" $res.meta.warning
Write-Host "Clarity Score:" "$($res.clarity.score)/100 ($($res.clarity.riskLevel))"
Write-Host "Clauses:" $res.clauses.Count "| Confirmed:" ($res.requirements | Where-Object {$_.status -eq 'Confirmed'}).Count "| Unclear:" ($res.requirements | Where-Object {$_.status -eq 'Unclear'}).Count "| Triage:" ($res.requirements | Where-Object {$_.status -eq 'Needs_User_Call'}).Count "| Missing Pillars:" $res.missingDecisions.Count
$res | ConvertTo-Json -Depth 6