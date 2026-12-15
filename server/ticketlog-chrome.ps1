param(
  [Parameter(Mandatory = $true)][string]$StartDate,
  [Parameter(Mandatory = $true)][string]$EndDate,
  [Parameter(Mandatory = $true)][string]$ResultPath,
  [string]$DownloadDir = ""
)

$ErrorActionPreference = "Stop"
trap {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class SouLogChrome {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(int dwFlags, int dx, int dy, int dwData, int dwExtraInfo);
}
"@

function Get-SouLogWindow {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
  for ($i = 0; $i -lt $windows.Count; $i++) {
    $candidate = $windows.Item($i)
    if ($candidate.Current.Name -like "*Sou Log*") { return $candidate }
  }
  return $null
}

function Get-AddressBar($win) {
  $cond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty,
    "Barra de endereço e de pesquisa"
  )
  return $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

function Get-Url($win) {
  $bar = Get-AddressBar $win
  if (-not $bar) { return "" }
  $pattern = $bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  return [string]$pattern.Current.Value
}

function Find-ById($win, $id) {
  $cond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    $id
  )
  return $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

function Find-ByName($win, $name, $type) {
  $nameCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty,
    $name
  )
  if ($type) {
    $typeCond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      $type
    )
    $cond = New-Object System.Windows.Automation.AndCondition($nameCond, $typeCond)
  } else {
    $cond = $nameCond
  }
  return $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

function Click-Element($el) {
  $rect = $el.Current.BoundingRectangle
  if ($rect.Width -le 0 -or $rect.Height -le 0) { throw "O controle do Sou Log não está visível." }
  $x = [int]($rect.X + $rect.Width / 2)
  $y = [int]($rect.Y + $rect.Height / 2)
  [SouLogChrome]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 80
  [SouLogChrome]::mouse_event(0x0002, 0, 0, 0, 0)
  Start-Sleep -Milliseconds 40
  [SouLogChrome]::mouse_event(0x0004, 0, 0, 0, 0)
}

function Invoke-Element($el) {
  try {
    $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    return
  } catch {
    Click-Element $el
  }
}

function Read-Field($win, $id) {
  $el = Find-ById $win $id
  if (-not $el) { return "" }
  $pattern = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  return [string]$pattern.Current.Value
}

function Set-Field($win, $id, $value) {
  $deadline = (Get-Date).AddSeconds(12)
  while ((Get-Date) -lt $deadline) {
    $el = Find-ById $win $id
    if ($el) {
      $pattern = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
      $el.SetFocus()
      $pattern.SetValue($value)
      Start-Sleep -Milliseconds 350
      if ((Read-Field $win $id) -eq $value) { return }
      Click-Element $el
      Start-Sleep -Milliseconds 150
      [System.Windows.Forms.SendKeys]::SendWait("^a")
      [System.Windows.Forms.SendKeys]::SendWait($value)
      [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
      Start-Sleep -Milliseconds 350
      if ((Read-Field $win $id) -eq $value) { return }
    }
    Start-Sleep -Milliseconds 400
  }
  throw "O período do relatório não foi aceito."
}

function Navigate($win, $url) {
  $hwnd = [IntPtr]$win.Current.NativeWindowHandle
  [SouLogChrome]::SetForegroundWindow($hwnd) | Out-Null
  $bar = Get-AddressBar $win
  if (-not $bar) { throw "A barra de endereço do Chrome não foi encontrada." }
  $bar.SetFocus()
  $pattern = $bar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $pattern.SetValue($url)
  [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
}

function Wait-Until($win, [scriptblock]$probe, $seconds, $message) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    $value = & $probe
    if ($value) { return $value }
    Start-Sleep -Milliseconds 500
  }
  throw $message
}

function Page-Has($win, $text) {
  $cond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::NameProperty,
    $text
  )
  return [bool]$win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
}

if (-not $DownloadDir) { $DownloadDir = Join-Path $env:USERPROFILE "Downloads" }
if (-not (Test-Path $DownloadDir)) { throw "A pasta de downloads do Chrome não foi encontrada." }

$win = Get-SouLogWindow
if (-not $win) { throw "A janela do Sou Log+ não está aberta." }

$hwnd = [IntPtr]$win.Current.NativeWindowHandle
[SouLogChrome]::SetForegroundWindow($hwnd) | Out-Null
$previousUrl = Get-Url $win

