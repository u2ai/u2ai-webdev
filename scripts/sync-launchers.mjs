#!/usr/bin/env node
/**
 * @file scripts/sync-launchers.mjs
 * @module scripts/sync-launchers
 * @purpose Put the flag of the virtual file system into every launcher of the house.
 *
 *   `node:vfs` of Node.js is experimental: the module is given only with the flag
 *   `--experimental-vfs`. The **scripts of the house** turn it on — `.sh`, `.cmd`,
 *   `.ps1` — so the programs of Code Mode may use the VFS without asking the operator
 *   for anything.
 *
 *   The flag is unknown to the Node.js older than 26.4, and there it is a fatal error —
 *   in `NODE_OPTIONS` too (`--experimental-nonexistent-flag is not allowed in
 *   NODE_OPTIONS`). So every launcher **asks the version first** and puts the flag only
 *   where it is known. On the older Node.js the house simply works without the VFS.
 *
 *   The script is idempotent: the launchers are marked, and a marked one is rewritten
 *   from the template, not patched.
 *
 * @depends node:fs/promises, node:path, node:url
 */

import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const house = path.resolve(root, '..');

/** The marker of a launcher of the house: он уже знает про флаг VFS. */
const MARK = 'the flag of the virtual file system';

/**
 * The launchers of every package, и программа каждого.
 *
 * @type {ReadonlyArray<{ package: string, program: string }>}
 */
const LAUNCHERS = [
    { package: 'u2ai-webdev', program: 'ai-webdev' },
    { package: 'u2ai-decomposer', program: 'ai-decompose' },
    { package: 'u2ai-measurer', program: 'ai-measure' },
    { package: 'u2ai-images', program: 'ai-image' },
    { package: 'u2ai-server', program: 'ai-serve' },
];

/**
 * The launcher of `.sh`: POSIX-оболочка.
 *
 * @param {string} program the name of the program
 * @returns {string}
 */
function shellLauncher(program) {
    return `#!/bin/sh
# The flag of the virtual file system: \`node:vfs\` of Node.js is experimental, and Node.js
# gives the module only with the flag. The scripts of the house turn it on, so the
# programs of Code Mode may use the VFS.
#
# The flag is unknown to the Node.js older than 26.4, and there it is a fatal error —
# in \`NODE_OPTIONS\` too. So the version is asked first, and the flag is put only where
# it is known.
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

vfs_flag() {
  # The version of Node.js: \`v26.13.1\` → major 26, minor 13.
  version=$(node -p "process.versions.node.split('.').slice(0,2).map(Number).join('.')" 2>/dev/null) || version=""
  major=$(echo "$version" | cut -d. -f1)
  minor=$(echo "$version" | cut -d. -f2)
  if [ -n "$major" ] && [ -n "$minor" ]; then
    if [ "$major" -gt 26 ]; then echo "--experimental-vfs"; return 0; fi
    if [ "$major" -eq 26 ] && [ "$minor" -ge 4 ]; then echo "--experimental-vfs"; return 0; fi
  fi
  # The version is unknown or too old: the flag is not put, и программа работает без VFS.
  echo ""
}

flag=$(vfs_flag)
if [ -n "$flag" ]; then
  NODE_OPTIONS="\${NODE_OPTIONS:+$NODE_OPTIONS }$flag"
  export NODE_OPTIONS
fi
exec node "$dir/${program}.js" "$@"
`;
}

/**
 * The launcher of `.cmd`: окно команд.
 *
 * @param {string} program the name of the program
 * @returns {string}
 */
function cmdLauncher(program) {
    return `@echo off
rem The flag of the virtual file system: node:vfs of Node.js is experimental, and Node.js
rem gives the module only with the flag. The scripts of the house turn it on, so the
rem programs of Code Mode may use the VFS.
rem
rem The flag is unknown to the Node.js older than 26.4, and there it is a fatal error.
rem So the version is asked first, and the flag is put only where it is known.
setlocal
set "NODE_EXE="
for %%I in (node.exe) do set "NODE_EXE=%%~$PATH:I"
if not defined NODE_EXE (
  echo ${program}: node.exe not found on PATH 1>&2
  exit /b 9009
)
set "VFS_FLAG="
for /f "usebackq delims=" %%V in (\`node -p "process.versions.node.split('.').slice(0,2).map(Number).join('.')"\`) do set "NODE_VERSION=%%V"
for /f "tokens=1,2 delims=." %%A in ("%NODE_VERSION%") do (
  if %%A GTR 26 set "VFS_FLAG=--experimental-vfs"
  if %%A EQU 26 if %%B GEQ 4 set "VFS_FLAG=--experimental-vfs"
)
if defined VFS_FLAG (
  if defined NODE_OPTIONS (
    set "NODE_OPTIONS=%NODE_OPTIONS% %VFS_FLAG%"
  ) else (
    set "NODE_OPTIONS=%VFS_FLAG%"
  )
)
rem The flag must reach the process of Node.js, and endlocal kills everything that was
rem declared inside it. So endlocal is at the end, and the run is inside.
"%NODE_EXE%" "%~dp0${program}.js" %*
set "CODE=%ERRORLEVEL%"
endlocal & exit /b %CODE%
`;
}

/**
 * The launcher of `.ps1`: оболочка PowerShell.
 *
 * @param {string} program the name of the program
 * @returns {string}
 */
function powershellLauncher(program) {
    return `# The flag of the virtual file system: node:vfs of Node.js is experimental, and
# Node.js gives the module only with the flag. The scripts of the house turn it on, so
# the programs of Code Mode may use the VFS.
#
# The flag is unknown to the Node.js older than 26.4, and there it is a fatal error. So
# the version is asked first, and the flag is put only where it is known.
$ai = Join-Path $PSScriptRoot '${program}.js'
$version = $null
try {
  $version = (& node -p "process.versions.node.split('.').slice(0,2).map(Number).join('.')" 2>$null)
} catch {
  $version = $null
}
$flag = ''
if ($version) {
  $parts = $version.Split('.')
  if ([int]$parts[0] -gt 26 -or ([int]$parts[0] -eq 26 -and [int]$parts[1] -ge 4)) {
    $flag = '--experimental-vfs'
  }
}
if ($flag) {
  $existing = $env:NODE_OPTIONS
  $env:NODE_OPTIONS = if ($existing) { "$existing $flag" } else { $flag }
}
try {
  if ($MyInvocation.ExpectingInput) { $input | & node $ai @args } else { & node $ai @args }
} catch {
  Write-Error $_
  exit 1
}
exit $LASTEXITCODE
`;
}

let changed = 0;
for (const launcher of LAUNCHERS) {
    const dir = path.join(house, launcher.package, 'bin');
    const files = await readdir(dir).catch(() => []);
    for (const name of files) {
        const target = path.join(dir, name);
        const text = await readFile(target, 'utf8');
        const extension = path.extname(name);
        let next = null;
        if (extension === '.sh') next = shellLauncher(launcher.program);
        else if (extension === '.cmd') next = cmdLauncher(launcher.program);
        else if (extension === '.ps1') next = powershellLauncher(launcher.program);
        if (next === null) continue;
        // The launcher of the code-mode worker is not a launcher of the command: у него
        // своя роль, и флаг ему не нужен.
        if (name.includes('code-mode-worker')) continue;
        if (text === next) continue;
        await writeFile(target, next, 'utf8');
        console.log(`updated ${launcher.package}/bin/${name}`);
        changed += 1;
    }
}
console.log(changed ? `${changed} launcher(s) updated.` : 'the launchers are up to date.');
