import { Link, Stack } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Not found' }} />
      <View style={styles.wrap}>
        <Text style={styles.title}>Screen not found</Text>
        <Link href="/(tabs)" asChild>
          <Pressable style={styles.btn} accessibilityRole="button">
            <Text style={styles.btnText}>Go home</Text>
          </Pressable>
        </Link>
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#eef1f6' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 16 },
  btn: { backgroundColor: '#2563eb', paddingHorizontal: 20, paddingVertical: 14, minHeight: 48, justifyContent: 'center' },
  btnText: { color: '#fff', fontWeight: '700' },
})
