# Runs the two Proxy Forges side by side for the parity check: the Python app (http://127.0.0.1:7870) from the main clone, and the static build
# (http://127.0.0.1:7871) from this worktree. Both are checked out at once with git worktree, so neither branch has to be switched to run the other.
#
# Once, from the main clone (on feat/printings-index):
#     git worktree add ..\proxy-forge-static feat/static-rewrite
# Then, any time:
#     ..\proxy-forge-static\static-app\side-by-side.ps1
# Needs Node on PATH for the static server; the Python app needs its own .venv and the studio as before (start-proxy-forge.ps1).
$ErrorActionPreference = "Stop"
$static = $PSScriptRoot
# git lists the main worktree first: that is where the Python app runs from
$main = ((git -C $static worktree list --porcelain) | Where-Object { $_ -like "worktree *" } | Select-Object -First 1).Substring(9)
if (-not (Test-Path "$main\start-proxy-forge.ps1")) { throw "Could not find the main clone's start-proxy-forge.ps1 (looked in $main)." }
if ((Resolve-Path $main).Path -eq (Resolve-Path (Join-Path $static "..")).Path) { Write-Warning "This is the main clone itself: the Python app and the static build come from the same folder." }

Start-Process powershell -ArgumentList "-NoExit", "-File", "`"$main\start-proxy-forge.ps1`"" -WorkingDirectory $main
Start-Process node -ArgumentList "serve.mjs", "7871" -WorkingDirectory $static
Start-Sleep -Seconds 3
Start-Process "http://127.0.0.1:7870/"
Start-Process "http://127.0.0.1:7871/"
Write-Host "Python app: http://127.0.0.1:7870/   Static build: http://127.0.0.1:7871/   Same deck, same settings, both apps (the parity gate in the plan)."
