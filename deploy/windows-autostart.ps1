# Run ONCE in PowerShell as Administrator (right-click PowerShell -> "Run as administrator"):
#   powershell -ExecutionPolicy Bypass -File d:\pishkar\pishkar\deploy\windows-autostart.ps1
#
# Optional mode (auto-login Windows desktop at boot instead of keeping lock screen):
#   powershell -ExecutionPolicy Bypass -File d:\pishkar\pishkar\deploy\windows-autostart.ps1 -AutoLogon
#
# What this does for BOTH Pishkar (port 8888) and Jobyar (ports 80/443, pm2):
#   1. Ensures .wslconfig keeps WSL running (vmIdleTimeout=-1) with mirrored networking.
#   2. Ensures Windows Firewall allows TCP 8888, 80, 443 and Hyper-V firewall allows WSL inbound.
#   3. Disables Windows sleep/hibernate on AC power.
#   4. Enables all required WSL systemd services (nginx, pishkar-backend, pishkar-expire.timer, pm2-root, postgresql).
#   5. Registers a Windows boot task (AtStartup) so WSL and both apps come up after power loss
#      without needing to unlock Windows (or sets AutoAdminLogon if -AutoLogon is used).
#
# Note: Also enable "AC Power Recovery / Restore on AC Power Loss -> Power On" in your PC BIOS
#       if you want the PC itself to turn on automatically when electricity returns.

param(
  [switch]$AutoLogon,
  [string]$TaskName = 'WSL-Pishkar-Jobyar-AutoStart',
  [string]$Distro = 'Ubuntu'
)

$ErrorActionPreference = 'Stop'

function Assert-Administrator {
  $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Please run PowerShell as Administrator and re-run this script.'
  }
}

function Ensure-WslConfig {
  $cfg = Join-Path $env:USERPROFILE '.wslconfig'
  $text = if (Test-Path $cfg) { Get-Content $cfg -Raw } else { '' }
  if ($text -notmatch '(?m)^\[wsl2\]') {
    $text += "`r`n[wsl2]`r`n"
  }
  foreach ($kv in 'networkingMode=mirrored', 'vmIdleTimeout=-1') {
    $k = $kv.Split('=')[0]
    if ($text -match "(?m)^$k=") {
      $text = $text -replace "(?m)^$k=.*", $kv
    } else {
      $text = $text -replace '(?m)^\[wsl2\]\s*$', "[wsl2]`r`n$kv"
    }
  }
  Set-Content -Path $cfg -Value ($text.Trim() + "`r`n") -Encoding ASCII
  Write-Host "[OK] Updated $cfg"
}

function Ensure-FirewallRules {
  if (-not (Get-NetFirewallRule -DisplayName 'Pishkar HTTP 8888 in' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'Pishkar HTTP 8888 in' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8888 -Profile Any | Out-Null
    Write-Host '[OK] Added Windows Firewall rule: Pishkar HTTP 8888 in'
  }
  if (-not (Get-NetFirewallRule -DisplayName 'Jobyar HTTP/HTTPS in' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'Jobyar HTTP/HTTPS in' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80, 443 -Profile Any | Out-Null
    Write-Host '[OK] Added Windows Firewall rule: Jobyar HTTP/HTTPS in'
  }
  $hv = Get-NetFirewallHyperVVMSetting -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($hv) {
    Set-NetFirewallHyperVVMSetting -Name $hv.Name -DefaultInboundAction Allow
    Write-Host '[OK] Hyper-V WSL firewall DefaultInboundAction = Allow'
  }
}

function Ensure-WslServices {
  $cmd = @'
set -e
for unit in nginx pishkar-backend pishkar-expire.timer pm2-root postgresql; do
  if systemctl list-unit-files | grep -q "^${unit}"; then
    systemctl enable --now "$unit" >/dev/null 2>&1 || systemctl enable "$unit" >/dev/null 2>&1 || true
  fi
done
systemctl is-active nginx pishkar-backend pishkar-expire.timer pm2-root
'@
  wsl -d $Distro -u root -- bash -c $cmd
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to verify systemd services inside WSL distro '$Distro'."
  }
  Write-Host '[OK] WSL systemd services enabled and active'
}

function Register-BootTask {
  param([string]$UserName, [string]$PlainPassword)

  $action = New-ScheduledTaskAction -Execute 'wsl.exe' -Argument "-d $Distro -u root --exec /usr/bin/sleep infinity"
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $trigger.Delay = 'PT15S'
  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

  if ([string]::IsNullOrEmpty($PlainPassword)) {
    throw 'A non-empty Windows password is required for AtStartup scheduled task. If your account has no password, re-run with -AutoLogon.'
  }

  Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -User $UserName `
    -Password $PlainPassword `
    -RunLevel Highest `
    -Force | Out-Null

  Write-Host "[OK] Registered boot task '$TaskName' (runs 15s after Windows startup, even before login)"
}

function Enable-AutoLogon {
  param([string]$UserName, [string]$PlainPassword)

  $winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
  Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '1'
  Set-ItemProperty -Path $winlogon -Name 'DefaultUserName' -Value $UserName
  Set-ItemProperty -Path $winlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME
  Set-ItemProperty -Path $winlogon -Name 'DefaultPassword' -Value $PlainPassword
  Write-Host "[OK] Enabled Windows AutoAdminLogon for $UserName (Startup\jobyar-wsl-keepalive.vbs will launch WSL)"
}

Assert-Administrator
Ensure-WslConfig
Ensure-FirewallRules
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
Write-Host '[OK] Disabled AC standby and hibernation'

Ensure-WslServices

$fullUser = "$env:USERDOMAIN\$env:USERNAME"
Write-Host ""
$secPass = Read-Host "Enter Windows password for $fullUser (leave empty ONLY if this account has no password)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPass)
try {
  $plainPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
} finally {
  if ($bstr -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

if ($AutoLogon) {
  Enable-AutoLogon -UserName $env:USERNAME -PlainPassword $plainPass
} else {
  Register-BootTask -UserName $fullUser -PlainPassword $plainPass
}

Write-Host ""
Write-Host 'Checking live endpoints...'
try {
  $pishkar = (Invoke-WebRequest -Uri 'http://127.0.0.1:8888/api/health/' -TimeoutSec 5 -UseBasicParsing).StatusCode
  Write-Host "[OK] Pishkar (http://127.0.0.1:8888/api/health/) -> HTTP $pishkar"
} catch {
  Write-Warning "Pishkar health check failed: $($_.Exception.Message)"
}
try {
  $jobyar = (Invoke-WebRequest -Uri 'http://127.0.0.1:3000/' -TimeoutSec 5 -UseBasicParsing).StatusCode
  Write-Host "[OK] Jobyar  (http://127.0.0.1:3000/)           -> HTTP $jobyar"
} catch {
  Write-Warning "Jobyar health check failed: $($_.Exception.Message)"
}

Write-Host ""
Write-Host 'Done! Both Pishkar and Jobyar will start automatically when Windows boots.'
