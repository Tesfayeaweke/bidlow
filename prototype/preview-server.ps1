param(
  [int]$Port = 8765,
  [string]$Root = "C:\Users\tesfa\.gemini\antigravity\scratch\howlow\prototype\public"
)

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "HOWLOW preview server listening on http://127.0.0.1:$Port/"

$mimeTypes = @{
  ".html"  = "text/html; charset=utf-8"
  ".js"    = "application/javascript; charset=utf-8"
  ".css"   = "text/css; charset=utf-8"
  ".json"  = "application/json; charset=utf-8"
  ".png"   = "image/png"
  ".jpg"   = "image/jpeg"
  ".svg"   = "image/svg+xml"
  ".woff2" = "font/woff2"
}

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    $stream = $client.GetStream()
    $reader = [System.IO.StreamReader]::new($stream)

    $requestLine = $reader.ReadLine()
    while ($reader.Peek() -ge 0) {
      $line = $reader.ReadLine()
      if ([string]::IsNullOrEmpty($line)) { break }
    }

    $reqPath = "/"
    if ($requestLine -match '^[A-Z]+\s+([^\s?]+)') {
      $reqPath = $Matches[1]
    }
    if ($reqPath -eq "/") { $reqPath = "/index.html" }

    $relPath = $reqPath.TrimStart('/').Replace('/', '\')
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $relPath))
    $rootFull = [System.IO.Path]::GetFullPath($Root)

    if ($fullPath.StartsWith($rootFull) -and (Test-Path $fullPath -PathType Leaf)) {
      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
      $mime = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
      $header = "HTTP/1.1 200 OK`r`nContent-Type: $mime`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n"
      $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($headerBytes, 0, $headerBytes.Length)
      $stream.Write($bytes, 0, $bytes.Length)
    } else {
      $body = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found")
      $header = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
      $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
      $stream.Write($headerBytes, 0, $headerBytes.Length)
      $stream.Write($body, 0, $body.Length)
    }

    $stream.Flush()
    $client.Close()
  }
} finally {
  $listener.Stop()
}
