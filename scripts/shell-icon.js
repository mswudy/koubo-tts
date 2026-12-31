'use strict';
/**
 * 用 SHGetFileInfo 取「资源管理器实际会显示的图标」，存成 PNG，便于肉眼确认
 * 用法: node scripts/shell-icon.js <文件或快捷方式路径> <输出 png>
 */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const target = process.argv[2];
const out = process.argv[3];

const ps = `
Add-Type -AssemblyName System.Drawing
$sig = @"
using System;
using System.Runtime.InteropServices;
public class ShellIcon {
  [DllImport("shell32.dll", CharSet=CharSet.Auto)]
  public static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Auto)]
  public struct SHFILEINFO {
    public IntPtr hIcon; public int iIcon; public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=80)] public string szTypeName;
  }
}
"@
Add-Type -TypeDefinition $sig
$f = New-Object ShellIcon+SHFILEINFO
$flags = 0x000000100 -bor 0x000000000   # SHGFI_ICON | LARGEICON
$r = [ShellIcon]::SHGetFileInfo("${target.replace(/\\/g, '\\\\')}", 0, [ref]$f, [uint32][System.Runtime.InteropServices.Marshal]::SizeOf($f), [uint32]$flags)
if ($f.hIcon -eq [IntPtr]::Zero) { Write-Output "NOICON" } else {
  $icon = [System.Drawing.Icon]::FromHandle($f.hIcon)
  $bmp = $icon.ToBitmap()
  $bmp.Save("${out.replace(/\\/g, '\\\\')}", [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output ("OK " + $bmp.Width + "x" + $bmp.Height)
  $bmp.Dispose(); $icon.Dispose()
}
`;

const r = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
  encoding: 'utf8',
  windowsHide: true
});
console.log(r.trim());
console.log('saved:', fs.existsSync(out) ? fs.statSync(out).size + ' bytes' : 'MISSING');
