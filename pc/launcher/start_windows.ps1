$ErrorActionPreference = 'Stop'
$wwwRoot = Join-Path (Split-Path -Parent $PSScriptRoot) 'www'
$remotePages = 'https://yasser899.github.io/weather-sandbox-2d/'

# Find a free TCP port on 127.0.0.1
$tcp = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
$tcp.Start()
$port = $tcp.LocalEndpoint.Port
$tcp.Stop()

$prefix = "http://127.0.0.1:$port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()

$url = "${prefix}index.html"
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Weather Sandbox 2D (PC Desktop Edition)" -ForegroundColor Cyan
Write-Host "  Running at: $url" -ForegroundColor Green
Write-Host "  Keep this window open while playing." -ForegroundColor Yellow
Write-Host "==========================================" -ForegroundColor Cyan

# Launch in standalone desktop app mode (Edge or Chrome), fallback to default browser
$browserPaths = @(
    "$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles (x86)\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$launched = $false
foreach ($bp in $browserPaths) {
    if (Test-Path $bp) {
        Start-Process -FilePath $bp -ArgumentList "--app=$url --window-size=1280,800"
        $launched = $true
        break
    }
}
if (-not $launched) {
    Start-Process $url
}

$mimeMap = @{
    '.html' = 'text/html; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.glsl' = 'text/plain; charset=utf-8'
    '.vert' = 'text/plain; charset=utf-8'
    '.frag' = 'text/plain; charset=utf-8'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.ico'  = 'image/x-icon'
    '.svg'  = 'image/svg+xml'
    '.m4a'  = 'audio/mp4'
    '.mp3'  = 'audio/mpeg'
    '.wav'  = 'audio/wav'
}

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response
        try {
            $rel = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath.TrimStart('/'))
            if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
            $safeRel = $rel -replace '/', [System.IO.Path]::DirectorySeparatorChar
            $fullPath = [System.IO.Path]::GetFullPath((Join-Path $wwwRoot $safeRel))
            if (-not $fullPath.StartsWith([System.IO.Path]::GetFullPath($wwwRoot))) {
                $res.StatusCode = 403
                $res.Close()
                continue
            }
            if (Test-Path $fullPath -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
                $res.ContentType = if ($mimeMap.ContainsKey($ext)) { $mimeMap[$ext] } else { 'application/octet-stream' }
                $res.AddHeader('Cache-Control', 'no-cache')
                $res.AddHeader('Access-Control-Allow-Origin', '*')
                $bytes = [System.IO.File]::ReadAllBytes($fullPath)
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            } elseif ($rel.StartsWith('saves/')) {
                $res.StatusCode = 302
                $res.RedirectLocation = $remotePages + ($rel -replace ' ', '%20')
            } else {
                $res.StatusCode = 404
            }
        } catch {
            $res.StatusCode = 500
        } finally {
            try { $res.Close() } catch {}
        }
    }
} finally {
    $listener.Stop()
}
