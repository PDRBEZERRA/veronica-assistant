$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
switch ($request.action) {
    'apps' {
        $apps = @(Get-StartApps | Select-Object Name, AppID)
        [Console]::Write((ConvertTo-Json -InputObject $apps -Compress))
    }
    'packages' {
        $keys = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
        $apps = @(Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 } |
            Select-Object @{n='Name';e={$_.DisplayName}},DisplayVersion,Publisher,PSPath)
        $byFamily = @{}
        foreach ($pkg in Get-AppxPackage) {
            if (-not $pkg.NonRemovable -and -not $pkg.IsFramework) { $byFamily[$pkg.PackageFamilyName] = $pkg }
        }
        $storeApps = @(foreach ($entry in Get-StartApps) {
            $pkg = $byFamily[($entry.AppID -split '!')[0]]
            if ($pkg) {
                [PSCustomObject]@{Name=$entry.Name; DisplayVersion=[string]$pkg.Version; Publisher=$pkg.Publisher;
                    PackageFullName=$pkg.PackageFullName; PackageFamilyName=$pkg.PackageFamilyName}
            }
        })
        [Console]::Write((ConvertTo-Json -InputObject @($apps + $storeApps) -Compress))
    }
    'removePackage' {
        $pkg = @(Get-AppxPackage | Where-Object { $_.PackageFullName -eq $request.package })
        if ($pkg.Count -ne 1 -or $pkg[0].NonRemovable) { throw 'O pacote mudou ou não pode ser removido.' }
        Remove-AppxPackage -Package $pkg[0].PackageFullName -ErrorAction Stop
        [Console]::Write('{"removed":true}')
    }
    'email' {
        try { $outlook = New-Object -ComObject Outlook.Application }
        catch { [Console]::Write('{"draftRequired":true}'); break }
        $mail = $outlook.CreateItem(0)
        $mail.To = $request.recipient
        $mail.Subject = $request.subject
        $mail.Body = $request.body
        $mail.Send()
        [Console]::Write('{"submitted":true}')
    }
    default { throw 'Ação do Windows desconhecida.' }
}
