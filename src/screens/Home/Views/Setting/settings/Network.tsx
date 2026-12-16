import { memo, useCallback, useEffect, useState } from 'react'
import { TextInput, View } from 'react-native'

import Section from '../components/Section'
import Button from '../components/Button'
import CheckBoxItem from '../components/CheckBoxItem'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import {
  connectWg,
  disconnectWg,
  getWgStatus,
  getWgVersion,
  isWgSupported,
  loadWgConfig,
  looksLikeWgConfig,
  prepareWg,
  saveWgConfig,
  type WgStatus,
} from '@/core/wg'
import {
  loadConfig as loadServerConfig,
  saveConfig as saveServerConfig,
  ping as pingServer,
  type BydSyncConfig,
} from '@/core/bydsync'

const formatBytes = (n: number) => {
  if (!n) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

/**
 * 网络设置：节点加速（WireGuard，仅本应用分流）与服务端曲库地址。
 *
 * 车机用 4G 时，家里的服务端曲库只能通过 WireGuard 访问；
 * 这里把配置收进设置，避免在「服务端曲库」页面反复填写。
 */
export default memo(() => {
  const t = useI18n()
  const theme = useTheme()

  const [conf, setConf] = useState('')
  const [auto, setAuto] = useState(false)
  const [status, setStatus] = useState<WgStatus>({ up: false, version: '', authorized: false })
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState('')
  const [server, setServer] = useState<BydSyncConfig>({ host: '', user: '', pass: '' })
  const [serverBusy, setServerBusy] = useState(false)
  const [serverState, setServerState] = useState<'idle' | 'ok' | 'fail'>('idle')
  const [serverStateMsg, setServerStateMsg] = useState('')

  const refreshStatus = useCallback(async() => {
    if (!isWgSupported) return
    try {
      setStatus(await getWgStatus())
    } catch (err) {
      // 状态读取失败不打扰用户
    }
  }, [])

  useEffect(() => {
    void loadWgConfig().then(({ config, autoConnect }) => {
      setConf(config)
      setAuto(autoConnect)
    })
    void loadServerConfig().then(setServer)
    void getWgVersion().then(setVersion).catch(() => {})
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    const timer = setInterval(() => {
      void refreshStatus()
    }, 5000)
    return () => clearInterval(timer)
  }, [refreshStatus])

  const handleSaveConf = () => {
    void saveWgConfig(conf, auto).then(() => {
      toast(t('setting_wg_saved'))
    })
  }

  const handleToggleAuto = (value: boolean) => {
    setAuto(value)
    void saveWgConfig(conf, value)
  }

  const handleConnect = async() => {
    if (!isWgSupported) {
      toast(t('setting_wg_unsupported'), 'long')
      return
    }
    if (!looksLikeWgConfig(conf)) {
      toast(t('setting_wg_invalid'), 'long')
      return
    }
    setBusy(true)
    try {
      await saveWgConfig(conf, auto)
      const prepared = await prepareWg()
      if (prepared == 'denied' || prepared == 'cancelled' || prepared == 'pending') {
        toast(t('setting_wg_unauthorized'), 'long')
        return
      }
      await connectWg(conf)
      await refreshStatus()
      toast(t('setting_wg_connected'))
      if (server.host.trim()) {
        try {
          await pingServer()
          setServerState('ok')
          setServerStateMsg('')
        } catch (err: any) {
          setServerState('fail')
          setServerStateMsg(err?.message ?? String(err))
        }
      }
    } catch (err: any) {
      toast(t('setting_wg_failed', { msg: err?.message ?? String(err) }), 'long')
    } finally {
      setBusy(false)
    }
  }

  const handleDisconnect = async() => {
    setBusy(true)
    try {
      await disconnectWg()
      await refreshStatus()
    } catch (err: any) {
      toast(t('setting_wg_failed', { msg: err?.message ?? String(err) }), 'long')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveServer = async() => {
    if (!server.host.trim()) {
      toast(t('server_music_host_required'), 'long')
      return
    }
    setServerBusy(true)
    try {
      await saveServerConfig(server)
      await pingServer()
      setServerState('ok')
      setServerStateMsg('')
      toast(t('setting_wg_saved'))
    } catch (err: any) {
      setServerState('fail')
      setServerStateMsg(err?.message ?? String(err))
      toast(`${t('server_music_connect_failed')}: ${err?.message ?? String(err)}`, 'long')
    } finally {
      setServerBusy(false)
    }
  }

  const stateText = status.up ? t('setting_wg_connected') : t('setting_wg_disconnected')

  return (
    <>
      <Section title={t('setting_wg')}>
        <View style={styles.tipRow}>
          <Text size={11} color={theme['c-350']}>{t('setting_wg_tip')}</Text>
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('setting_wg_conf')}</Text>
          <TextInput
            value={conf}
            onChangeText={setConf}
            placeholder={t('setting_wg_conf_placeholder')}
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.textarea, color: theme['c-font'], borderColor: theme['c-350'] }}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.buttonRow}>
          <Button onPress={handleSaveConf}>{t('setting_wg_save')}</Button>
          {
            status.up
              ? <Button onPress={handleDisconnect} disabled={busy}>{t('setting_wg_disconnect')}</Button>
              : <Button onPress={handleConnect} disabled={busy}>{busy ? t('setting_wg_connecting') : t('setting_wg_connect')}</Button>
          }
        </View>
        <CheckBoxItem check={auto} onChange={handleToggleAuto} label={t('setting_wg_auto')} />
        <View style={styles.statusRow}>
          <Text size={12} color={theme['c-font-label']}>{t('setting_wg_status')}: {stateText}</Text>
          <Text size={11} color={theme['c-350']} style={styles.statusLine}>
            {status.authorized ? t('setting_wg_authorized') : t('setting_wg_unauthorized')}
          </Text>
          {
            version
              ? (
                  <Text size={11} color={theme['c-350']} style={styles.statusLine}>
                    {t('setting_wg_version')}: {version}
                  </Text>
                )
              : null
          }
          {
            status.up
              ? (
                  <>
                    <Text size={11} color={theme['c-350']} style={styles.statusLine}>
                      {t('setting_wg_traffic')}: {formatBytes(status.tx ?? 0)} / {formatBytes(status.rx ?? 0)}
                    </Text>
                    <Text size={11} color={theme['c-350']} style={styles.statusLine}>
                      {t('setting_wg_handshake')}: {status.handshake ? new Date(status.handshake).toLocaleTimeString() : '-'}
                    </Text>
                  </>
                )
              : null
          }
          {
            server.host.trim()
              ? (
                  <Text size={11} color={theme['c-350']} style={styles.statusLine}>
                    {t('setting_wg_server')}: {serverState === 'ok' ? t('setting_wg_server_ok') : serverState === 'fail' ? `${t('setting_wg_server_fail')}${serverStateMsg ? ` (${serverStateMsg})` : ''}` : '-'}
                  </Text>
                )
              : null
          }
        </View>
      </Section>
      <Section title={t('setting_server')}>
        <View style={styles.tipRow}>
          <Text size={11} color={theme['c-350']}>{t('setting_server_tip')}</Text>
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_host')}</Text>
          <TextInput
            value={server.host}
            onChangeText={host => { setServer(prev => ({ ...prev, host })) }}
            placeholder="http://10.168.3.150:8001"
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_user')}</Text>
          <TextInput
            value={server.user}
            onChangeText={user => { setServer(prev => ({ ...prev, user })) }}
            placeholder="admin"
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_pass')}</Text>
          <TextInput
            value={server.pass}
            onChangeText={pass => { setServer(prev => ({ ...prev, pass })) }}
            placeholder=""
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.buttonRow}>
          <Button onPress={handleSaveServer} disabled={serverBusy}>{t('setting_server_apply')}</Button>
        </View>
      </Section>
    </>
  )
})

const styles = createStyle({
  tipRow: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingTop: 5,
    paddingBottom: 5,
  },
  field: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingTop: 4,
    paddingBottom: 4,
  },
  fieldLabel: {
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
    height: 36,
  },
  textarea: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
    minHeight: 140,
    textAlignVertical: 'top',
  },
  buttonRow: {
    flexDirection: 'row',
    paddingLeft: 25,
    paddingTop: 6,
    paddingBottom: 6,
  },
  statusRow: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingBottom: 10,
  },
  statusLine: {
    marginTop: 3,
  },
})
