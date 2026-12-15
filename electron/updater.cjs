// TDocs 应用内自更新模块（electron-updater 需要 macOS 代码签名，本项目未签名，
// 因此自研：检查 GitHub Releases → 下载平台更新包 → 退出后由外部脚本替换 → 重启）
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')
const { spawn, execFileSync } = require('child_process')
const { createHash } = require('crypto')
const { Readable, Transform } = require('stream')
const { pipeline } = require('stream/promises')
const { createMacUpdateScript } = require('./update-swap.cjs')
const verifiedDownloads = new Map()

const REPO = 'starlightpop/TDocs'
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`
const HEADERS = { 'User-Agent': 'TDocs-Updater', Accept: 'application/vnd.github+json' }

/** 纯数字 semver 比较（0.2.2 < 0.2.10）。返回 1 / -1 / 0。 */
function semverCompare(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

/** 按平台找更新资产：Mac 用 arm64-mac.zip（含 TDocs.app），Windows 用 Setup.exe（NSIS 静默安装）。 */
function findAsset(release) {
  const tag = String(release.tag_name || '').replace(/^v/i, '')
  const expected = process.platform === 'darwin' ? `TDocs-${tag}-arm64-mac.zip` : `TDocs-${tag}-Setup.exe`
  return (release.assets || []).find((a) => a.name === expected)
}

async function getLatestRelease() {
  const res = await fetch(API_URL, { headers: HEADERS, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`GitHub API 请求失败（HTTP ${res.status}）`)
  return res.json()
}

/** 检查是否有新版本。无更新时返回 hasUpdate:false。 */
async function checkForUpdates() {
  const release = await getLatestRelease()
  const remote = String(release.tag_name || '').replace(/^v/i, '')
  const current = app.getVersion()
  if (!remote || semverCompare(remote, current) <= 0) {
    return { hasUpdate: false, current, latest: remote || current }
  }
  const asset = findAsset(release)
  return {
    hasUpdate: Boolean(asset),
    current,
    latest: remote,
    notes: String(release.body || '').slice(0, 4000),
    assetName: asset?.name || '',
    assetUrl: asset?.browser_download_url || '',
    digest: asset?.digest || '',
    size: asset?.size || 0,
  }
}

/** 下载更新包到 userData/updates/，实时回调进度（0-100，未知为 -1）。 */
async function downloadUpdate(assetUrl, filename, onProgress, digest) {
  if (!/^https:\/\/github\.com\/starlightpop\/TDocs\/releases\/download\//.test(assetUrl) ||
      !/^TDocs-[\d.]+-(arm64-mac\.zip|Setup\.exe)$/.test(filename)) {
    throw new Error('更新包来源或文件名无效')
  }
  if (!/^sha256:[a-f0-9]{64}$/i.test(digest || '')) throw new Error('更新包缺少完整性校验，暂不能自动安装。')
  const dir = path.join(app.getPath('userData'), 'updates')
  await fs.promises.mkdir(dir, { recursive: true })
  const target = path.join(dir, filename)
  const tmp = target + '.download'
  verifiedDownloads.delete(target)
  const hash = createHash('sha256')
  try {
    const res = await fetch(assetUrl, { headers: HEADERS, signal: AbortSignal.timeout(10 * 60 * 1000) })
    if (!res.ok || !res.body) throw new Error(`下载更新失败（HTTP ${res.status}）`)
    const total = Number(res.headers.get('content-length')) || 0
    let received = 0
    const progress = new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk)
        received += chunk.length
        onProgress?.(total ? Math.round(received / total * 100) : -1, received, total)
        callback(null, chunk)
      },
    })
    await pipeline(Readable.fromWeb(res.body), progress, fs.createWriteStream(tmp))
    if (`sha256:${hash.digest('hex')}` !== digest.toLowerCase()) throw new Error('更新包校验失败，请重新下载。')
    await fs.promises.rename(tmp, target)
    verifiedDownloads.set(target, digest.toLowerCase())
    return target
  } catch (error) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

function requireVerifiedDownload(file) {
  const digest = verifiedDownloads.get(file)
  if (!digest) throw new Error('请先下载并校验更新包。')
  const actual = `sha256:${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`
  if (actual !== digest) throw new Error('更新包已改变，请重新下载。')
}

function applyMacUpdate(zipPath) {
  requireVerifiedDownload(zipPath)
  const appRoot = path.dirname(path.dirname(path.dirname(app.getPath('exe'))))
  if (path.basename(appRoot) !== 'TDocs.app') throw new Error('请从已安装的 TDocs 应用中更新。')
  const updatesDir = path.join(app.getPath('userData'), 'updates')
  const stage = fs.mkdtempSync(path.join(updatesDir, 'stage-'))
  try {
    execFileSync('/usr/bin/ditto', ['-x', '-k', zipPath, stage])
    const stagedApp = path.join(stage, 'TDocs.app')
    const bundleId = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(stagedApp, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
    if (bundleId !== 'com.tdocs.app') throw new Error('更新包不是 TDocs 应用。')
    fs.accessSync(path.join(stagedApp, 'Contents/MacOS/TDocs'), fs.constants.X_OK)
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', stagedApp])
    const script = path.join(stage, 'apply-update.sh')
    fs.writeFileSync(script, createMacUpdateScript(), { mode: 0o700 })
    const backup = `${appRoot}.previous-${Date.now()}`
    spawn('/bin/bash', [script, appRoot, stagedApp, backup, String(process.pid)], { detached: true, stdio: 'ignore' }).unref()
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

/** Windows：NSIS 静默安装（/S）。等待应用退出后由脚本启动安装器。 */
function applyWinUpdate(exePath) {
  requireVerifiedDownload(exePath)
  const updatesDir = path.join(app.getPath('userData'), 'updates')
  const script = path.join(updatesDir, 'apply-update.bat')
  const content = `@echo off
timeout /t 2 /nobreak >nul
start "" /wait "${exePath}" /S
`
  fs.writeFileSync(script, content)
  spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
}

module.exports = { checkForUpdates, downloadUpdate, applyMacUpdate, applyWinUpdate, semverCompare }
