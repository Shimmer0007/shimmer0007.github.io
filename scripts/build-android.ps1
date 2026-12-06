param(
    [string]$ToolsPath = (Join-Path $env:LOCALAPPDATA 'ShimmerOS\android-toolchain')
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$portableJava = Join-Path $ToolsPath 'jdk-21.0.13+9'
$portableSdk = Join-Path $ToolsPath 'sdk'
if (Test-Path (Join-Path $portableJava 'bin\java.exe')) { $env:JAVA_HOME = $portableJava }
if (Test-Path (Join-Path $portableSdk 'platforms\android-36\android.jar')) { $env:ANDROID_HOME = $portableSdk }
if (!$env:JAVA_HOME -or !$env:ANDROID_HOME) { throw 'Run npm run android:setup first, or set JAVA_HOME (JDK 21) and ANDROID_HOME.' }
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = (Join-Path $env:JAVA_HOME 'bin') + ';' + $env:Path
$buildTools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
if (!(Test-Path (Join-Path $buildTools 'apksigner.bat'))) { throw 'Missing Android build-tools 36.0.0. Run npm run android:setup.' }

Push-Location $projectRoot
try {
    & npm.cmd run validate
    if ($LASTEXITCODE -ne 0) { throw 'Web validation failed.' }
    & node scripts/android-icons.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Android icon generation failed.' }
    & npx.cmd cap sync android
    if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed.' }
    & .\android\gradlew.bat -p android assembleDebug --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'Android build failed.' }

    $builtApk = Join-Path $projectRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
    & (Join-Path $buildTools 'apksigner.bat') verify --verbose $builtApk
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($builtApk)
    try {
        $paths = @($archive.Entries | ForEach-Object { $_.FullName })
        foreach ($required in @('assets/public/index.html', 'assets/capacitor.config.json', 'AndroidManifest.xml', 'classes.dex')) {
            if ($paths -notcontains $required) { throw "APK missing required entry: $required" }
        }
        $postPages = @($paths | Where-Object { $_ -like 'assets/public/posts/*/index.html' }).Count
        $postBodies = @($paths | Where-Object { $_ -like 'assets/public/post-content/*.json' }).Count
        if ($postPages -eq 0 -or $postBodies -ne $postPages) { throw 'APK article resources are incomplete.' }
    } finally { $archive.Dispose() }

    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $output = Join-Path $projectRoot 'artifacts'
    New-Item -ItemType Directory -Force -Path $output | Out-Null
    $apk = Join-Path $output "ShimmerOS-$version-debug.apk"
    Copy-Item $builtApk $apk -Force
    $hash = (Get-FileHash $apk -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $([System.IO.Path]::GetFileName($apk))" | Set-Content "$apk.sha256" -Encoding ascii
    Write-Host "Verified: $postPages article pages, $postBodies article JSON files."
    Write-Host "APK: $apk"
    Write-Host "SHA256: $hash"
} finally { Pop-Location }
