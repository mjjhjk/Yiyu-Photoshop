$env:PSModulePath = "$PSHOME\Modules"
$ErrorActionPreference='Stop'
$utf=[Text.Encoding]::UTF8
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
try {
 $req=ConvertFrom-Json -InputObject ($utf.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
 $file=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'PSML3.dpapi'
 if($req.op -eq 'status'){ [Console]::Write([string](Test-Path -LiteralPath $file));exit }
 if($req.op -eq 'clear'){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}; exit}
 if($req.op -eq 'save'){
  if(!$req.key -or $req.key -match '\s'){throw 'Invalid'}
  $cipher=ConvertFrom-SecureString (ConvertTo-SecureString $req.key -AsPlainText -Force)
  [IO.File]::WriteAllText($file,$cipher);exit
 }
 if(!(Test-Path -LiteralPath $file)){[Console]::Write('NO_KEY');exit}
 $secret=ConvertTo-SecureString ([IO.File]::ReadAllText($file))
 $key=([Net.NetworkCredential]::new('',$secret)).Password
 $api=if($key.EndsWith(':fx')){'https://api-free.deepl.com/v2/'}else{'https://api.deepl.com/v2/'}
 $headers=@{Authorization="DeepL-Auth-Key $key"}
 [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
 if($req.op -eq 'test'){
  $null=Invoke-RestMethod -Uri ($api+'usage') -Headers $headers -MaximumRedirection 0 -TimeoutSec 20
  [Console]::Write('OK');exit
 }
 if($req.op -ne 'translate'){throw 'Invalid'}
 $body=@{source_lang='EN';target_lang=$req.lang;text=@($req.text);tag_handling='xml';tag_handling_version='v2';outline_detection=$false;preserve_formatting=$true}
 $reply=Invoke-WebRequest -UseBasicParsing -Method Post -Uri ($api+'translate') -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ($utf.GetBytes((ConvertTo-Json $body -Compress -Depth 6))) -MaximumRedirection 0 -TimeoutSec 65
 $decoder=[Text.UTF8Encoding]::new($false,$true)
 $json=$decoder.GetString($reply.RawContentStream.ToArray()).TrimStart([char]0xFEFF)
 $res=ConvertFrom-Json -InputObject $json
 if($res.translations.Count -ne $req.text.Count){throw 'Count'}
 [Console]::Write((ConvertTo-Json -InputObject @($res.translations | ForEach-Object {$_.text}) -Compress))
}catch{[Console]::Write('FAIL'+[int]$_.Exception.Response.StatusCode);exit 1}

