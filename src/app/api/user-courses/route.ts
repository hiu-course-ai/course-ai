import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

const VALID_STATUSES = ['PASSED', 'FAILED', 'IN_PROGRESS'] as const
type CourseStatus = (typeof VALID_STATUSES)[number]

interface CourseInput {
  name?: unknown
  credits?: unknown
  status?: unknown
  grade?: unknown
}

interface NormalizedCourse {
  name: string
  credits: number
  status: CourseStatus
  grade: string
}

function isValidStatus(value: unknown): value is CourseStatus {
  return (
    typeof value === 'string' &&
    (VALID_STATUSES as readonly string[]).includes(value)
  )
}

function isPgErrorWithCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === code
  )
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
        { status: 401 }
      )
    }

    const { rows } = await db.query(
      `
      SELECT
        id,
        user_id AS "userId",
        name,
        credits,
        status::text AS status,
        grade,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM public.user_courses
      WHERE user_id = $1
      ORDER BY updated_at DESC, name ASC
      `,
      [user.id]
    )

    return NextResponse.json({ courses: rows })
  } catch (err) {
    console.error('[GET /api/user-courses] error:', err)
    return NextResponse.json(
      { error: '保存済み科目の取得に失敗しました。' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json(
      { error: 'ログインが必要です。' },
      { status: 401 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: 'リクエストボディが正しい JSON ではありません。' },
      { status: 400 }
    )
  }

  const rawCourses =
    typeof body === 'object' && body !== null && 'courses' in body
      ? (body as { courses?: unknown }).courses
      : undefined

  if (!Array.isArray(rawCourses) || rawCourses.length === 0) {
    return NextResponse.json(
      { error: '保存する科目データが空です。' },
      { status: 400 }
    )
  }

  // 同一リクエスト内の重複科目名は後勝ちで集約
  const courseMap = new Map<string, NormalizedCourse>()

  for (let i = 0; i < rawCourses.length; i++) {
    const item = rawCourses[i] as CourseInput
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    const credits = Number(item?.credits)
    const grade = typeof item?.grade === 'string' ? item.grade.trim() : ''
    const status = item?.status

    if (!name) {
      return NextResponse.json(
        { error: `${i + 1} 件目の科目名が空です。` },
        { status: 400 }
      )
    }
    if (!Number.isFinite(credits) || credits <= 0) {
      return NextResponse.json(
        { error: `「${name}」の単位数は 0 より大きい数値にしてください。` },
        { status: 400 }
      )
    }
    if (!isValidStatus(status)) {
      return NextResponse.json(
        { error: `「${name}」の履修ステータスが不正です。` },
        { status: 400 }
      )
    }
    if (!grade) {
      return NextResponse.json(
        { error: `「${name}」の成績が空です。` },
        { status: 400 }
      )
    }

    courseMap.set(name, { name, credits, status, grade })
  }

  const normalizedCourses = Array.from(courseMap.values())
  const client = await db.connect()

  try {
    await client.query('BEGIN')

    // public.users 側に行が未作成の場合でも外部キー制約エラーにならないよう補完
    const metadataName =
      typeof user.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name
        : typeof user.user_metadata?.name === 'string'
          ? user.user_metadata.name
          : null

    await client.query(
      `
      INSERT INTO public.users (id, email, name, created_at, updated_at)
      VALUES ($1, $2, $3, NOW(), NOW())
      ON CONFLICT DO NOTHING
      `,
      [user.id, user.email ?? null, metadataName]
    )

    const savedRows = []
    for (const course of normalizedCourses) {
      const { rows } = await client.query(
        `
        INSERT INTO public.user_courses (
          id,
          user_id,
          name,
          credits,
          status,
          grade,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5::"CourseStatus", $6, NOW(), NOW())
        ON CONFLICT (user_id, name) DO UPDATE SET
          credits = EXCLUDED.credits,
          status = EXCLUDED.status,
          grade = EXCLUDED.grade,
          updated_at = NOW()
        RETURNING
          id,
          user_id AS "userId",
          name,
          credits,
          status::text AS status,
          grade,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        `,
        [
          randomUUID(),
          user.id,
          course.name,
          course.credits,
          course.status,
          course.grade,
        ]
      )
      savedRows.push(rows[0])
    }

    await client.query('COMMIT')

    return NextResponse.json({
      count: savedRows.length,
      courses: savedRows,
    })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('[POST /api/user-courses] error:', err)

    if (isPgErrorWithCode(err, '23503')) {
      return NextResponse.json(
        { error: 'ユーザー情報の同期に失敗したため保存できませんでした。' },
        { status: 409 }
      )
    }

    return NextResponse.json(
      { error: 'DBへの保存に失敗しました。' },
      { status: 500 }
    )
  } finally {
    client.release()
  }
}