# Creates the key the nightly update pushes with, stores it on GitHub and deletes the local copy.
# Run once, signed in with "gh auth login". Nothing secret is printed.
#
# The key opens this repository only, and only workflows on main can read it.
# To take the access back: delete it under Settings > Deploy keys.

$repo = 'SEsnorre/yuvomi'
$title = 'Nightly update'

$folder = Join-Path $env:TEMP ('deploy-key-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $folder | Out-Null
try {
    $file = Join-Path $folder 'key'
    ssh-keygen -q -t ed25519 -N '""' -C $title -f $file
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the key' }
    gh repo deploy-key add "$file.pub" --repo $repo --title $title --allow-write
    if ($LASTEXITCODE -ne 0) { throw "Could not add the key to $repo" }
    cmd /c "gh secret set FORK_DEPLOY_KEY --repo $repo --env deploy < ""$file"""
    if ($LASTEXITCODE -ne 0) { throw 'Could not store the key' }
    Write-Host 'FORK_DEPLOY_KEY: done'
}
finally {
    Remove-Item -Recurse -Force $folder
}
