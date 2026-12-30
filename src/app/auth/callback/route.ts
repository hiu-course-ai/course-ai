import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

const MAX_NEXT_LENGTH = 512

function normalizeHost(rawHost: string | null | undefined): string | null {
  if (!rawHost) return null
  const trimmed = rawHost.trim()
  // カンマ区切り・パス・クエリ・認証情報・空白を含む値は拒否
  if (!trimmed || /[\s/\\?#@,]/.test(trimmed)) return null

  try {
    const parsed = new URL(`https://${trimmed}`)
    if (
      parsed.host.toLowerCase() !== trimmed.toLowerCase() ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return null
    }
    return parsed.host.toLowerCase()
  } catch {
    return null
  }
}

function getEnvHost(rawValue: string | undefined): string | null {
  if (!rawValue) return null
  const trimmed = rawValue.trim()
  if (!trimmed) return null

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    return normalizeHost(new URL(withScheme).host)
  } catch {
    return null
  }
}

function resolveRedirectOrigin(request: Request, origin: string): string {
  if (process.env.NODE_ENV === 'development') {
    return origin
  }

  const forwardedHost = normalizeHost(request.headers.get('x-forwarded-host'))
  if (!forwardedHost) {
    return origin
  }

  const originHost = normalizeHost(new URL(origin).host)
  // リクエスト元と一致する場合はスキーム（http/https）を維持してそのまま返す
  if (originHost && forwardedHost === originHost) {
    return origin
  }

  const allowedHosts = new Set<string>()
  for (const envHost of [
    getEnvHost(process.env.NEXT_PUBLIC_SITE_URL),
    getEnvHost(process.env.VERCEL_URL),
    getEnvHost(process.env.VERCEL_BRANCH_URL),
    getEnvHost(process.env.VERCEL_PROJECT_PRODUCTION_URL),
  ]) {
    if (envHost) allowedHosts.add(envHost)
  }

  if (allowedHosts.has(forwardedHost)) {
    return `https://${forwardedHost}`
  }

  return origin
}

function sanitizeNextPath(rawNext: string | null, baseOrigin: string): string {
  if (!rawNext || rawNext.length > MAX_NEXT_LENGTH) return '/'
  if (
    !rawNext.startsWith('/') ||
    rawNext.startsWith('//') ||
    rawNext.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(rawNext)
  ) {
    return '/'
  }

  try {
    const parsed = new URL(rawNext, baseOrigin)
    if (parsed.origin !== baseOrigin || parsed.pathname.startsWith('//')) {
      return '/'
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return '/'
  }
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const redirectOrigin = resolveRedirectOrigin(request, origin)
  const code = searchParams.get('code')
  const next = sanitizeNextPath(searchParams.get('next'), redirectOrigin)

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      return NextResponse.redirect(new URL(next, redirectOrigin))
    }
  }

  // 認証コードがない、またはセッション交換に失敗した場合はエラーパラメータ付きでログイン画面へ戻す
  return NextResponse.redirect(
    new URL('/login?error=auth_callback_failed', redirectOrigin)
  )
}