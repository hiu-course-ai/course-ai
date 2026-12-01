'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Home,
  Sparkles,
  BookCheck,
  LogOut,
  LoaderCircle,
  Eye,
  EyeOff,
  ClipboardList,
} from 'lucide-react'

import { Header } from '@/components/Header'
import { Sidebar, type ShellUser } from '@/components/Sidebar'
import { createClient } from '@/utils/supabase/client'

// フォームのURLを変更するときは、Sidebar.tsx とあわせて差し替えてください
const FORM_URL = 'https://forms.gle/1G6BxejA9pxmHkvo9'

const NAV = [
  {
    href: '/',
    label: 'ホーム',
    icon: Home,
  },
  {
    href: '/ai-suggest',
    label: 'AI履修提案',
    icon: Sparkles,
  },
  {
    href: '/courses',
    label: '履修済み科目',
    icon: BookCheck,
  },
]

function isActive(pathname: string, href: string) {
  if (href === '/') {
    return pathname === '/'
  }

  return pathname.startsWith(href)
}

function toShellUser(
  user: {
    email?: string | null
    user_metadata?: { full_name?: string; name?: string }
  } | null,
): ShellUser {
  if (!user) return null
  const email = user.email ?? ''
  const name =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    (email ? email.split('@')[0] : 'ログインユーザー')

  return { name, email }
}

export function AppShell({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const router = useRouter()

  const [user, setUser] = useState<ShellUser>(null)
  const [isUserLoading, setIsUserLoading] = useState(true)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [isUserInfoVisible, setIsUserInfoVisible] = useState(false)

  const isLoginPage = pathname?.startsWith('/login') ?? false

  useEffect(() => {
    const supabase = createClient()
    let isMounted = true

    const loadUser = async () => {
      try {
        const {
          data: { user: currentUser },
        } = await supabase.auth.getUser()
        if (isMounted) {
          setUser(toShellUser(currentUser))
        }
      } finally {
        if (isMounted) {
          setIsUserLoading(false)
        }
      }
    }

    loadUser()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (isMounted) {
        setUser(toShellUser(session?.user ?? null))
        setIsUserLoading(false)
      }
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)

    try {
      const supabase = createClient()
      await supabase.auth.signOut()
      setUser(null)
      router.push('/login')
      router.refresh()
    } catch (error) {
      console.error('Logout failed:', error)
      setIsLoggingOut(false)
    }
  }

  const toggleUserInfo = () => {
    setIsUserInfoVisible((prev) => !prev)
  }

  // ログイン画面ではヘッダー・サイドバー・下部ナビを非表示にして全画面表示
  if (isLoginPage) {
    return <div className="min-h-svh bg-background">{children}</div>
  }

  return (
    <div className="min-h-svh bg-background">
      {/* スマートフォン用ヘッダー */}
      <Header />

      {/* PC用サイドバー */}
      <Sidebar
        user={user}
        isUserLoading={isUserLoading}
        isUserInfoVisible={isUserInfoVisible}
        onToggleUserInfo={toggleUserInfo}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
      />

      {/* メインコンテンツ */}
      <div className="md:pl-64">
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 md:px-8 md:pb-10 md:pt-8">
          {/* スマートフォン用ユーザー情報・ログアウトバー */}
          {!isUserLoading && user && (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 md:hidden">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {isUserInfoVisible ? user.name : '***'}
                </p>
                {(user.email || !isUserInfoVisible) && (
                  <p className="truncate text-xs text-muted-foreground">
                    {isUserInfoVisible ? user.email : '***'}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleUserInfo}
                  aria-label={
                    isUserInfoVisible
                      ? 'アカウント情報を非表示'
                      : 'アカウント情報を表示'
                  }
                  title={
                    isUserInfoVisible
                      ? 'アカウント情報を非表示'
                      : 'アカウント情報を表示'
                  }
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition hover:bg-accent hover:text-foreground"
                >
                  {isUserInfoVisible ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLoggingOut ? (
                    <LoaderCircle className="size-3.5 animate-spin" />
                  ) : (
                    <LogOut className="size-3.5" />
                  )}
                  <span>ログアウト</span>
                </button>
              </div>
            </div>
          )}

          {children}
        </main>
      </div>

      {/* スマートフォン用下部ナビゲーション */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-lg items-stretch justify-around">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href)

            return (
              <Link
                key={item.href}
                href={item.href}
                className={
                  active
                    ? 'flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-primary'
                    : 'flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground'
                }
              >
                <item.icon className="size-5" />
                <span>{item.label}</span>
              </Link>
            )
          })}

          <a
            href={FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground transition hover:text-foreground"
          >
            <ClipboardList className="size-5" />
            <span>バグ報告</span>
          </a>
        </div>
      </nav>
    </div>
  )
}