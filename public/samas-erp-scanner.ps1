param(
  [string]$ApiUrl,
  [string]$PairingCode,
  [string]$PortName,
  [ValidateRange(1200, 115200)]
  [int]$BaudRate = 9600,
  [switch]$DtrEnable,
  [switch]$RtsEnable
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System

$dataDirectory = Join-Path $env:APPDATA "SAMAS-ERP"
$settingsPath = Join-Path $dataDirectory "scanner-settings.json"
$queuePath = Join-Path $dataDirectory "scanner-outbox.jsonl"
$script:pendingScans = [System.Collections.Generic.List[object]]::new()
$script:authBlocked = $false
$script:nextRetryAt = [DateTime]::UtcNow

function Get-HttpStatusCode([System.Management.Automation.ErrorRecord]$ErrorRecord) {
  $response = $ErrorRecord.Exception.Response
  if ($null -ne $response -and $null -ne $response.StatusCode) {
    return [int]$response.StatusCode
  }
  return 0
}

function Get-ApiError([System.Management.Automation.ErrorRecord]$ErrorRecord) {
  if ($ErrorRecord.ErrorDetails.Message) {
    try {
      $body = $ErrorRecord.ErrorDetails.Message | ConvertFrom-Json
      if ($body.error) { return [string]$body.error }
    } catch {
      return $ErrorRecord.Exception.Message
    }
  }
  return $ErrorRecord.Exception.Message
}

function Save-Settings([string]$Url, [string]$DeviceId, [string]$Token) {
  $secureToken = ConvertTo-SecureString -String $Token -AsPlainText -Force
  $settings = [ordered]@{
    apiUrl = $Url
    deviceId = $DeviceId
    protectedToken = ConvertFrom-SecureString -SecureString $secureToken
  }
  $settings | ConvertTo-Json -Compress | Set-Content -Path $settingsPath -Encoding UTF8
}

function Get-PlainToken([string]$ProtectedToken) {
  $secureToken = ConvertTo-SecureString -String $ProtectedToken
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
}

function Select-ScannerPort {
  $ports = @([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object)
  if ($ports.Count -eq 0) {
    throw "Kullanilabilir COM portu bulunamadi. Okuyucuyu USB-COM modunda baglayip yeniden deneyin."
  }
  if ([string]::IsNullOrWhiteSpace($PortName)) {
    Write-Host "Bulunan seri portlar:"
    for ($index = 0; $index -lt $ports.Count; $index++) {
      Write-Host "  $($index + 1). $($ports[$index])"
    }
    $selection = Read-Host "Okuyucunun port numarasini veya adini girin (ornek: COM3)"
    $selectedIndex = 0
    if ([int]::TryParse($selection, [ref]$selectedIndex) -and $selectedIndex -ge 1 -and $selectedIndex -le $ports.Count) {
      $script:PortName = $ports[$selectedIndex - 1]
    } elseif ($ports -contains $selection.ToUpperInvariant()) {
      $script:PortName = $selection.ToUpperInvariant()
    } else {
      throw "Secilen seri port mevcut degil: $selection"
    }
  } elseif ($ports -notcontains $PortName) {
    throw "Seri port bulunamadi: $PortName"
  }
  return $script:PortName
}

function Save-PendingScans {
  if ($script:pendingScans.Count -eq 0) {
    if (Test-Path $queuePath) { Remove-Item -LiteralPath $queuePath -Force }
    return
  }
  $lines = @($script:pendingScans | ForEach-Object { ConvertTo-Json -InputObject $_ -Compress })
  [IO.File]::WriteAllLines($queuePath, [string[]]$lines, [Text.UTF8Encoding]::new($false))
}

function Read-PendingScans {
  if (-not (Test-Path $queuePath)) { return }
  foreach ($line in Get-Content -LiteralPath $queuePath) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
      $scan = $line | ConvertFrom-Json
      if ($scan.id -and $scan.code) { $script:pendingScans.Add($scan) }
      else { Write-Warning "Gecersiz bekleyen okutma kaydi atlandi." }
    } catch {
      Write-Warning "Bekleyen okutma kuyrugundaki bir kayit okunamadi: $($_.Exception.Message)"
    }
  }
}

