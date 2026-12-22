import { NextResponse } from 'next/server'
import { Pool } from 'pg'
import { createClient } from '@/utils/supabase/server'

export const dynamic = 'force-dynamic'

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
})

// 日本時間 (Asia/Tokyo) の YYYY-MM-DD 文字列を取得
function getJstDateString(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

// 環境変数から1日の利用上限を取得
function getDailyRequestLimit(): number {
  const raw = process.env.DAILY_REQUEST_LIMIT ?? process.env.daily_request_limit ?? '10'
  const parsed = parseInt(raw, 10)
  return isNaN(parsed) || parsed <= 0 ? 10 : parsed
}

export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。' },
        { status: 401 },
      )
    }

    const dailyLimit = getDailyRequestLimit()

    let userResult = await pool.query(
      `SELECT daily_request_count, last_request_date, bypass_limit
       FROM public.users
       WHERE id = $1`,
      [user.id],
    )

    // 初回ログイン直後などでレコード未作成の場合の安全策
    if (userResult.rows.length === 0) {
      userResult = await pool.query(
        `INSERT INTO public.users (id, email, name, daily_request_count, bypass_limit, created_at, updated_at)
         VALUES ($1, $2, $3, 0, false, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
         RETURNING daily_request_count, last_request_date, bypass_limit`,
        [
          user.id,
          user.email ?? null,
          user.user_metadata?.full_name || user.user_metadata?.name || null,
        ],
      )
    }

    const userRow = userResult.rows[0]
    const bypassLimit = Boolean(userRow.bypass_limit)
    const todayJst = getJstDateString(new Date())
    const lastRequestJst = userRow.last_request_date
      ? getJstDateString(new Date(userRow.last_request_date))
      : null

    // JST で日付が変わっていれば本日の利用回数は 0 として返却
    const currentUsed =
      lastRequestJst === todayJst ? Number(userRow.daily_request_count ?? 0) : 0

    return NextResponse.json({
      usage: {
        used: currentUsed,
        limit: dailyLimit,
        remaining: bypassLimit ? null : Math.max(0, dailyLimit - currentUsed),
        bypassLimit,
      },
    })
  } catch (err: unknown) {
    console.error('Failed to fetch usage:', err)
    const message = err instanceof Error ? err.message : '利用状況の取得に失敗しました。'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}