try {
  Navigate $win "https://plataforma.ticketlog.com.br/reports"
  Wait-Until $win { Get-Url $win } 20 "O Sou Log não abriu a central de relatórios." | Out-Null
  $loggedIn = Wait-Until $win {
    if (Page-Has $win "Central de Relatórios") { return $true }
    if ((Get-Url $win) -match "login|sso|signin") { throw "A sessão aberta do Sou Log expirou." }
    return $false
  } 25 "A sessão aberta do Sou Log não mostrou a central de relatórios."

  if (-not (Find-ById $win "dt_ini")) {
    $search = $null
    $all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    for ($i = 0; $i -lt $all.Count; $i++) {
      $name = [string]$all.Item($i).Current.Name
      if ($name -like "*Encontre aqui rapidamente*") { $search = $all.Item($i); break }
    }
    if (-not $search) { throw "A busca do Sou Log não foi encontrada." }
    Click-Element $search
    Start-Sleep -Milliseconds 400
    [System.Windows.Forms.SendKeys]::SendWait("^a")
    [System.Windows.Forms.SendKeys]::SendWait("Transacoes por Veiculo")

    $result = Wait-Until $win {
      $nodes = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $fallback = $null
      for ($i = 0; $i -lt $nodes.Count; $i++) {
        $node = $nodes.Item($i)
        $name = [string]$node.Current.Name
        $rect = $node.Current.BoundingRectangle
        $visible = $rect.Y -ge 120 -and $rect.Y -le 860 -and $rect.Height -ge 16 -and $rect.Width -ge 80
        if (-not $visible) { continue }
        if ($name -match "Central de Relat" -and $name -match "Ve") { return $node }
        if (-not $fallback -and $name -match "Utiliza..o por Ve") { $fallback = $node }
      }
      return $fallback
    } 15 "A busca do Sou Log não encontrou Transações por Veículo."

    Click-Element $result
  }

  Wait-Until $win { Find-ById $win "dt_ini" } 25 "O relatório Transações por Veículo não abriu na sessão atual." | Out-Null
  Start-Sleep -Seconds 2
  Set-Field $win "dt_ini" $StartDate
  Set-Field $win "dt_fim" $EndDate

  $confirm = Find-ByName $win "Confirmar Filtros" ([System.Windows.Automation.ControlType]::Button)
  if (-not $confirm) { throw "O botão Confirmar Filtros não apareceu." }
  Invoke-Element $confirm

  $generate = Wait-Until $win {
    Find-ByName $win "Gerar" ([System.Windows.Automation.ControlType]::Button)
  } 20 "O Sou Log não abriu a geração do arquivo."

  $excel = Find-ById $win "formatoE"
  if ($excel) {
    try { $excel.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select() } catch { Click-Element $excel }
  }

  $started = Get-Date
  Invoke-Element $generate

  $zip = $null
  $lastSize = -1
  $stableReads = 0
  $deadline = (Get-Date).AddSeconds(180)
  while ((Get-Date) -lt $deadline) {
    $candidate = Get-ChildItem -LiteralPath $DownloadDir -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -like "RFCV_70411_*.zip" -and $_.LastWriteTime -ge $started.AddSeconds(-2) -and $_.Length -gt 10000 } |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if ($candidate) {
      if ($candidate.Length -eq $lastSize) { $stableReads++ } else { $stableReads = 0; $lastSize = $candidate.Length }
      if ($stableReads -ge 3) {
        try {
          $stream = [System.IO.File]::Open($candidate.FullName, "Open", "Read", "ReadWrite")
          $stream.Close()
          $zip = $candidate
          break
        } catch {
          $stableReads = 0
        }
      }
    }
    Start-Sleep -Seconds 1
  }
  if (-not $zip) { throw "O Sou Log não baixou o arquivo de abastecimento." }

  [System.IO.File]::WriteAllText($ResultPath, $zip.FullName)
  Write-Output $zip.FullName
} finally {
  $restore = "https://plataforma.ticketlog.com.br/home"
  if ($previousUrl -match "plataforma\.ticketlog\.com\.br" -and $previousUrl -notmatch "legacy") {
    $restore = if ($previousUrl -match "^https?://") { $previousUrl } else { "https://$previousUrl" }
  }
  try { Navigate $win $restore } catch { }
}
