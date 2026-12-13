const android = require('@react-native-community/cli-platform-android')

// 显式提供 Android 平台配置：RN CLI 在本项目里未能自动发现 platform 插件，
// 会导致 native_modules.gradle 报 "React Native CLI failed to determine Android project configuration"。
module.exports = {
  project: {
    android: {
      sourceDir: './android',
      appName: 'LxMusic',
      packageName: 'com.netease.cloudmusic.iot',
    },
  },
  platforms: {
    android: {
      projectConfig: android.projectConfig,
      dependencyConfig: android.dependencyConfig,
    },
  },
}
