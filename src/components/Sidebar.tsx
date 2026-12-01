'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Home,
  MessageCircle,
  BookCheck,
  GraduationCap,
  ClipboardList,
  ExternalLink,
  LogOut,
  LoaderCircle,
  Eye,
  EyeOff,
} from 'lucide-react'

// フォームのURLを変更するときは、ここのURLを差し替えてください
// 【URL差し替え箇所】用意したフォームのURLに変更
const FORM_URL = 'https://forms.gle/1G6BxejA9pxmHkvo9'

export type ShellUser = {
  name: string
  email: string
} | null

type SidebarProps = {
  user?: ShellUser
  isUserLoading?: boolean
  isUserInfoVisible?: boolean
  onToggleUserInfo?: () => void
  onLogout?: () => void
  isLoggingOut?: boolean
}

const NAV = [
  { href: '/', label: 'ホーム', icon: Home },
  {
    href: '/ai-suggest',
    label: 'AI履修相談',
    icon: MessageCircle,
  },
  {
    href: '/courses',
    label: '履修済み科目',
    icon: BookCheck,
  },
]

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/'
  return pathname.startsWith(href)
}

export function Sidebar({
  user = null,
  isUserLoading = false,
  isUserInfoVisible = false,
  onToggleUserInfo,
  onLogout,
  isLoggingOut = false,
}: SidebarProps) {
  const pathname = usePathname()

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-sidebar px-4 py-6 md:flex">
      {/* ロゴ */}
      <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <GraduationCap className="size-5" />
        </span>

        <span className="text-lg font-bold tracking-tight text-sidebar-foreground">
          HIU Course AI
        </span>
      </Link>

      {/* ナビゲーション */}
      <nav className="flex flex-1 flex-col gap-1">
        {NAV.map((item) => {
          const active = isActive(pathname, item.href)

          return (
            <Link
              key={item.href}
              href={item.href}
              className={
                active
                  ? 'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
              }
            >
              <item.icon className="size-[18px]" />
              <span>{item.label}</span>
            </Link>
          )
        })}

        <a
          href={FORM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
        >
          <ClipboardList className="size-[18px]" />
          <span>バグ報告</span>
          <ExternalLink className="ml-auto size-4" />
        </a>
      </nav>

      {/* ユーザー情報・ログアウト */}
      <div className="mt-4 rounded-xl border border-border bg-card p-3">
        {isUserLoading ? (
          <div className="space-y-2 py-1">
            <div className="h-4 w-24 animate-pulse rounded bg-muted" />
            <div className="h-3 w-36 animate-pulse rounded bg-muted" />
          </div>
        ) : user ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {isUserInfoVisible ? user.name : '***'}
                </p>
                {(user.email || !isUserInfoVisible) && (
                  <p
                    title={isUserInfoVisible ? user.email : undefined}
                    className="mt-0.5 truncate text-xs text-muted-foreground"
                  >
                    {isUserInfoVisible ? user.email : '***'}
                  </p>
                )}
              </div>

              {onToggleUserInfo && (
                <button
                  type="button"
                  onClick={onToggleUserInfo}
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
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
                >
                  {isUserInfoVisible ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onLogout}
              disabled={isLoggingOut}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoggingOut ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <LogOut className="size-3.5" />
              )}
              <span>{isLoggingOut ? 'ログアウト中...' : 'ログアウト'}</span>
            </button>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">未ログイン</p>
        )}
      </div>
    </aside>
  )
}