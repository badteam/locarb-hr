import { supabase } from './supabase'

// Phone notifications for the site saved to the home screen (a PWA). No app store needed:
// Android (Chrome) works in the browser or saved app; iPhone only once the page is added to the home screen (iOS 16.4+).
// phone notifications go live once the push database part + push-send function are approved and deployed
export const PUSH_READY = true

// Check-in needs notifications on (phones only). 'test': only on a phone that opened the portal once with
// ?pushgate=1 (for trying it before staff); 'all': every employee; 'off': nobody. Check-out is never blocked.
export const PUSH_GATE = 'test'
export function pushGateActive() {
  if (PUSH_GATE === 'all') return true
  if (PUSH_GATE !== 'test') return false
  try {
    const q = new URLSearchParams(location.search).get('pushgate')
    if (q === '1') localStorage.setItem('pushgate', '1')
    if (q === '0') localStorage.removeItem('pushgate')
    return localStorage.getItem('pushgate') === '1'
  } catch { return false }
}
// asks the install bar to open its picture guide for this phone
export const openPushGuide = () => window.dispatchEvent(new Event('locarb:push-guide'))

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : ''
export const PLATFORM = /iPhone|iPad|iPod/i.test(UA) ? 'ios' : /Android/i.test(UA) ? 'android' : 'other'
// opened from the LoCarb Android app (android-staff/): the app starts the portal with ?src=android-app
const IN_ANDROID_APP = (() => {
  try {
    const hit = /[?&]src=android-app\b/.test(location.search) || document.referrer.startsWith('android-app://com.locarb.staff')
    if (hit) sessionStorage.setItem('android_app', '1')
    return hit || sessionStorage.getItem('android_app') === '1'
  } catch { return false }
})()
export const inAndroidApp = () => IN_ANDROID_APP
export const isStandalone = () => IN_ANDROID_APP || window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

const SW_URL = import.meta.env.BASE_URL + 'sw.js'

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null
  try { return await navigator.serviceWorker.register(SW_URL, { scope: import.meta.env.BASE_URL }) } catch { return null }
}

const b64ToBytes = (s) => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// 'on' | 'off' | 'denied' | 'unsupported' | 'need_install' (iPhone in Safari: must add to home screen first)
export async function pushState() {
  if (!pushSupported()) return PLATFORM === 'ios' && !isStandalone() ? 'need_install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration(SW_URL)
  const sub = await reg?.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('unsupported')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'denied' : 'dismissed')
  const reg = (await registerSW()) || (await navigator.serviceWorker.ready)
  await navigator.serviceWorker.ready
  const { data: key, error } = await supabase.rpc('vapid_public_key')
  if (error || !key) throw new Error('no_key')
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) })
  const j = sub.toJSON()
  const { error: e2 } = await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: UA })
  if (e2) throw e2
  return 'on'
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration(SW_URL)
  const sub = await reg?.pushManager.getSubscription()
  if (sub) { await supabase.rpc('remove_push_subscription', { p_endpoint: sub.endpoint }); await sub.unsubscribe() }
}

// a phone already subscribed keeps its subscription saved after logging in as someone else.
// A phone that already allowed notifications but has no subscription (new app install, cleared data) gets one
// here without another tap: the permission was already given, so nothing new is asked.
export async function refreshPushOwner() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return
    const reg = (await navigator.serviceWorker.getRegistration(SW_URL)) || (await registerSW())
    if (!reg) return
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      const { data: key, error } = await supabase.rpc('vapid_public_key')
      if (error || !key) return
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) })
    }
    const j = sub.toJSON()
    await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: UA })
  } catch { /* best effort */ }
}

// Android Chrome offers a real "Install" prompt; keep it so our own button can show it
let deferred = null
const listeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f(true)) })
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f(false)) })
}
export const canPromptInstall = () => !!deferred
export const onInstallable = (f) => { listeners.add(f); return () => listeners.delete(f) }
export async function promptInstall() {
  if (!deferred) return false
  deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null; listeners.forEach((f) => f(false))
  return outcome === 'accepted'
}
