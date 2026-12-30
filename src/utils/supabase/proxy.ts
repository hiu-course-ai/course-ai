import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
    let supabaseResponse = NextResponse.next({
        request,
    })

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    )
                    supabaseResponse = NextResponse.next({
                        request,
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    // セッションの検証と自動更新（サーバー側では getSession() ではなく必ず getUser() を使用）
    const {
        data: { user },
    } = await supabase.auth.getUser()

    // Supabase が更新・削除した Cookie を早期レスポンスへ引き継ぐ
    const applySupabaseCookies = (response: NextResponse) => {
        supabaseResponse.cookies.getAll().forEach((cookie) => {
            response.cookies.set(cookie)
        })
        return response
    }

    const pathname = request.nextUrl.pathname
    const isApiRoute = pathname === '/api' || pathname.startsWith('/api/')
    const isLoginRoute = pathname === '/login' || pathname.startsWith('/login/')
    const isAuthRoute = pathname === '/auth' || pathname.startsWith('/auth/')

    // 1. 未ログインユーザーの保護ルートアクセス
    if (!user) {
        if (isApiRoute) {
            return applySupabaseCookies(
                NextResponse.json(
                    { error: 'ログインが必要です。' },
                    { status: 401, headers: { 'Cache-Control': 'no-store' } }
                )
            )
        }

        if (!isLoginRoute && !isAuthRoute) {
            const url = request.nextUrl.clone()
            url.pathname = '/login'
            return applySupabaseCookies(NextResponse.redirect(url))
        }
    }

    // 2. ログイン済みユーザーが /login にアクセスした場合はトップページへリダイレクト
    if (user && isLoginRoute) {
        const url = request.nextUrl.clone()
        url.pathname = '/'
        return applySupabaseCookies(NextResponse.redirect(url))
    }

    return supabaseResponse
}