$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
if (-not [type]::GetTypeFromProgID('Outlook.Application') -or
    -not (Test-Path 'HKCU:\Software\Microsoft\Office\16.0\Outlook\Profiles\*')) {
    [Console]::Write('{"connected":false}')
    exit
}
$app = New-Object -ComObject Outlook.Application
$ns = $app.GetNamespace('MAPI')
$result = @{connected=$true}
try {
    $all = $ns.GetDefaultFolder(6).Items
    $items = $all.Restrict('[Importance] = 2 OR [FlagStatus] = 2')
    $items.Sort('[ReceivedTime]', $true)
    $result.mail = @($items | ForEach-Object {
        $item = $_
        if ($item.ReceivedTime -lt (Get-Date).AddDays(-7)) {return}
        if ($item.Class -eq 43 -and ($item.UnRead -or $item.FlagStatus -eq 2)) {
            @{title=[string]$item.Subject;sender=[string]$item.SenderName}
        }
    } | Select-Object -First 3)
} catch { $result.mailError = $true }
try {
    $items = $ns.GetDefaultFolder(9).Items
    $items.Sort('[Start]')
    $items.IncludeRecurrences = $true
    $start = (Get-Date).Date
    $from = $start.ToString('g'); $to = $start.AddDays(1).ToString('g')
    $today = $items.Restrict("[Start] < '$to' AND [End] > '$from'")
    $result.events = @($today | Select-Object -First 12 | ForEach-Object {
        @{title=[string]$_.Subject; time=if ($_.AllDayEvent) {'Dia inteiro'} else {$_.Start.ToString('HH:mm')}}
    })
} catch { $result.calendarError = $true }
[Console]::Write((ConvertTo-Json $result -Compress -Depth 4))
