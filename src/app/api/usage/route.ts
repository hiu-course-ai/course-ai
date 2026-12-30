import { NextResponse } from 'next/server'
import { Pool } from 'pg'
import { createClient } from '@/utils/supabase/server'

export const dynamic = 'force-dynamic'

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
})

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

    // last_request_date は TIMESTAMP（タイムゾーンなし・UTC保存）前提のため、SQL 側で JST 日付を比較
    let userResult = await pool.query(
      `SELECT
         daily_request_count,
         bypass_limit,
         (
           last_request_date IS NOT NULL
           AND ((last_request_date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tokyo')::date
               = (NOW() AT TIME ZONE 'Asia/Tokyo')::date
         ) AS is_today_jst
       FROM public.users
       WHERE id = $1`,
      [user.id],
    )

    // 初回ログイン直後などでレコード未作成の場合の安全策
    if (userResult.rows.length === 0) {
      const metadataName =
        typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : typeof user.user_metadata?.name === 'string'
            ? user.user_metadata.name
            : null

      userResult = await pool.query(
        `INSERT INTO public.users (id, email, name, daily_request_count, bypass_limit, created_at, updated_at)
         VALUES ($1, $2, $3, 0, false, NOW(), NOW())
         ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
         RETURNING
           daily_request_count,
           bypass_limit,
           (
             last_request_date IS NOT NULL
             AND ((last_request_date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tokyo')::date
                 = (NOW() AT TIME ZONE 'Asia/Tokyo')::date
           ) AS is_today_jst`,
        [user.id, user.email ?? null, metadataName],
      )
    }

    const userRow = userResult.rows[0]
    const bypassLimit = Boolean(userRow.bypass_limit)
    const currentUsed = userRow.is_today_jst ? Number(userRow.daily_request_count ?? 0) : 0

    return NextResponse.json(
      {
        usage: {
          used: currentUsed,
          limit: dailyLimit,
          remaining: bypassLimit ? null : Math.max(0, dailyLimit - currentUsed),
          bypassLimit,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err: unknown) {
    console.error('Failed to fetch usage:', err)
    return NextResponse.json(
      { error: '利用状況の取得に失敗しました。時間をおいて再度お試しください。' },
      { status: 500 },
    )
  }
}