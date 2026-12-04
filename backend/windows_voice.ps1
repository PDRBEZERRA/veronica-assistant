$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if ($request.action -eq 'list') {
        $voices = @(foreach ($installed in $synth.GetInstalledVoices()) {
            if ($installed.Enabled) {
                $info = $installed.VoiceInfo
                @{ name = $info.Name; lang = $info.Culture.Name; gender = $info.Gender.ToString() }
            }
        })
        [Console]::Write((ConvertTo-Json -Compress -InputObject $voices))
    } else {
        if ($request.voice) { $synth.SelectVoice($request.voice) }
        else {
            $pt = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'pt-BR' } | Select-Object -First 1
            if ($pt) { $synth.SelectVoice($pt.VoiceInfo.Name) }
        }
        $synth.Rate = [int]$request.rate
        $wave = New-Object IO.MemoryStream
        try {
            $synth.SetOutputToWaveStream($wave)
            $synth.Speak([string]$request.text)
            $synth.SetOutputToNull()
            $wave.WriteTo([Console]::OpenStandardOutput())
        } finally { $wave.Dispose() }
    }
} finally { $synth.Dispose() }
