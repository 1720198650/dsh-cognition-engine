# ============================================================================
# cognition-engine 的桌面对话窗（WPF，零外部依赖）
# ============================================================================
#
# 【为什么自己写】
#   用户 2026-11-29：**「这个窗口我觉得还是独立出来在桌面比较好，不要依赖别人的插件」**。
#   原来借 dsh-pet 的气泡，有两个问题：
#     ① 气泡里的内容混着宠物自己的碎碎念（whisperEnabled），分不清哪句是助手说的
#     ② 依赖别人的服务名 petApi7340，它一改就断
#   所以改成自己的 WPF 窗口：Windows 原生，不需要任何 npm 包。
#
# 【怎么通信】
#   不引入数据库（用户硬约束），只用纯 JSON 文件轮询：
#     pet-window.json
#       say    { text, at }      ← Node 写，窗口读，显示在上方
#       inbox  [ { text, at } ]  ← 窗口写，Node 读，就是用户打的字
#   窗口每 400ms 读一次文件；写回时整个文件重写（内容很小，够用）。
#
# 【为什么是 ShowDialog 死循环】
#   这个脚本的生命周期 = 窗口的生命周期。窗口关掉进程就退出，
#   不需要额外的守护逻辑。
#
# 参数：
#   -DataFile  读写用的 JSON 路径（必填）
# ============================================================================

param(
  [Parameter(Mandatory = $true)][string]$DataFile
)

$ErrorActionPreference = 'Stop'

