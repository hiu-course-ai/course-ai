'use client'

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import {
  Bot,
  User,
  Send,
  LoaderCircle,
  RotateCcw,
  BookOpen,
  ExternalLink,
  X,
  GraduationCap,
  Sliders,
  Sparkles,
  AlertCircle,
} from 'lucide-react'

type Course = {
  id: string
  name: string
  teacher: string
  laboratory?: string
  courseType: string      // 授業形態 (例: 講義, 演習)
  category?: string       // 科目区分 (例: 教養, 専門)
  category_type: string   // 履修区分 (例: 必修, 選択)
  credits: number
  year: number
  openingYear: number
  semester: string
  evaluation: { name: string; percentage: number }[]
  textbook: boolean
  syllabusUrl: string
  reason: string
  similarity?: number     // ベクトル類似度 (デバッグ用)
}

type Message = {
  id: number
  role: 'user' | 'assistant'
  content: string
  courses?: Course[]
}

type UsageInfo = {
  used: number
  limit: number
  remaining: number | null
  bypassLimit: boolean
}

// 授業情報カード
function CourseCard({
  course,
  onShowReason,
}: {
  course: Course
  onShowReason: (course: Course) => void
}) {
  const total = course.evaluation.reduce(
    (sum, item) => sum + item.percentage,
    0,
  )

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white text-gray-800 shadow-sm">
      <div className="border-b border-gray-100 bg-blue-50 p-4">
        <div className="mb-2 flex items-center gap-2 text-sm text-blue-700">
          <BookOpen size={17} />
          <span>おすすめの授業</span>
          {course.similarity !== undefined && (
            <span className="rounded-md bg-blue-200/60 px-2 py-0.5 text-xs font-semibold text-blue-800">
              類似度: {(course.similarity * 100).toFixed(1)}%
            </span>
          )}
          <span className="ml-auto rounded-full bg-white px-2 py-1 text-xs">
            {course.id}
          </span>
        </div>

        <h3 className="text-lg font-bold">{course.name}</h3>

        <p className="mt-1 text-sm text-gray-600">
          担当教員：{course.teacher}
        </p>

        {course.laboratory && (
          <p className="mt-1 text-sm text-gray-600">
            研究室：{course.laboratory}
          </p>
        )}
      </div>

      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="text-gray-500">科目区分</p>
            <p className="mt-1 font-medium">{course.courseType}</p>
          </div>

          <div>
            <p className="text-gray-500">履修区分</p>
            <p className="mt-1 font-medium">
              {course.category
                ? `${course.category} ${course.category_type}`
                : course.category_type}
            </p>
          </div>

          <div>
            <p className="text-gray-500">単位数</p>
            <p className="mt-1 font-medium">{course.credits}単位</p>
          </div>

          <div>
            <p className="text-gray-500">対象年次</p>
            <p className="mt-1 font-medium">{course.year}年</p>
          </div>

          <div>
            <p className="text-gray-500">開講年度</p>
            <p className="mt-1 font-medium">{course.openingYear}年度</p>
          </div>

          <div>
            <p className="text-gray-500">開講学期</p>
            <p className="mt-1 font-medium">{course.semester}</p>
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold">成績評価の割合</p>

          <div className="space-y-2">
            {course.evaluation.map((item) => (
              <div key={item.name}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{item.name}</span>
                  <span>{item.percentage}%</span>
                </div>

                <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                  <div
                    className="h-full rounded-full bg-blue-500"
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {total !== 100 && (
            <p className="mt-2 text-xs text-amber-700">
              ※ 評価割合の合計が100%ではありません。
            </p>
          )}
        </div>

        <div className="text-sm">
          <span className="text-gray-500">教科書：</span>
          <span className="font-medium">
            {course.textbook ? 'あり' : 'なし'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onShowReason(course)}
            className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-medium text-blue-700 transition hover:bg-blue-50"
          >
            おすすめの理由を見る
          </button>

          {course.syllabusUrl && (
            <a
              href={course.syllabusUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium transition hover:bg-gray-50"
            >
              シラバスを見る
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

// チャット画面
export function ChatInterface() {
  const [faculty, setFaculty] = useState('')
  const [department, setDepartment] = useState('')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [reasonCourse, setReasonCourse] = useState<Course | null>(null)

  // API 利用状況ステート
  const [usage, setUsage] = useState<UsageInfo | null>(null)
  const [usageLoading, setUsageLoading] = useState(true)

  // デバッグ用: API 取得モードの切り替えステート ('direct' | 'recommend')
  const [fetchMode, setFetchMode] = useState<'direct' | 'recommend'>('recommend')

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 1,
      role: 'assistant',
      content:
        'こんにちは！AI履修相談です。学部・学科を選択して、学びたい分野や履修について相談してください。',
    },
  ])

  const nextId = useRef(2)
  const bottomRef = useRef<HTMLDivElement>(null)

  // 初期表示時に現在の利用状況を取得
  useEffect(() => {
    let isMounted = true

    const fetchUsage = async () => {
      try {
        const res = await fetch('/api/usage', { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (isMounted && data.usage) {
          setUsage(data.usage)
        }
      } catch (err) {
        console.error('Failed to fetch usage:', err)
      } finally {
        if (isMounted) {
          setUsageLoading(false)
        }
      }
    }

    fetchUsage()

    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  // 通常検索モードかつ bypassLimit が false で残り回数が 0 の場合に送信を制限
  const isLimitReached =
    fetchMode === 'recommend' &&
    usage !== null &&
    !usage.bypassLimit &&
    usage.remaining !== null &&
    usage.remaining <= 0

  const departments: Record<string, string[]> = {
    経営情報学部: ['先端経営学科', 'システム情報学科'],
    情報メディア学部: ['情報メディア学科'],
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const text = input.trim()
    if (!text || loading || isLimitReached) return

    const userMessage: Message = {
      id: nextId.current++,
      role: 'user',
      content: text,
    }

    setMessages((prev) => [...prev, userMessage])
    setInput('')
    setLoading(true)

    try {
      let fetchedCourses: Course[] = []
      let contentText = ''

      if (fetchMode === 'direct') {
        // Mode A: DBから全件(5件)直接取得
        const res = await fetch('/api/courses')
        if (!res.ok) throw new Error('DB直接取得に失敗しました')
        const data = await res.json()
        fetchedCourses = data.courses || []
        contentText = `[デバッグ: DB直接取得] 登録されている科目（${fetchedCourses.length}件）を表示します。`
      } else {
        // Mode B: recommend API 経由での pgvector ベクトル検索取得
        const res = await fetch('/api/recommend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queryText: text }),
        })

        const data = await res.json()

        // 正常時・429エラー時いずれの場合も最新の利用状況があれば即時反映
        if (data.usage) {
          setUsage(data.usage)
        }

        if (!res.ok) {
          throw new Error(data.error || 'ベクトル検索に失敗しました')
        }

        fetchedCourses = data.courses || []
        contentText = `「${text}」との関連度が高い上位 ${fetchedCourses.length} 件の科目を検索・抽出しました。`
      }

      if (!faculty || !department) {
        contentText += '\n※ より確実な推薦を行うため、上部で学部・学科も選択してください。'
      }

      const assistantMessage: Message = {
        id: nextId.current++,
        role: 'assistant',
        content: contentText,
        courses: fetchedCourses,
      }

      setMessages((prev) => [...prev, assistantMessage])
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId.current++,
          role: 'assistant',
          content: `エラーが発生しました: ${err.message || '取得に失敗しました。'}`,
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  const handleReset = () => {
    if (loading) return

    setMessages([
      {
        id: nextId.current++,
        role: 'assistant',
        content:
          '会話をリセットしました。学部・学科を選択して、新しい相談を始めてください。',
      },
    ])

    setInput('')
    setReasonCourse(null)
  }

  return (
    <div className="flex h-[calc(100vh-64px)] min-h-[500px] flex-col bg-gray-50">
      {/* 画面上部 */}
      <header className="border-b border-gray-200 bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-100 p-2 text-blue-700">
              <GraduationCap size={24} />
            </div>

            <div>
              <h1 className="text-lg font-bold text-gray-900">
                AI履修相談 (HIU Course AI)
              </h1>
              <p className="text-xs text-gray-500">
                自分に合った授業を探しましょう
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw size={15} />
            <span className="hidden sm:inline">会話をリセット</span>
          </button>
        </div>

        {/* 学部・学科選択 */}
        <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">
              学部
            </span>

            <select
              value={faculty}
              onChange={(event) => {
                setFaculty(event.target.value)
                setDepartment('')
              }}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
              <option value="">学部を選択してください</option>

              {Object.keys(departments).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">
              学科
            </span>

            <select
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              disabled={!faculty}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-gray-100"
            >
              <option value="">学科を選択してください</option>

              {(departments[faculty] ?? []).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* デバッグ用：取得APIモード切り替えスイッチ */}
        <div className="mx-auto mt-4 max-w-5xl rounded-lg border border-amber-200 bg-amber-50/70 p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
            <Sliders size={14} />
            <span>【デバッグ用】データ取得 API 切り替え</span>
          </div>

          <div className="mt-2 flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="radio"
                name="fetchMode"
                value="recommend"
                checked={fetchMode === 'recommend'}
                onChange={() => setFetchMode('recommend')}
                className="text-blue-600 focus:ring-blue-500"
              />
              <span className="font-medium">
                ベクトル検索 (/api/recommend)
              </span>
              <span className="text-gray-500">- 入力テキストをもとに類似度検索</span>
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
              <input
                type="radio"
                name="fetchMode"
                value="direct"
                checked={fetchMode === 'direct'}
                onChange={() => setFetchMode('direct')}
                className="text-blue-600 focus:ring-blue-500"
              />
              <span className="font-medium">
                DB直接取得 (/api/courses)
              </span>
              <span className="text-gray-500">- DBから固定で5件取得</span>
            </label>
          </div>
        </div>
      </header>

      {/* チャットメッセージ一覧 */}
      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex gap-3 ${
                message.role === 'user' ? 'flex-row-reverse' : ''
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                  message.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-200 text-gray-700'
                }`}
              >
                {message.role === 'user' ? (
                  <User size={18} />
                ) : (
                  <Bot size={19} />
                )}
              </div>

              <div className="min-w-0 max-w-[85%]">
                <div
                  className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-7 ${
                    message.role === 'user'
                      ? 'rounded-tr-sm bg-blue-600 text-white'
                      : 'rounded-tl-sm border border-gray-200 bg-white text-gray-800'
                  }`}
                >
                  {message.content}
                </div>

                {message.courses?.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    onShowReason={setReasonCourse}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* AI回答待ちの表示 */}
          {loading && (
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-200 text-gray-700">
                <Bot size={19} />
              </div>

              <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
                <LoaderCircle size={17} className="animate-spin" />
                {fetchMode === 'recommend'
                  ? '入力文をベクトル化して類似科目を検索中...'
                  : 'データベースから科目を読み込み中...'}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* メッセージ入力欄 */}
      <footer className="border-t border-gray-200 bg-white px-4 py-4 sm:px-6">
        {/* 本日の残り利用回数ステータス */}
        <div className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between text-xs">
          {usageLoading ? (
            <span className="text-gray-400">利用状況を確認中...</span>
          ) : usage ? (
            usage.bypassLimit ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700">
                <Sparkles size={13} />
                本日の残り相談回数：無制限
              </span>
            ) : isLimitReached ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2.5 py-1 font-medium text-red-600">
                <AlertCircle size={14} />
                本日の利用上限（{usage.limit}回）に達しました。毎日 0:00（日本時間）にリセットされます。
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
                  (usage.remaining ?? 0) <= 2
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                本日の残り相談回数：あと {usage.remaining} / {usage.limit} 回
              </span>
            )
          ) : null}
        </div>

        <form
          onSubmit={handleSubmit}
          className="mx-auto flex max-w-3xl items-end gap-3"
        >
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isLimitReached
                ? '本日の利用上限に達しました（毎日 0:00 にリセットされます）'
                : '例：プログラミングを学びたい / 心理学について知りたい'
            }
            rows={1}
            disabled={loading || isLimitReached}
            className="max-h-36 min-h-12 flex-1 resize-y rounded-xl border border-gray-300 px-4 py-3 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
          />

          <button
            type="submit"
            disabled={!input.trim() || loading || isLimitReached}
            aria-label="メッセージを送信"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
          >
            {loading ? (
              <LoaderCircle size={20} className="animate-spin" />
            ) : (
              <Send size={19} />
            )}
          </button>
        </form>

        <p className="mx-auto mt-2 max-w-3xl text-xs text-gray-400">
          Enterで送信・Shift + Enterで改行
        </p>
      </footer>

      {/* おすすめ理由のポップアップ */}
      {reasonCourse && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setReasonCourse(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reason-title"
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm text-blue-600">
                  おすすめの理由
                </p>

                <h2
                  id="reason-title"
                  className="mt-1 text-lg font-bold text-gray-900"
                >
                  {reasonCourse.name}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setReasonCourse(null)}
                aria-label="ポップアップを閉じる"
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <X size={20} />
              </button>
            </div>

            <p className="whitespace-pre-wrap text-sm leading-7 text-gray-700">
              {reasonCourse.reason}
            </p>

            <button
              type="button"
              onClick={() => setReasonCourse(null)}
              className="mt-6 w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  )
}