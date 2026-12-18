import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useAuth } from '../src/auth/AuthContext'
import { changePassword } from '../src/api/auth'
import { apiErrorMessage } from '../src/api/errors'
import { useTheme } from '../src/theme/ThemeProvider'
import { Screen } from '../src/components/Screen'
import { Card } from '../src/components/Card'
import { FormInput, FormLabel, PrimaryButton } from '../src/components/FormControls'
import { homeHref } from '../src/auth/roles'

export default function ChangePasswordScreen() {
  const { tokens } = useTheme()
  const { user, clearMustChangePassword } = useAuth()
  const router = useRouter()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const onSave = async () => {
    setError('')
    if (next.length < 8) return setError('New password must be at least 8 characters')
    if (next !== confirm) return setError('New passwords do not match')
    setLoading(true)
    try {
      await changePassword(current, next)
      clearMustChangePassword()
      router.replace(homeHref(user?.role || 'sales'))
    } catch (e) {
      setError(apiErrorMessage(e, 'Could not change password'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Screen>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        Update your password
      </Text>
      <Text style={{ color: tokens.textMuted, marginBottom: 12 }}>
        Your account requires a new password before you can continue.
      </Text>
      <Card>
        <FormLabel>CURRENT PASSWORD</FormLabel>
        <FormInput value={current} onChangeText={setCurrent} secureTextEntry />
        <FormLabel>NEW PASSWORD</FormLabel>
        <FormInput value={next} onChangeText={setNext} secureTextEntry />
        <FormLabel>CONFIRM NEW PASSWORD</FormLabel>
        <FormInput value={confirm} onChangeText={setConfirm} secureTextEntry />
        {error ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{error}</Text> : null}
        <View style={{ marginTop: 16 }}>
          <PrimaryButton label="Save password" onPress={() => void onSave()} loading={loading} />
        </View>
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  hero: { fontSize: 24, fontWeight: '800', marginBottom: 8 },
})