$script:TraceFile = Join-Path (Split-Path -Parent $DataFile) '__pet-window-trace.log'
function Trace([string]$msg) {
  try {
    $line = (Get-Date -Format 'HH:mm:ss.fff') + ' ' + $msg + [Environment]::NewLine
    [System.IO.File]::AppendAllText($script:TraceFile, $line, (New-Object System.Text.UTF8Encoding($false)))
  } catch {}
}
Trace '脚本开始'
try {
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

# ── 读文件（失败就当空） ────────────────────────────────────────────────
function Read-State {
  try {
    if (-not (Test-Path $DataFile)) { return $null }
    $raw = [System.IO.File]::ReadAllText($DataFile, [System.Text.Encoding]::UTF8)
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    return $raw | ConvertFrom-Json
  } catch {
    return $null
  }
}

# ── 写文件（原子：先写 .tmp 再 replace） ────────────────────────────────
function Write-State($state) {
  try {
    $tmp = "$DataFile.tmp"
    $json = $state | ConvertTo-Json -Depth 6 -Compress
    [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination $DataFile -Force
  } catch {
    # 写不进去不能把窗口搞崩
  }
}

# ── 取色小工具 ──────────────────────────────────────────────────────────
function Brush([string]$hex) {
  return [System.Windows.Media.BrushConverter]::new().ConvertFromString($hex)
}

# ── 窗口 ────────────────────────────────────────────────────────────────
$win = New-Object System.Windows.Window
$win.Width = 360
$win.Height = 148
# $win.WindowStyle = 'None'  ← 实测和 AllowsTransparency 一起会卡死 ShowDialog
# $win.AllowsTransparency = $true  ← 同上
$win.Background = [System.Windows.Media.BrushConverter]::new().ConvertFromString('#FFF4F7FB')
$win.Topmost = $true
$win.ShowInTaskbar = $false
$win.WindowStartupLocation = 'Manual'

# 贴右下角：屏幕工作区右下留边
$wa = [System.Windows.SystemParameters]::WorkArea
$win.Left = $wa.Right - $win.Width - 28
$win.Top = $wa.Bottom - $win.Height - 28

$root = New-Object System.Windows.Controls.Border
# $root.CornerRadius = 14  ← 不透明窗口下无意义，先注释
$root.Background = Brush '#F2FFFFFF'
$root.BorderBrush = Brush '#26000000'
$root.BorderThickness = 1
$root.Padding = 0

$grid = New-Object System.Windows.Controls.Grid
$grid.Margin = '14,12,14,12'
$r1 = New-Object System.Windows.Controls.RowDefinition
$r1.Height = New-Object System.Windows.GridLength(1, [System.Windows.GridUnitType]::Star)
$r2 = New-Object System.Windows.Controls.RowDefinition
$r2.Height = [System.Windows.GridLength]::Auto
$grid.RowDefinitions.Add($r1) | Out-Null
$grid.RowDefinitions.Add($r2) | Out-Null

# 上面：助手说的话
$sayBox = New-Object System.Windows.Controls.TextBlock
$sayBox.Text = '（待启动）'
$sayBox.FontSize = 15
$sayBox.TextWrapping = 'Wrap'
$sayBox.Foreground = Brush '#FF1A1A1A'
$sayBox.VerticalAlignment = 'Center'
[System.Windows.Controls.Grid]::SetRow($sayBox, 0)
$grid.Children.Add($sayBox) | Out-Null

# 下面：输入框 + 发送
$inputRow = New-Object System.Windows.Controls.Grid
$c1 = New-Object System.Windows.Controls.ColumnDefinition
$c1.Width = New-Object System.Windows.GridLength(1, [System.Windows.GridUnitType]::Star)
$c2 = New-Object System.Windows.Controls.ColumnDefinition
$c2.Width = [System.Windows.GridLength]::Auto
$inputRow.ColumnDefinitions.Add($c1) | Out-Null
$inputRow.ColumnDefinitions.Add($c2) | Out-Null
$inputRow.Margin = '0,10,0,0'

$inputBox = New-Object System.Windows.Controls.TextBox
$inputBox.FontSize = 13
$inputBox.BorderThickness = 0
$inputBox.Background = Brush '#0F000000'
$inputBox.Padding = New-Object System.Windows.Thickness(8, 6, 8, 6)
$inputBox.VerticalContentAlignment = 'Center'
$inputBox.Foreground = Brush '#FF1A1A1A'
$placeholder = '说点什么…'
$inputBox.Text = $placeholder
$inputBox.Foreground = Brush '#FF9A9A9A'
[System.Windows.Controls.Grid]::SetColumn($inputBox, 0)
$inputRow.Children.Add($inputBox) | Out-Null

$send = New-Object System.Windows.Controls.Button
$send.Content = '发'
$send.Width = 42
$send.Margin = '8,0,0,0'
$send.BorderThickness = 0
$send.Background = Brush '#FF2B6CB0'
$send.Foreground = [System.Windows.Media.Brushes]::White
$send.FontSize = 13
[System.Windows.Controls.Grid]::SetColumn($send, 1)
$inputRow.Children.Add($send) | Out-Null

[System.Windows.Controls.Grid]::SetRow($inputRow, 1)
$grid.Children.Add($inputRow) | Out-Null

$root.Child = $grid
$win.Content = $root

# ── 输入框占位符行为 ────────────────────────────────────────────────────
$inputBox.Add_GotFocus({
  if ($inputBox.Text -eq $placeholder) {
    $inputBox.Text = ''
    $inputBox.Foreground = Brush '#FF1A1A1A'
  }
})
$inputBox.Add_LostFocus({
  if ([string]::IsNullOrWhiteSpace($inputBox.Text)) {
    $inputBox.Text = $placeholder
    $inputBox.Foreground = Brush '#FF9A9A9A'
  }
})

# ── 发送 ────────────────────────────────────────────────────────────────
$script:lastSayAt = 0
function Send-Input {
  $text = $inputBox.Text
  if ([string]::IsNullOrWhiteSpace($text)) { return }
  if ($text -eq $placeholder) { return }
  $state = Read-State
  if ($state -eq $null) {
    $state = [pscustomobject]@{ say = $null; inbox = @() }
  }
  if (-not ($state.PSObject.Properties.Name -contains 'inbox') -or $state.inbox -eq $null) {
    $state | Add-Member -NotePropertyName inbox -NotePropertyValue @() -Force
  }
  $entry = [pscustomobject]@{ text = $text.Trim(); at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
  $state.inbox = @($state.inbox) + $entry
  Write-State $state
  $inputBox.Text = $placeholder
  $inputBox.Foreground = Brush '#FF9A9A9A'
  $sayBox.Text = '…'
}

$send.Add_Click({ Send-Input })
$inputBox.Add_KeyDown({
  param($s, $e)
  if ($e.Key -eq 'Return') { Send-Input }
})

# ── 拖动窗口（按住上方的说话区移动） ────────────────────────────────────
$dragStart = $null
$sayBox.Add_MouseLeftButtonDown({
  param($s, $e)
  $script:dragStart = @{ X = $e.GetPosition($win).X; Y = $e.GetPosition($win).Y }
  $win.DragMove()
})
# 双击关闭
# TextBlock 没有 MouseDoubleClick（那是 Control 的），双击关闭改到标题栏

# ── 轮询文件 ────────────────────────────────────────────────────────────
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(400)
$timer.add_Tick({
  $state = Read-State
  if ($state -eq $null) { return }
  $say = $null
  if ($state.PSObject.Properties.Name -contains 'say') { $say = $state.say }
  if ($say -eq $null) { return }
  $at = 0
  if ($say.PSObject.Properties.Name -contains 'at') { $at = [int64]$say.at }
  if ($at -le $script:lastSayAt) { return }
  $script:lastSayAt = $at
  $t = ''
  if ($say.PSObject.Properties.Name -contains 'text') { $t = [string]$say.text }
  if (-not [string]::IsNullOrWhiteSpace($t)) {
    $sayBox.Text = $t
  }
})
$timer.Start()

# ── 启动 ────────────────────────────────────────────────────────────────
$initial = Read-State
if ($initial -ne $null -and $initial.say -ne $null -and $initial.say.text) {
  $sayBox.Text = [string]$initial.say.text
  if ($initial.say.PSObject.Properties.Name -contains 'at') {
    $script:lastSayAt = [int64]$initial.say.at
  }
}

$traceFile = Join-Path (Split-Path $DataFile) "__pet-window-trace.log"
try { [System.IO.File]::AppendAllText($traceFile, "$(Get-Date -Format o) 即将 ShowDialog; win.Left=$($win.Left) Top=$($win.Top) W=$($win.Width) H=$($win.Height)`n") } catch {}
Trace '即将 ShowDialog'
[void]$win.ShowDialog()
Trace 'ShowDialog 返回'
try { [System.IO.File]::AppendAllText($traceFile, "$(Get-Date -Format o) ShowDialog 返回（窗口已关）`n") } catch {}
\n} catch {\n  Trace ('!! 构建失败: ' + $_.Exception.GetType().Name + ' @ ' + $_.InvocationInfo.ScriptLineNumber + ' 行: ' + $_.Exception.Message)\n  throw\n}\n