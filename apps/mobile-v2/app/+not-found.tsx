import { Link, Stack } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../src/theme/ThemeProvider'

export default function NotFoundScreen() {
  const { tokens } = useTheme()
  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View style={[styles.wrap, { backgroundColor: tokens.bg }]}>
        <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
          Screen not found
        </Text>
        <Link href="/" asChild>
          <Pressable
            style={[styles.btn, { backgroundColor: tokens.primary }]}
            accessibilityRole="button"
          >
            <Text style={[styles.btnText, { color: tokens.primaryContrast }]}>Go home</Text>
          </Pressable>
        </Link>
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 16 },
  btn: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    minHeight: 48,
    justifyContent: 'center',
  },
  btnText: { fontWeight: '700' },
})
