# test.ps1
$body = @{
  presetId = "marketing_site"
  rawInput = "Hey, need a modern website quickly for my bakery."
} | ConvertTo-Json

$res = Invoke-RestMethod -Uri "http://localhost:3000/api/analyze" -Method Post -ContentType "application/json" -Body $body
Write-Host "Mode:" $res.meta.mode "| Model:" $res.meta.modelUsed