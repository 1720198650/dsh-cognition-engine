# ============================================================================
# cognition-engine 的桌面对话窗（WPF，零外部依赖）
# ============================================================================
#
# 【为什么自己写】
#   用户 2026-11-29：**「这个窗口我觉得还是独立出来在桌面比较好，不要依赖别人的插件」**。
#   原来借 dsh-pet 的气泡，两个硬伤：① 混着宠物自己的碎碎念，分不清谁说的
#   ② 依赖别人的服务名，它一改就断。
#
# 【窗口写法来自 FakeToast】（https://github.com/pdxcmug/FakeToast，MIT）
#   它用 PowerShell/WPF 做透明 toast 气泡，两个关键写法直接照抄：
#     ① 先 `[xml]$xaml = 文本`，再 `XamlReader::Load(New-Object XmlNodeReader $xaml)`
#        ——**不能用 `XmlReader::Create(StringReader)`**，那个在本机会永久挂起，
#        窗口不显示也不报错（2026-11-30 实测，卡了一小时才定位）。
#     ② `ShowDialog()` 包在 `Dispatcher.InvokeAsync(...)` 里再 `.Wait()`。
#
# 【怎么通信】纯 JSON 文件轮询，不引入数据库：
#     pet-window.json
#       say    { text, at }      ← Node 写，窗口读，显示在上方
#       inbox  [ { text, at } ]  ← 窗口写，Node 读，就是用户打的字
#
# 参数：
#   -DataFile  读写用的 JSON 路径（必填）
# ============================================================================

param(
  [Parameter(Mandatory = $true)][string]$DataFile
)

$ErrorActionPreference = 'Stop'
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

# ── 窗口 XAML ───────────────────────────────────────────────────────────
# 单引号 here-string：不做变量替换，避免写进去的 $ 被 PowerSHell 吃掉。
# 动态值一律走下面的 .Replace()。
$xamlTemplate = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Width="380" Height="176" ShowInTaskbar="False" ResizeMode="NoResize">
  <Border CornerRadius="16" Background="#F4FFFFFF" BorderBrush="#26000000" BorderThickness="1" Padding="16,14,16,14">
    <StackPanel>
      <TextBlock Name="SayText" Text="（待启动）" FontSize="15" TextWrapping="Wrap" Foreground="#FF1A1A1A" Height="66" VerticalAlignment="Top" />
      <StackPanel Orientation="Horizontal" Margin="0,8,0,0">
        <TextBox Name="InputBox" Width="278" FontSize="13" BorderThickness="0"
                 Background="#0F000000" Foreground="#FF9A9A9A" Padding="8,6,8,6"
                 Text="说点什么…" />
        <Button Name="SendBtn" Content="发" Width="44" Margin="8,0,0,0" BorderThickness="0"
                Background="#FF2B6CB0" Foreground="#FFFFFFFF" FontSize="13" />
      </StackPanel>
    </StackPanel>
  </Border>
</Window>
'@

# FakeToast 的关键写法：先转 [xml]，再用 XmlNodeReader
[xml]$xaml = $xamlTemplate
$window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))

$sayText = $window.FindName('SayText')
$inputBox = $window.FindName('InputBox')
$sendBtn = $window.FindName('SendBtn')
$placeholder = '说点什么…'
$inputBox.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString('#FF9A9A9A')

# 贴右下角
$wa = [System.Windows.SystemParameters]::WorkArea
$window.Left = $wa.Right - $window.Width - 30
$window.Top = $wa.Bottom - $window.Height - 30

# ── 占位符行为 ──────────────────────────────────────────────────────────
$setPlaceholder = {
  $inputBox.Text = $placeholder
  $inputBox.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString('#FF9A9A9A')
}
$setText = {
  $inputBox.Foreground = [System.Windows.Media.BrushConverter]::new().ConvertFromString('#FF1A1A1A')
}
$inputBox.add_GotFocus({
  if ($inputBox.Text -eq $placeholder) { & $setText; $inputBox.Text = '' }
})
$inputBox.add_LostFocus({
  if ([string]::IsNullOrWhiteSpace($inputBox.Text)) { & $setPlaceholder }
})

# ── 发送 ────────────────────────────────────────────────────────────────
$script:lastSayAt = 0
$script:sendInput = {
  $text = $inputBox.Text
  if ([string]::IsNullOrWhiteSpace($text)) { return }
  if ($text -eq $placeholder) { return }
  $state = Read-State
  if ($state -eq $null) { $state = [pscustomobject]@{ say = $null; inbox = @() } }
  if (-not ($state.PSObject.Properties.Name -contains 'inbox') -or $state.inbox -eq $null) {
    $state | Add-Member -NotePropertyName inbox -NotePropertyValue @() -Force
  }
  $entry = [pscustomobject]@{ text = $text.Trim(); at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
  $state.inbox = @($state.inbox) + $entry
  Write-State $state
  & $setPlaceholder
  $sayText.Text = '…'
}
$sendBtn.add_Click({ & $script:sendInput })
$inputBox.add_KeyDown({
  param($s, $e)
  if ($e.Key -eq 'Return') { & $script:sendInput }
})

# ── 拖动窗口（按住说话区） ──────────────────────────────────────────────
$sayText.add_MouseLeftButtonDown({ try { $window.DragMove() } catch {} })

# ── 轮询 say ────────────────────────────────────────────────────────────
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
  if (-not [string]::IsNullOrWhiteSpace($t)) { $sayText.Text = $t }
})
$timer.Start()

# 初始内容
$initial = Read-State
if ($initial -ne $null -and $initial.say -ne $null -and $initial.say.text) {
  $sayText.Text = [string]$initial.say.text
  if ($initial.say.PSObject.Properties.Name -contains 'at') {
    $script:lastSayAt = [int64]$initial.say.at
  }
}

# ── 启动（FakeToast 的写法：Dispatcher.InvokeAsync 包 ShowDialog）────────
$async = $window.Dispatcher.InvokeAsync({ [void]$window.ShowDialog() })
[void]$async.Wait()
