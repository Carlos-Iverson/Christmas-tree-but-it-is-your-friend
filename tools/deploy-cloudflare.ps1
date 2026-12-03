# TREE ME — 一键部署到 Cloudflare Workers
#
# 用法（在 PowerShell 里，项目根目录或任意位置都行）：
#   powershell -ExecutionPolicy Bypass -File .\tools\deploy-cloudflare.ps1
#
# 它做四件事：
#   1. 检查 node / wrangler
#   2. 登录 Cloudflare（会弹浏览器）
#   3. 创建（或复用）D1 数据库 tree-me，并把 database_id 写进 wrangler.toml
#   4. 建表 + 部署，最后打印线上地址

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Step($n, $text) {
  Write-Host ""
  Write-Host "[$n] $text" -ForegroundColor Cyan
  Write-Host ("-" * 60) -ForegroundColor DarkGray
}
function Ok($text) { Write-Host "    OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "    !!  $text" -ForegroundColor Yellow }
function Die($text) {
  Write-Host ""
  Write-Host "停止：$text" -ForegroundColor Red
  exit 1
}

Write-Host ""
Write-Host "TREE ME  →  Cloudflare Workers" -ForegroundColor White
Write-Host "项目目录：$root" -ForegroundColor DarkGray

# ---------------------------------------------------------------- 1. node
Step 1 "检查 Node.js"
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host ""
  Write-Host "没找到 node。先装 Node.js LTS（一条命令，会弹 UAC 授权）：" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "    winget install OpenJS.NodeJS.LTS" -ForegroundColor White
  Write-Host ""
  Write-Host "装完【关掉这个窗口，重新打开 PowerShell】，再跑一次本脚本。" -ForegroundColor White
  Write-Host "（PATH 要刷新，所以必须开新窗口）" -ForegroundColor DarkGray
  exit 0
}
$nodeVer = (& node --version) 2>&1
Ok "node $nodeVer"
if ([int]($nodeVer.TrimStart('v').Split('.')[0]) -lt 18) { Die "Node 版本太低（需要 18+）" }

# ---------------------------------------------------------------- 2. wrangler
Step 2 "检查 wrangler"
$wrangler = Get-Command wrangler -ErrorAction SilentlyContinue
if (-not $wrangler) {
  Warn "没装 wrangler，正在全局安装（约 30 秒）"
  & npm install -g wrangler 2>&1 | ForEach-Object { "    $_" }
  if ($LASTEXITCODE -ne 0) { Die "wrangler 安装失败，检查网络或换 npm 源" }
  $wrangler = Get-Command wrangler -ErrorAction SilentlyContinue
}
if (-not $wrangler) {
  $fallback = Join-Path $env:APPDATA 'npm\wrangler.cmd'
  if (Test-Path $fallback) { $wranglerPath = $fallback }
  else { Die "wrangler 装好了但找不到命令，请重开 PowerShell 再试" }
} else {
  $wranglerPath = $wrangler.Source
}
Ok "wrangler $(& $wranglerPath --version)"

# ---------------------------------------------------------------- 3. login
Step 3 "登录 Cloudflare"
$who = & $wranglerPath whoami 2>&1 | Out-String
if ($who -match 'not authenticated|You are not logged in|not logged in') {
  Warn "需要登录：浏览器会打开一个授权页，点 Allow 就行"
  & $wranglerPath login 2>&1 | ForEach-Object { "    $_" }
  $who = & $wranglerPath whoami 2>&1 | Out-String
}
if ($who -match 'not authenticated|not logged in') { Die "登录没完成，重跑一次脚本" }
$accountLine = ($who -split "`n" | Where-Object { $_ -match 'Account|帐号|账号' } | Select-Object -First 1)
if ($accountLine) { Ok $accountLine.Trim() }
Ok "已登录"

# ---------------------------------------------------------------- 4. D1
Step 4 "准备 D1 数据库 tree-me"
$dbId = ''
try {
  $listJson = & $wranglerPath d1 list --json 2>$null | Out-String
  $dbs = $listJson | ConvertFrom-Json -ErrorAction Stop
  $existing = $dbs | Where-Object { $_.name -eq 'tree-me' } | Select-Object -First 1
  if ($existing) {
    $dbId = $existing.uuid
    Ok "复用已有数据库 tree-me ($dbId)"
  }
} catch {
  Warn "读取数据库列表失败，继续尝试创建"
}

if (-not $dbId) {
  Warn "创建新数据库…"
  $createOut = & $wranglerPath d1 create tree-me 2>&1 | Out-String
  Write-Host $createOut -ForegroundColor DarkGray
  $m = [regex]::Match($createOut, 'database_id\s*=\s*"([0-9a-f-]{36})"')
  if (-not $m.Success) { $m = [regex]::Match($createOut, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})') }
  if (-not $m.Success) { Die "没解析到 database_id，请把上面输出贴给我" }
  $dbId = $m.Groups[1].Value
  Ok "数据库创建成功 ($dbId)"
}

# 写回 wrangler.toml
$tomlPath = Join-Path $root 'wrangler.toml'
$toml = Get-Content $tomlPath -Raw -Encoding UTF8
$toml = [regex]::Replace($toml, 'database_id\s*=\s*"[^"]*"', "database_id = `"$dbId`"")
Set-Content -LiteralPath $tomlPath -Value $toml -Encoding UTF8
Ok "database_id 已写入 wrangler.toml"

# ---------------------------------------------------------------- 5. schema
Step 5 "建表"
$schema = Join-Path $root 'worker\schema.sql'
& $wranglerPath d1 execute tree-me --remote --file=$schema --yes 2>&1 | ForEach-Object { "    $_" }
if ($LASTEXITCODE -ne 0) { Die "建表失败（如果提示表已存在可以忽略，重跑一次脚本）" }
Ok "表已就绪"

# ---------------------------------------------------------------- 6. deploy
Step 6 "部署"
$deployOut = & $wranglerPath deploy 2>&1 | Out-String
Write-Host $deployOut -ForegroundColor DarkGray
if ($LASTEXITCODE -ne 0) { Die "部署失败，看上面的报错" }

$url = ([regex]::Match($deployOut, 'https://[a-z0-9-]+(\.[a-z0-9-]+)*\.workers\.dev')).Value

Write-Host ""
Write-Host ("=" * 60) -ForegroundColor Green
Write-Host " 部署完成" -ForegroundColor Green
Write-Host ("=" * 60) -ForegroundColor Green
if ($url) {
  Write-Host ""
  Write-Host "  站点： $url" -ForegroundColor White
  Write-Host "  分享页：$url/view.html?id=<树编号>" -ForegroundColor DarkGray
  Write-Host ""
  Write-Host "  下一步：" -ForegroundColor Cyan
  Write-Host "  1. 打开 $url ，做一棵树，点相机按钮，看贺卡右下角有没有二维码"
  Write-Host "  2. 手机扫码，应该能打开只读分享页"
  Write-Host "  3. 想改成自己的署名：编辑 js/config.js 的 author，然后重跑："
  Write-Host "     npx wrangler deploy" -ForegroundColor White
} else {
  Warn "没从输出里解析到 workers.dev 地址，去 Cloudflare Dashboard 看一下"
}
Write-Host ""
