import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

type Props = {
  children: React.ReactNode
  fallbackTitle?: string
  onReset?: () => void
}

type State = { error: Error | null }

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.warn('[ErrorBoundary]', error.message)
  }

  reset = () => {
    this.setState({ error: null })
    this.props.onReset?.()
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <View style={styles.wrap}>
        <Text style={styles.title}>{this.props.fallbackTitle || 'Something went wrong'}</Text>
        <Text style={styles.msg}>
          The last screen hit an error. You can retry without force-closing.
        </Text>
        <Pressable onPress={this.reset} style={styles.btn} accessibilityRole="button">
          <Text style={styles.btnText}>Try again</Text>
        </Pressable>
      </View>
    )
  }
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#eef1f6',
    gap: 12,
  },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  msg: { fontSize: 14, color: '#556174', textAlign: 'center', lineHeight: 20 },
  btn: {
    marginTop: 8,
    backgroundColor: '#2563eb',
    paddingHorizontal: 20,
    paddingVertical: 14,
    minHeight: 48,
    justifyContent: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '700' },
})
