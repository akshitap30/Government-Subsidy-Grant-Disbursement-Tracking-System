import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { apiClient, getErrorMessage } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { JurisdictionFields } from '@/pages/beneficiary/JurisdictionFields'
import { useAuth, waitForAuthService } from '@/context/AuthContext'
import { Input } from '@/components/ui/Input'

export function RegistrationPage() {
  const navigate = useNavigate()
  const { signIn } = useAuth()
  const [location, setLocation] = useState({ state: '', district: '' })
  const [progress, setProgress] = useState('')
  const busy = Boolean(progress)
  const [error, setError] = useState('')

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (busy || !location.state || !location.district || !form.reportValidity()) return
    const { password, ...profile } = Object.fromEntries(new FormData(form))
    setError('')
    setProgress('Connecting to the account service…')
    try {
      await waitForAuthService()
      setProgress('Creating your account…')
      await apiClient.post('/api/v1/auth/register', { profile, password }, { timeout: 45_000 })
      setProgress('Signing you in…')
      try {
        await signIn(String(profile.email).trim(), String(password), 'BENEFICIARY')
        navigate('/', { replace: true })
      } catch {
        navigate('/login', { replace: true, state: { registered: true, email: profile.email } })
      }
    } catch (failure) {
      const cause = failure instanceof Error ? failure.cause : undefined
      if (axios.isAxiosError(cause) && (!cause.response || cause.response.status >= 500)) {
        setError('We couldn’t confirm whether your account was created. Try signing in with the email and password you entered. If sign-in fails, return here and try again.')
      } else {
        setError(getErrorMessage(failure))
      }
    } finally {
      setProgress('')
    }
  }

  return <main className="min-h-screen bg-slate-100 p-5">
    <section className="mx-auto max-w-xl rounded-xl border bg-white p-6">
      <h1 className="mb-4 text-2xl font-bold">Create a beneficiary account</h1>
      <form onSubmit={register} className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name" name="fullName" autoComplete="name" maxLength={255} required />
        <Input label="Aadhaar number" name="aadhaarNumber" inputMode="numeric" autoComplete="off" maxLength={12} pattern="[0-9]{12}" helperText="Enter 12 digits. Aadhaar is an identity document, not proof of citizenship." required />
        <Input label="Date of birth" name="dateOfBirth" type="date" autoComplete="bday" required />
        <Input label="Email" name="email" type="email" autoComplete="email" maxLength={254} required />
        <Input label="Mobile number" name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={20} required />
        <Input label="Residential address" name="address" autoComplete="street-address" maxLength={1000} required />
        <div className="sm:col-span-2"><JurisdictionFields {...location} onChange={(state, district) => setLocation({ state, district })} /></div>
        <Input label="Password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required />
        <p className="text-sm text-slate-600 sm:col-span-2">Use at least 12 characters and no more than 72 UTF-8 bytes.</p>
        {error && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{error}</p>}
        {progress && <p role="status" className="text-sm text-slate-600 sm:col-span-2">{progress}</p>}
        <Button type="submit" isLoading={busy} disabled={busy || !location.state || !location.district}>Create account</Button>
      </form>
      <Link className="mt-4 inline-block text-sm text-blue-700 underline" to="/login">Back to sign in</Link>
    </section>
  </main>
}
