import { NextResponse } from 'next/server'
import { Pool } from 'pg'
import { GoogleGenAI, Type } from '@google/genai'
import { createClient } from '@/utils/supabase/server'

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

function parseEvaluation(evalText: string | null): { name: string; percentage: number }[] {
  if (!evalText) return [{ name: '総合評価', percentage: 100 }]

  const matches = Array.from(evalText.matchAll(/■?\s*([^：:\d%]+)[：:]\s*(\d+)\s*%/g))

  if (matches.length === 0) {
    return [{ name: '評価割合', percentage: 100 }]
  }

  return matches.map((m) => ({
    name: m[1].trim(),
    percentage: parseInt(m[2], 10),
  }))
}

// 理由生成エラー時のHTTPステータスとチャットバブル表示用メッセージを生成
function parseReasonGenError(err: any): { status: number; message: string } {
  const rawMessage = typeof err?.message === 'string' ? err.message : String(err || '不明なエラー')
  let parsedStatus: number | undefined =
    typeof err?.status === 'number'
      ? err.status
      : typeof err?.code === 'number'
        ? err.code
        : undefined

  try {
    const jsonMatch = rawMessage.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0])
      if (parsed?.error?.code && typeof parsed.error.code === 'number') {
        parsedStatus = parsed.error.code
      }
    }
  } catch {
    // JSONパース失敗時は rawMessage 文字列のみで判定
  }

  if (parsedStatus === 503 || rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message:
        '現在AIモデルへのアクセスが集中しており一時的に利用できません。しばらく時間を置いてから再度お試しください。（利用回数は消費されていません）',
    }
  }

  if (parsedStatus === 429 || rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'AI APIのリクエスト上限に達したため回答を生成できませんでした。時間をおいて再度お試しください。（利用回数は消費されていません）',
    }
  }

  const validStatus =
    parsedStatus && parsedStatus >= 400 && parsedStatus < 600 ? parsedStatus : 500

  return {
    status: validStatus,
    message:
      'AIによる推薦理由の生成中にエラーが発生しました。時間をおいて再度お試しください。（利用回数は消費されていません）',
  }
}