function Get-NormalizedCode([string]$RawCode) {
  return $RawCode.Trim().Trim([char[]]@("*")).ToUpperInvariant() -replace "^(IN|OUT)\*", '$1-'
}

function Send-PendingScans {
  if ($script:authBlocked -or $script:pendingScans.Count -eq 0) { return }

  $remaining = [System.Collections.Generic.List[object]]::new()
  $currentScans = @($script:pendingScans)
  for ($index = 0; $index -lt $currentScans.Count; $index++) {
    $scan = $currentScans[$index]
    try {
      $body = @{ id = $scan.id; code = $scan.code } | ConvertTo-Json -Compress
      $result = Invoke-RestMethod -Uri "$script:apiUrl/api/scanner-scans" -Method Post -ContentType "application/json" -Headers @{ Authorization = "Bearer $script:token" } -Body $body -TimeoutSec 10
      if ($result.recorded) {
        Write-Host "Stok hareketi kaydedildi: $($scan.code)" -ForegroundColor Green
      } else {
        Write-Host "Okutma daha once kaydedilmisti: $($scan.code)" -ForegroundColor DarkGray
      }
    } catch {
      $statusCode = Get-HttpStatusCode $_
      $message = Get-ApiError $_
      if ($statusCode -ge 400 -and $statusCode -lt 500 -and $statusCode -ne 401 -and $statusCode -ne 403 -and $statusCode -ne 429) {
        Write-Warning "Okutma kaydedilmedi: $message"
        continue
      }
      $remaining.Add($scan)
      if ($statusCode -eq 401 -or $statusCode -eq 403) {
        $script:authBlocked = $true
        Write-Warning "Okuyucu yetkisi gecersiz veya iptal edilmis. Yeni eslestirme yapin. Bekleyen okutmalar korunuyor."
        for ($remainingIndex = $index + 1; $remainingIndex -lt $currentScans.Count; $remainingIndex++) {
          $remaining.Add($currentScans[$remainingIndex])
        }
        break
      }
      Write-Warning "Sunucuya ulasilamadi; okutma kuyruga alindi ve baglanti gelince yeniden denenecek. $message"
    }
  }
  $script:pendingScans = $remaining
  $script:nextRetryAt = [DateTime]::UtcNow.AddSeconds(5)
  Save-PendingScans
}

function Submit-ScannerCode([string]$RawCode) {
  $code = Get-NormalizedCode $RawCode
  if ([string]::IsNullOrWhiteSpace($code)) { return }
  if ($code -notmatch "^(IN|OUT)-") {
    Write-Warning "Okutma IN- veya OUT- ile baslamiyor; atlandi: $code"
    return
  }
  if ($code.Length -gt 128) {
    Write-Warning "Okutma barkodu cok uzun oldugu icin atlandi."
    return
  }

  $script:pendingScans.Add([pscustomobject]@{ id = [guid]::NewGuid().ToString(); code = $code })
  Save-PendingScans
  Send-PendingScans
}

if (-not (Test-Path $dataDirectory)) {
  New-Item -ItemType Directory -Path $dataDirectory -Force | Out-Null
}

if ([string]::IsNullOrWhiteSpace($ApiUrl) -and (Test-Path $settingsPath)) {
  $existingSettings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
  $ApiUrl = [string]$existingSettings.apiUrl
}
if ([string]::IsNullOrWhiteSpace($ApiUrl)) {
  throw "Once SAMAS ERP'den Windows okuyucu icin eslestirme kodu olusturup -ApiUrl ile yeniden calistirin."
}
$ApiUrl = $ApiUrl.TrimEnd("/")
if (-not [Uri]::IsWellFormedUriString($ApiUrl, [UriKind]::Absolute)) {
  throw "API adresi gecersiz: $ApiUrl"
}

