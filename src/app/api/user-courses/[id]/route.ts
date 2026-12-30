import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

const VALID_STATUSES = ['PASSED', 'FAILED', 'IN_PROGRESS'] as const
type CourseStatus = (typeof VALID_STATUSES)[number]

const MAX_COURSE_ID_LENGTH = 128
const MAX_COURSE_NAME_LENGTH = 200
const MAX_GRADE_LENGTH = 50
const MAX_CREDITS = 30

function isValidStatus(value: unknown): value is CourseStatus {
  return (
    typeof value === 'string' &&
    (VALID_STATUSES as readonly string[]).includes(value)
  )
}

function validateCourseId(
  rawId: unknown
): { ok: true; id: string } | { ok: false; error: string } {
  if (typeof rawId !== 'string') {
    return { ok: false, error: '科目IDが指定されていません。' }
  }
  const id = rawId.trim()
  if (!id) {
    return { ok: false, error: '科目IDが指定されていません。' }
  }
  if (id.length > MAX_COURSE_ID_LENGTH) {
    return { ok: false, error: '科目IDの形式が不正です。' }
  }
  return { ok: true, id }
}

// 数値または非空の数値文字列のみ数値化（boolean / null / "" / 配列の暗黙変換を防止）
function parseCredits(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return Number.NaN
}

function isPgErrorWithCode(err: unknown, code: string): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === code
  )
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id: rawId } = await context.params
    const idValidation = validateCourseId(rawId)
    if (!idValidation.ok) {
      return NextResponse.json(
        { error: idValidation.error },
        { status: 400 }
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

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'リクエストボディの形式が不正です。' },
        { status: 400 }
      )
    }

    const input = body as {
      name?: unknown
      credits?: unknown
      grade?: unknown
      status?: unknown
    }

    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const credits = parseCredits(input.credits)
    const grade = typeof input.grade === 'string' ? input.grade.trim() : ''
    const status = input.status

    if (!name) {
      return NextResponse.json(
        { error: '科目名は必須です。' },
        { status: 400 }
      )
    }
    if (name.length > MAX_COURSE_NAME_LENGTH) {
      return NextResponse.json(
        { error: `科目名は ${MAX_COURSE_NAME_LENGTH} 文字以内で入力してください。` },
        { status: 400 }
      )
    }
    if (!Number.isFinite(credits) || credits < 0 || credits > MAX_CREDITS) {
      return NextResponse.json(
        { error: `単位数は 0 以上 ${MAX_CREDITS} 以下の数値で入力してください。` },
        { status: 400 }
      )
    }
    if (!grade) {
      return NextResponse.json(
        { error: '成績は必須です。' },
        { status: 400 }
      )
    }
    if (grade.length > MAX_GRADE_LENGTH) {
      return NextResponse.json(
        { error: `成績は ${MAX_GRADE_LENGTH} 文字以内で入力してください。` },
        { status: 400 }
      )
    }
    if (!isValidStatus(status)) {
      return NextResponse.json(
        { error: '履修ステータスが不正です。' },
        { status: 400 }
      )
    }

    const { rows } = await db.query(
      `
      UPDATE public.user_courses
      SET
        name = $1,
        credits = $2,
        grade = $3,
        status = $4::"CourseStatus",
        updated_at = NOW()
      WHERE id = $5 AND user_id = $6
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
      [name, credits, grade, status, idValidation.id, user.id]
    )

    if (rows.length === 0) {
      return NextResponse.json(
        { error: '指定された科目が見つかりません。' },
        { status: 404 }
      )
    }

    return NextResponse.json({ course: rows[0] })
  } catch (err) {
    console.error('[PUT /api/user-courses/[id]] error:', err)

    if (isPgErrorWithCode(err, '23505')) {
      return NextResponse.json(
        { error: '同じ科目名が既に登録されています。' },
        { status: 409 }
      )
    }

    return NextResponse.json(
      { error: '科目の更新に失敗しました。' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id: rawId } = await context.params
    const idValidation = validateCourseId(rawId)
    if (!idValidation.ok) {
      return NextResponse.json(
        { error: idValidation.error },
        { status: 400 }
      )
    }

    const { rows } = await db.query(
      `
      DELETE FROM public.user_courses
      WHERE id = $1 AND user_id = $2
      RETURNING id
      `,
      [idValidation.id, user.id]
    )

    if (rows.length === 0) {
      return NextResponse.json(
        { error: '指定された科目が見つかりません。' },
        { status: 404 }
      )
    }

    return NextResponse.json({ deletedId: rows[0].id })
  } catch (err) {
    console.error('[DELETE /api/user-courses/[id]] error:', err)
    return NextResponse.json(
      { error: '科目の削除に失敗しました。' },
      { status: 500 }
    )
  }
}