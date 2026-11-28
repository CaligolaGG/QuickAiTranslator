# Serves the app on http://localhost:8765 so the browser is allowed to call Ollama.
# Uses only built-in .NET (HttpListener) - nothing to install. Close the window to stop.
# Only the file types listed in $types, inside this folder, are served.
$port = 8765
$url  = "http://localhost:$port/"
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$types = @{
    '.html'  = 'text/html; charset=utf-8'
    '.css'   = 'text/css; charset=utf-8'
    '.js'    = 'text/javascript; charset=utf-8'
    '.mjs'   = 'text/javascript; charset=utf-8'
    '.json'  = 'application/json; charset=utf-8'
    # pdf.js (vendor/pdfjs): decoders, character maps, fonts, color profiles
    '.wasm'  = 'application/wasm'
    '.bcmap' = 'application/octet-stream'
    '.pfb'   = 'application/octet-stream'
    '.ttf'   = 'font/ttf'
    '.icc'   = 'application/octet-stream'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try {
    $listener.Start()
} catch {
    # Port already in use: most likely the app is already running.
    Start-Process $url
    exit
}

Start-Process $url
Write-Host "Quick AI Translator running at $url"
Write-Host "Close this window to stop."

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $res = $ctx.Response
        try {
            $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
            if ($rel -eq '') { $rel = 'index.html' }
            $path = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
            $ext  = [System.IO.Path]::GetExtension($path).ToLower()
            $inside = $path.StartsWith($root + [System.IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)

            if ($inside -and $types.ContainsKey($ext) -and (Test-Path -LiteralPath $path -PathType Leaf)) {
                $bytes = [System.IO.File]::ReadAllBytes($path)   # read on every request, so edits show on refresh
                $res.ContentType = $types[$ext]
                $res.Headers.Add('Cache-Control', 'no-store')
            } else {
                $res.StatusCode = 404
                $bytes = [System.Text.Encoding]::UTF8.GetBytes('Not found')
            }
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } catch {
            $res.StatusCode = 500
        } finally {
            $res.Close()
        }
    }
} finally {
    $listener.Stop()
}