$PortName = Select-ScannerPort
if (-not [string]::IsNullOrWhiteSpace($PairingCode)) {
  $pairingBody = @{ code = $PairingCode; name = "$env:COMPUTERNAME - $PortName" } | ConvertTo-Json -Compress
  $pairedDevice = Invoke-RestMethod -Uri "$ApiUrl/api/scanner-pairings/claim" -Method Post -ContentType "application/json" -Body $pairingBody -TimeoutSec 15
  Save-Settings -Url $ApiUrl -DeviceId $pairedDevice.deviceId -Token $pairedDevice.token
  Write-Host "Windows okuyucu SAMAS ERP ile eslestirildi." -ForegroundColor Green
} elseif (Test-Path $settingsPath) {
  $existingSettings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
  if ($existingSettings.apiUrl -ne $ApiUrl) {
    throw "Bu okuyucu baska bir API adresiyle eslestirilmis. Yeniden eslestirmek icin PWA'dan yeni kod alin."
  }
  $script:token = Get-PlainToken ([string]$existingSettings.protectedToken)
} else {
  throw "Eslestirme bilgisi bulunamadi. PWA'dan yeni eslestirme kodu olusturup -PairingCode ile calistirin."
}

if (-not $script:token) {
  $existingSettings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
  $script:token = Get-PlainToken ([string]$existingSettings.protectedToken)
}
$script:apiUrl = $ApiUrl
Read-PendingScans

$serialPort = [System.IO.Ports.SerialPort]::new($PortName, $BaudRate, [System.IO.Ports.Parity]::None, 8, [System.IO.Ports.StopBits]::One)
$serialPort.Handshake = [System.IO.Ports.Handshake]::None
$serialPort.DtrEnable = $DtrEnable.IsPresent
$serialPort.RtsEnable = $RtsEnable.IsPresent
$serialPort.ReadTimeout = 100
$buffer = [Text.StringBuilder]::new()
$lastCharacterAt = [DateTime]::UtcNow
$script:nextRetryAt = [DateTime]::UtcNow

try {
  $serialPort.Open()
  Write-Host "Okuyucu $PortName uzerinde $BaudRate baud ile dinleniyor. Bu pencereyi acik veya kucultulmus birakin; durdurmak icin Ctrl+C." -ForegroundColor Cyan
  if ($script:pendingScans.Count -gt 0) {
    Write-Host "$($script:pendingScans.Count) bekleyen okutma gonderilecek." -ForegroundColor Yellow
    Send-PendingScans
  }

  while ($true) {
    $chunk = $serialPort.ReadExisting()
    if ($chunk.Length -gt 0) {
      foreach ($character in $chunk.ToCharArray()) {
        $characterCode = [int][char]$character
        if ($character -eq "`r" -or $character -eq "`n" -or $character -eq "`t") {
          if ($buffer.Length -gt 0) {
            Submit-ScannerCode $buffer.ToString()
            [void]$buffer.Clear()
          }
        } elseif ($characterCode -ge 32 -and $characterCode -le 126) {
          if ($buffer.Length -lt 128) {
            [void]$buffer.Append($character)
            $lastCharacterAt = [DateTime]::UtcNow
          } else {
            [void]$buffer.Clear()
            Write-Warning "Okutma 128 karakter sinirini asti; atlandi."
          }
        }
      }
    } elseif ($buffer.Length -gt 0 -and ([DateTime]::UtcNow - $lastCharacterAt).TotalMilliseconds -ge 500) {
      Submit-ScannerCode $buffer.ToString()
      [void]$buffer.Clear()
    }

    if ($script:pendingScans.Count -gt 0 -and -not $script:authBlocked -and [DateTime]::UtcNow -ge $script:nextRetryAt) {
      Send-PendingScans
    }
    Start-Sleep -Milliseconds 25
  }
} finally {
  if ($serialPort.IsOpen) { $serialPort.Close() }
  $serialPort.Dispose()
}