export async function POST(request: Request) {
  try {
    // 0-1. ログインユーザーの認証チェック
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。再度ログインしてください。' },
        { status: 401 },
      )
    }

    const { queryText } = await request.json()

    if (!queryText || typeof queryText !== 'string') {
      return NextResponse.json(
        { error: '検索テキスト (queryText) が指定されていません。' },
        { status: 400 },
      )
    }

    // 0-2. ユーザーの利用状況・bypass_limit の取得
    const dailyLimit = getDailyRequestLimit()
    let userResult = await pool.query(
      `SELECT daily_request_count, last_request_date, bypass_limit
       FROM public.users
       WHERE id = $1`,
      [user.id],
    )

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
    const now = new Date()
    const todayJst = getJstDateString(now)
    const lastRequestJst = userRow.last_request_date
      ? getJstDateString(new Date(userRow.last_request_date))
      : null

    const currentUsed =
      lastRequestJst === todayJst ? Number(userRow.daily_request_count ?? 0) : 0

    // bypass_limit が false かつ上限到達時は Gemini API を呼ばずにブロック
    if (!bypassLimit && currentUsed >= dailyLimit) {
      return NextResponse.json(
        {
          error: `本日の利用上限（${dailyLimit}回）に達しました。毎日 0:00（日本時間）にリセットされます。`,
          usage: {
            used: currentUsed,
            limit: dailyLimit,
            remaining: 0,
            bypassLimit: false,
          },
        },
        { status: 429 },
      )
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || ''
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY が環境変数に設定されていません。' },
        { status: 500 },
      )
    }

    const ai = new GoogleGenAI({ apiKey })

    // 1. 入力文を models/gemini-embedding-001 で 768次元ベクトルに変換
    const embedResponse = await ai.models.embedContent({
      model: 'models/gemini-embedding-001',
      contents: queryText,
      config: {
        outputDimensionality: 768,
      },
    })

    const resAny = embedResponse as any
    const embedding: number[] | undefined =
      resAny.embedding?.values || embedResponse.embeddings?.[0]?.values

    if (!embedding || embedding.length === 0) {
      throw new Error('Embedding のベクトル抽出に失敗しました。')
    }

    // 2. pgvector コサイン類似度検索
    const vectorString = JSON.stringify(embedding)
    const limit = 5

    const sql = `
      SELECT
        id,
        course_id,
        title,
        instructor,
        course_type,
        category_type,
        credits,
        year_level,
        academic_year,
        semester,
        evaluation,
        has_textbook,
        url,
        summary,
        1 - (embedding <=> $1::vector) AS similarity
      FROM public.syllabus_documents
      ORDER BY embedding <=> $1::vector ASC
      LIMIT $2;
    `

    const { rows } = await pool.query(sql, [vectorString, limit])

    if (rows.length === 0) {
      return NextResponse.json({
        courses: [],
        usage: {
          used: currentUsed,
          limit: dailyLimit,
          remaining: bypassLimit ? null : Math.max(0, dailyLimit - currentUsed),
          bypassLimit,
        },
      })
    }

    // 3. gemini-3.5-flash-lite による推薦理由の一括動的生成
    const courseSummaries = rows.map((r) => ({
      id: r.course_id || r.id,
      title: r.title,
      summary: r.summary || '概要なし',
    }))

    const prompt = `
あなたは大学の履修アドバイザーAIです。
学生の相談内容と、抽出された科目の概要をもとに、なぜその科目が学生の要望や関心に適しているのか、各科目につき100文字程度で分かりやすく具体的なおすすめ理由を作成してください。

【学生の相談内容】
${queryText}

【対象科目データ】
${JSON.stringify(courseSummaries, null, 2)}
`

    const reasonsMap: Record<string, string> = {}

    try {
      const reasonResponse = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ['id', 'reason'],
            },
          },
        },
      })

      const reasonJsonText = reasonResponse.text
      if (!reasonJsonText) {
        throw new Error('推薦理由のレスポンスが空でした。')
      }

      const parsedArray = JSON.parse(reasonJsonText) as { id: string; reason: string }[]
      parsedArray.forEach((item) => {
        reasonsMap[item.id] = item.reason
      })
    } catch (genErr: any) {
      console.error('Failed to generate recommendation reasons:', genErr)
      const { status, message } = parseReasonGenError(genErr)

      // エラー時は科目一覧を返さず、エラーステータス・メッセージ・未消費のusageのみ返却
      return NextResponse.json(
        {
          error: message,
          usage: {
            used: currentUsed,
            limit: dailyLimit,
            remaining: bypassLimit ? null : Math.max(0, dailyLimit - currentUsed),
            bypassLimit,
          },
        },
        { status },
      )
    }

    // 4. 正常完了時のみ利用回数を +1 更新
    const finalUsed = currentUsed + 1
    await pool.query(
      `UPDATE public.users
       SET daily_request_count = $1,
           last_request_date = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [finalUsed, now.toISOString(), user.id],
    )

    const usage = {
      used: finalUsed,
      limit: dailyLimit,
      remaining: bypassLimit ? null : Math.max(0, dailyLimit - finalUsed),
      bypassLimit,
    }

    // 5. UI (Course 型) へのマッピング & 生成した理由の結合
    const courses = rows.map((row) => {
      const courseId = row.course_id || row.id
      const year = parseInt(row.year_level?.replace(/[^0-9]/g, '') || '1', 10)
      const credits = parseInt(row.credits || '2', 10)
      const openingYear = parseInt(row.academic_year || '2026', 10)

      return {
        id: courseId,
        name: row.title,
        teacher: row.instructor || '未定',
        laboratory: undefined,
        courseType: row.course_type || '講義',
        category: '', // 未使用フィールド
        category_type: row.category_type || '',
        credits: isNaN(credits) ? 2 : credits,
        year: isNaN(year) ? 1 : year,
        openingYear: isNaN(openingYear) ? 2026 : openingYear,
        semester: row.semester || '前期',
        evaluation: parseEvaluation(row.evaluation),
        textbook: Boolean(row.has_textbook),
        syllabusUrl: row.url,
        reason:
          reasonsMap[courseId] ||
          'あなたの相談文のテーマや意図とシラバス内容の関連度が高いため、おすすめ科目として算出されました。',
        similarity: typeof row.similarity === 'number' ? row.similarity : parseFloat(row.similarity),
      }
    })

    return NextResponse.json({ courses, usage })
  } catch (err: any) {
    console.error('Vector Search or Reason Gen Error:', err)
    return NextResponse.json(
      { error: err.message || '処理に失敗しました。' },
      { status: 500 },
    )
  }
}