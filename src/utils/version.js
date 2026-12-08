import { httpGet } from '@/utils/request'
import { downloadFile, stopDownload, temporaryDirectoryPath } from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

// 更新源改为本项目自己的 GitHub Release（由 CI 在每次构建后自动发布）
const GITHUB_OWNER = 'Love-and-exquisite'
const GITHUB_REPO = 'lx-music-mobile'
const apiLatestRelease = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`
const apiReleaseByTag = tag => `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/${tag}`
const apiOptions = {
  timeout: 15000,
  headers: {
    Accept: 'application/vnd.github+json',
  },
}

const abis = [
  'arm64-v8a',
  'armeabi-v7a',
  'x86_64',
  'x86',
  'universal',
]

const request = async(url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(url, apiOptions, (err, resp, body) => {
      if (err || resp.statusCode != 200 || !body) {
        ++retryNum >= 3
          ? reject(err || new Error(resp.statusMessage || resp.statusCode))
          : request(url, retryNum).then(resolve).catch(reject)
      } else resolve(body)
    })
  })
}

// 缓存最近一次拿到的 release，下载时直接复用
let latestRelease = null

const parseTag = tag => String(tag || '').replace(/^v/i, '')

const getReleaseInfo = async(url) => {
  const release = await request(url)
  if (!release || !release.tag_name) throw new Error('failed')
  latestRelease = release
  return {
    version: parseTag(release.tag_name),
    // release 正文即本次构建的修改备注
    desc: release.body || '',
    history: [],
  }
}

export const getVersionInfo = async() => {
  return getReleaseInfo(apiLatestRelease)
}

const getTargetAbi = async() => {
  const supportedAbis = await getSupportedAbis()
  for (const abi of abis) {
    if (supportedAbis.includes(abi)) return abi
  }
  return abis[abis.length - 1]
}

const findApkAsset = (release, abi) => {
  const assets = (release && release.assets) || []
  const suffix = `-${abi}.apk`
  return assets.find(asset => asset.name && asset.name.endsWith(suffix)) ||
    assets.find(asset => asset.name && asset.name.endsWith('-universal.apk')) ||
    assets.find(asset => asset.name && asset.name.endsWith('.apk'))
}

const getReleaseForVersion = async(version) => {
  if (latestRelease && parseTag(latestRelease.tag_name) === version) return latestRelease
  return request(apiReleaseByTag('v' + version))
}

let downloadJobId = null
const noop = (total, download) => {}
let apkSavePath

export const downloadNewVersion = async(version, onDownload = noop) => {
  const abi = await getTargetAbi()
  let release
  try {
    release = await getReleaseForVersion(version)
  } catch (err) {
    throw new Error('failed to get release')
  }
  const asset = findApkAsset(release, abi)
  if (!asset || !asset.browser_download_url) throw new Error('no apk asset in release')
  const url = asset.browser_download_url
  let savePath = temporaryDirectoryPath + '/lx-music-mobile.apk'

  if (downloadJobId) stopDownload(downloadJobId)

  const { jobId, promise } = downloadFile(url, savePath, {
    progressInterval: 500,
    connectionTimeout: 20000,
    readTimeout: 30000,
    begin({ statusCode, contentLength }) {
      onDownload(contentLength, 0)
      // switch (statusCode) {
      //   case 200:
      //   case 206:
      //     break
      //   default:
      //     onDownload(null, contentLength, 0)
      //     break
      // }
    },
    progress({ contentLength, bytesWritten }) {
      onDownload(contentLength, bytesWritten)
    },
  })
  downloadJobId = jobId
  return promise.then(() => {
    apkSavePath = savePath
    return updateApp()
  })
}

export const updateApp = async() => {
  if (!apkSavePath) throw new Error('apk Save Path is null')
  await installApk(apkSavePath, APP_PROVIDER_NAME)
}
