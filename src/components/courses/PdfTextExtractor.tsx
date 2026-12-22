'use client'

import { useEffect, useState } from 'react'
import {
  FileText,
  Upload,
  Copy,
  Check,
  LoaderCircle,
  AlertCircle,
  Save,
  Database,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'

// 成績の種類
type CourseGrade = '秀' | '優' | '良' | '可' | '不可' | '履修'

// 画面上の取得状況（PDF抽出・編集用）
type CourseStatus = '修得済み' | '未修得' | '履修中' | '要確認'

// DB保存用のステータス（CourseStatus enum）
type DbCourseStatus = 'PASSED' | 'FAILED' | 'IN_PROGRESS'

// PDF抽出・編集用の科目情報
type CourseRecord = {
  id: number
  courseName: string
  credits: number | null
  grade: CourseGrade | null
  status: CourseStatus
  note?: string
}

// DB保存済みの科目レコード
type SavedCourseRecord = {
  id: string
  userId: string
  name: string
  credits: number
  status: DbCourseStatus
  grade: string
  createdAt: string
  updatedAt: string
}

// PDFからの抽出結果
type ExtractResult = {
  text: string
  pages: number
  fileName: string
  courses: CourseRecord[]
}

const GRADES: CourseGrade[] = [
  '秀',
  '優',
  '良',
  '可',
  '不可',
  '履修',
]

const STATUSES: CourseStatus[] = [
  '修得済み',
  '未修得',
  '履修中',
  '要確認',
]

const DB_STATUS_OPTIONS: { value: DbCourseStatus; label: string }[] = [
  { value: 'PASSED', label: '修得済み' },
  { value: 'FAILED', label: '未修得' },
  { value: 'IN_PROGRESS', label: '履修中' },
]

// 科目名ではない集計行・見出し文字列を除外するためのキーワード
const IGNORE_KEYWORDS = [
  '小計',
  '合計',
  '科目名',
  '単位',
  '評価',
  '教養教育',
  '専門教育',
  '専門選択',
  '専門必修',
  '卒業要件',
  '学籍番号',
  'GPA',
  '年度',
  '氏名',
  '所属',
  '専攻',
]

// 画面の取得状況をDBのCourseStatusへ変換（要確認は変換せずnullを返す）
function toDbStatus(status: CourseStatus): DbCourseStatus | null {
  switch (status) {
    case '修得済み':
      return 'PASSED'
    case '未修得':
      return 'FAILED'
    case '履修中':
      return 'IN_PROGRESS'
    case '要確認':
      return null
  }
}

// DBのCourseStatusを画面表示ラベルへ変換
function toDisplayStatus(status: DbCourseStatus): string {
  switch (status) {
    case 'PASSED':
      return '修得済み'
    case 'FAILED':
      return '未修得'
    case 'IN_PROGRESS':
      return '履修中'
  }
}

// 全角英数字・記号を半角に統一する（改行や列区切りの空白は残す）
function normalizeLineText(value: string): string {
  return value.normalize('NFKC')
}

// 切り出した科目名から、前後の年度や余分な空白・数字表記ゆれを整える
function cleanCourseName(rawName: string): string {
  let name = rawName.trim()

  const segments = name.split(/\s{2,}/)
  name = segments[segments.length - 1].trim()

  name = name
    .replace(/^(?:\d{2}[前後]|[前後]|履修|不可|[秀優良可])+\s*/, '')
    .trim()

  name = name.replace(
    /([^\d\s*])([123])$/,
    (_, prefix: string, num: string) => {
      const roman = num === '3' ? 'III' : num === '2' ? 'II' : 'I'
      return `${prefix}${roman}`
    }
  )

  return name
}

// 科目名として不適切なラベル（小計・見出し等）かどうかを判定する
function isIgnoredLabel(name: string): boolean {
  if (!name || name.length < 2) {
    return true
  }

  if (/^[\d\s*./-]+$/.test(name)) {
    return true
  }

  return IGNORE_KEYWORDS.some((keyword) => name.includes(keyword))
}

// 成績と単位数から取得状況を判定する
function getInitialStatus(
  grade: CourseGrade | null,
  credits: number | null
): CourseStatus {
  if (grade === '履修') {
    return '履修中'
  }

  if (grade === '不可') {
    return '未修得'
  }

  if (
    grade === '秀' ||
    grade === '優' ||
    grade === '良' ||
    grade === '可'
  ) {
    return credits !== null && credits > 0
      ? '修得済み'
      : '要確認'
  }

  return '要確認'
}

// 事前登録リストに頼らず、PDFの文字列パターンから動的に科目一覧を作成する
function parseCourses(text: string): CourseRecord[] {
  const normalizedText = normalizeLineText(text)
  const lines = normalizedText.split(/\r?\n/)

  const records: CourseRecord[] = []
  const seenNames = new Set<string>()

  const inlineCourseRegex =
    /([^\n*]+?)\s*[*]?([1-8])\s*(?:単位\s*)?(不可|履修|秀|優|良|可)(?:\s*([0-4]))?(?:\s*(\d{2}[前後]))?/g

  const addRecord = (
    rawName: string,
    credits: number | null,
    grade: CourseGrade | null,
    note?: string
  ) => {
    const courseName = cleanCourseName(rawName)

    if (isIgnoredLabel(courseName)) {
      return
    }

    if (seenNames.has(courseName)) {
      return
    }

    seenNames.add(courseName)
    records.push({
      id: records.length + 1,
      courseName,
      credits,
      grade,
      status: getInitialStatus(grade, credits),
      note,
    })
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    let lastMatchEnd = 0
    inlineCourseRegex.lastIndex = 0

    let match: RegExpExecArray | null
    while ((match = inlineCourseRegex.exec(line)) !== null) {
      lastMatchEnd = match.index + match[0].length

      const rawName = match[1]
      const credits = Number(match[2])
      const grade = match[3] as CourseGrade

      addRecord(rawName, credits, grade)
    }

    const tail = line.slice(lastMatchEnd).trim()
    if (!tail) {
      continue
    }

    const candidateTail =
      lastMatchEnd === 0
        ? tail.replace(/^(?:\d{2}[前後])\s+/, '').trim()
        : tail

    if (lastMatchEnd === 0 && candidateTail === tail) {
      continue
    }

    const creditOnlyMatch = candidateTail.match(
      /^([^\d\s*][^\n*]{1,40}?)\s*([1-8])$/
    )
    if (creditOnlyMatch) {
      addRecord(
        creditOnlyMatch[1],
        Number(creditOnlyMatch[2]),
        null,
        '評価が記載されていないか、読み取れませんでした'
      )
      continue
    }

    const wrappedNameMatch = candidateTail.match(
      /^([^\d\s*][^\n*]{1,40})$/
    )
    if (wrappedNameMatch && i + 1 < lines.length) {
      const nextLine = lines[i + 1].trim()

      const nextFullMatch = nextLine.match(
        /^[*]?([1-8])\s*(?:単位\s*)?(不可|履修|秀|優|良|可)/
      )
      if (nextFullMatch) {
        addRecord(
          wrappedNameMatch[1],
          Number(nextFullMatch[1]),
          nextFullMatch[2] as CourseGrade
        )
        continue
      }

      const nextHeaderGradeMatch = nextLine.match(
        /^(?:科目名|単位|評価)+\s*(不可|履修|秀|優|良|可)/
      )
      if (nextHeaderGradeMatch) {
        addRecord(
          wrappedNameMatch[1],
          null,
          nextHeaderGradeMatch[1] as CourseGrade,
          '表見出しと重なったため単位数が読み取れませんでした'
        )
        continue
      }
    }
  }

  return records
}

// 整理済みの科目一覧を1行1科目のテキストに整形する
function formatOrganizedCoursesText(
  courses: CourseRecord[],
  totalEarnedCredits: number
): string {
  const header = [
    `抽出科目数: ${courses.length}科目 / 修得単位数合計: ${totalEarnedCredits}単位`,
    'No. | 科目名 | 単位数 | 成績 | 取得状況 | 修得単位数',
    '------------------------------------------------------------',
  ]

  const rows = courses.map((course, index) => {
    const no = String(index + 1).padStart(2, '0')
    const creditsText =
      course.credits !== null ? `${course.credits}単位` : '未読取'
    const gradeText = course.grade ?? '未読取'
    const earnedText =
      course.status === '修得済み' && course.credits !== null
        ? `${course.credits}単位`
        : '0単位'

    return `${no}. ${course.courseName} | ${creditsText} | ${gradeText} | ${course.status} | ${earnedText}`
  })

  return [...header, ...rows].join('\n')
}

export function PdfTextExtractor() {
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<ExtractResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [copied, setCopied] = useState(false)
  const [copiedOrganized, setCopiedOrganized] = useState(false)

  // DB保存・一覧・編集・削除用の状態
  const [saving, setSaving] = useState(false)
  const [savedCourses, setSavedCourses] = useState<SavedCourseRecord[]>([])
  const [loadingSaved, setLoadingSaved] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<{
    name: string
    credits: string
    grade: string
    status: DbCourseStatus
  }>({
    name: '',
    credits: '',
    grade: '',
    status: 'PASSED',
  })
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // 保存済み科目一覧を取得する
  async function fetchSavedCourses() {
    setLoadingSaved(true)
    try {
      const response = await fetch('/api/user-courses', {
        method: 'GET',
        cache: 'no-store',
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error ?? '保存済み科目の取得に失敗しました。')
      }

      setSavedCourses(Array.isArray(data.courses) ? data.courses : [])
    } catch (err) {
      console.error('保存済み科目取得エラー:', err)
      setError(
        err instanceof Error
          ? err.message
          : '保存済み科目の取得に失敗しました。'
      )
    } finally {
      setLoadingSaved(false)
    }
  }

  useEffect(() => {
    fetchSavedCourses()
  }, [])

  // PDFを選択したときの処理
  function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const selectedFile = event.target.files?.[0]

    setResult(null)
    setError('')
    setSuccessMessage('')
    setCopied(false)
    setCopiedOrganized(false)

    if (!selectedFile) {
      setFile(null)
      return
    }

    if (
      selectedFile.type !== 'application/pdf' &&
      !selectedFile.name.toLowerCase().endsWith('.pdf')
    ) {
      setFile(null)
      setError('PDFファイルを選択してください。')
      event.target.value = ''
      return
    }

    if (selectedFile.size > 10 * 1024 * 1024) {
      setFile(null)
      setError('ファイルサイズは10MB以下にしてください。')
      event.target.value = ''
      return
    }

    setFile(selectedFile)
  }

  // PDFを送信して科目情報を抽出する
  async function handleExtract() {
    if (!file) {
      setError('先にPDFファイルを選択してください。')
      return
    }

    setLoading(true)
    setError('')
    setSuccessMessage('')
    setResult(null)
    setCopied(false)
    setCopiedOrganized(false)

    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch('/api/pdf-extract', {
        method: 'POST',
        body: formData,
      })

      const responseText = await response.text()

      if (!responseText.trim()) {
        throw new Error(
          `サーバーから応答がありませんでした。（HTTP ${response.status}）`
        )
      }

      let data: {
        text?: string
        pages?: number
        fileName?: string
        error?: string
      }

      try {
        data = JSON.parse(responseText)
      } catch {
        throw new Error(
          `サーバーの応答がJSON形式ではありません。（HTTP ${response.status}）`
        )
      }

      if (!response.ok) {
        throw new Error(
          data.error ??
            `PDFの読み取りに失敗しました。（HTTP ${response.status}）`
        )
      }

      const extractedText = data.text ?? ''
      const extractedCourses = parseCourses(extractedText)

      setResult({
        text: extractedText,
        pages: data.pages ?? 0,
        fileName: data.fileName ?? file.name,
        courses: extractedCourses,
      })

      if (!extractedText.trim()) {
        setError(
          '文字列を抽出できませんでした。画像形式のPDFの場合はOCRが必要です。'
        )
      }
    } catch (error) {
      console.error('PDF抽出エラー:', error)

      setError(
        error instanceof Error
          ? error.message
          : '予期しないエラーが発生しました。'
      )
    } finally {
      setLoading(false)
    }
  }

  // 抽出・編集した科目をDBに保存（同名科目は更新、新規科目は追加）
  async function handleSaveToDb() {
    if (!result?.courses.length) {
      setError('保存する科目がありません。')
      return
    }

    setError('')
    setSuccessMessage('')

    // 保存前の入力チェック（要確認は勝手に変換せず保存前に確認させる）
    const reviewItems = result.courses.filter((c) => c.status === '要確認')
    if (reviewItems.length > 0) {
      setError(
        `「要確認」の科目が ${reviewItems.length} 件あります。単位数・成績・取得状況を確認してから保存してください（${reviewItems
          .slice(0, 3)
          .map((c) => c.courseName || '科目名未入力')
          .join('、')}${reviewItems.length > 3 ? ' など' : ''}）。`
      )
      return
    }

    const payloadCourses: {
      name: string
      credits: number
      status: DbCourseStatus
      grade: string
    }[] = []

    for (const course of result.courses) {
      const trimmedName = course.courseName.trim()
      const dbStatus = toDbStatus(course.status)
      const grade = course.grade?.trim() ?? ''

      if (!trimmedName) {
        setError('科目名が空欄の行があります。入力してから保存してください。')
        return
      }
      if (
        course.credits === null ||
        !Number.isFinite(course.credits) ||
        course.credits <= 0
      ) {
        setError(
          `「${trimmedName}」の単位数を0より大きい数値で入力してください。`
        )
        return
      }
      if (!grade) {
        setError(
          `「${trimmedName}」の成績を選択してから保存してください。`
        )
        return
      }
      if (!dbStatus) {
        setError(
          `「${trimmedName}」の取得状況を確認してから保存してください。`
        )
        return
      }

      payloadCourses.push({
        name: trimmedName,
        credits: course.credits,
        status: dbStatus,
        grade,
      })
    }

    setSaving(true)
    try {
      const response = await fetch('/api/user-courses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courses: payloadCourses }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error ?? 'DBへの保存に失敗しました。')
      }

      setSuccessMessage(
        `${data.count ?? payloadCourses.length} 件の科目を保存しました（既存科目は更新、新規科目は追加）。`
      )
      await fetchSavedCourses()
    } catch (err) {
      console.error('科目保存エラー:', err)
      setError(
        err instanceof Error ? err.message : 'DBへの保存に失敗しました。'
      )
    } finally {
      setSaving(false)
    }
  }

  // 保存済み科目の編集開始
  function startEditSavedCourse(course: SavedCourseRecord) {
    setError('')
    setSuccessMessage('')
    setEditingId(course.id)
    setEditForm({
      name: course.name,
      credits: String(course.credits),
      grade: course.grade,
      status: course.status,
    })
  }

  // 保存済み科目の編集キャンセル
  function cancelEditSavedCourse() {
    setEditingId(null)
  }

  // 保存済み科目の更新（PUT /api/user-courses/[id]）
  async function handleUpdateSavedCourse(id: string) {
    const trimmedName = editForm.name.trim()
    const creditsNum = Number(editForm.credits)
    const trimmedGrade = editForm.grade.trim()

    if (!trimmedName) {
      setError('科目名は必須です。')
      return
    }
    if (!Number.isFinite(creditsNum) || creditsNum <= 0) {
      setError('単位数は0より大きい数値で入力してください。')
      return
    }
    if (!trimmedGrade) {
      setError('成績は必須です。')
      return
    }

    setUpdatingId(id)
    setError('')
    setSuccessMessage('')

    try {
      const response = await fetch(`/api/user-courses/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          credits: creditsNum,
          grade: trimmedGrade,
          status: editForm.status,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error ?? '科目の更新に失敗しました。')
      }

      setEditingId(null)
      setSuccessMessage(`「${trimmedName}」を更新しました。`)
      await fetchSavedCourses()
    } catch (err) {
      console.error('科目更新エラー:', err)
      setError(
        err instanceof Error ? err.message : '科目の更新に失敗しました。'
      )
    } finally {
      setUpdatingId(null)
    }
  }

  // 保存済み科目の削除（DELETE /api/user-courses/[id]）
  async function handleDeleteSavedCourse(course: SavedCourseRecord) {
    setDeletingId(course.id)
    setError('')
    setSuccessMessage('')

    try {
      const response = await fetch(`/api/user-courses/${course.id}`, {
        method: 'DELETE',
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error ?? '科目の削除に失敗しました。')
      }

      if (editingId === course.id) {
        setEditingId(null)
      }
      setSuccessMessage(`「${course.name}」を削除しました。`)
      await fetchSavedCourses()
    } catch (err) {
      console.error('科目削除エラー:', err)
      setError(
        err instanceof Error ? err.message : '科目の削除に失敗しました。'
      )
    } finally {
      setDeletingId(null)
    }
  }

  // 元の抽出文字列をコピーする
  async function handleCopy() {
    if (!result?.text) return

    try {
      await navigator.clipboard.writeText(result.text)
      setCopied(true)

      setTimeout(() => {
        setCopied(false)
      }, 2000)
    } catch {
      setError(
        'コピーできませんでした。ブラウザの設定を確認してください。'
      )
    }
  }

  // 整理済みの科目一覧テキストをコピーする
  async function handleCopyOrganized(totalEarnedCredits: number) {
    if (!result?.courses.length) return

    try {
      const organizedText = formatOrganizedCoursesText(
        result.courses,
        totalEarnedCredits
      )
      await navigator.clipboard.writeText(organizedText)
      setCopiedOrganized(true)

      setTimeout(() => {
        setCopiedOrganized(false)
      }, 2000)
    } catch {
      setError(
        'コピーできませんでした。ブラウザの設定を確認してください。'
      )
    }
  }

  // 科目情報を更新する
  function updateCourse(
    id: number,
    changes: Partial<CourseRecord>
  ) {
    setResult((current) => {
      if (!current) return current

      return {
        ...current,
        courses: current.courses.map((course) =>
          course.id === id
            ? { ...course, ...changes }
            : course
        ),
      }
    })
  }

  // 単位数を変更する
  function handleCreditsChange(
    course: CourseRecord,
    value: string
  ) {
    const credits =
      value.trim() === '' ? null : Number(value)

    if (
      credits !== null &&
      (!Number.isFinite(credits) || credits < 0)
    ) {
      return
    }

    const nextStatus = getInitialStatus(course.grade, credits)

    updateCourse(course.id, {
      credits,
      status: nextStatus,
      note: nextStatus === '要確認' ? course.note : undefined,
    })
  }

  // 成績を変更する
  function handleGradeChange(
    course: CourseRecord,
    value: string
  ) {
    const grade = value ? (value as CourseGrade) : null
    const nextStatus = getInitialStatus(grade, course.credits)

    updateCourse(course.id, {
      grade,
      status: nextStatus,
      note: nextStatus === '要確認' ? course.note : undefined,
    })
  }

  // 抽出結果の要確認科目数
  const needsReviewCount =
    result?.courses.filter((course) => course.status === '要確認')
      .length ?? 0

  // 抽出結果の修得単位数を集計する
  const totalEarnedCredits =
    result?.courses.reduce((total, course) => {
      if (
        course.status === '修得済み' &&
        course.credits !== null
      ) {
        return total + course.credits
      }

      return total
    }, 0) ?? 0

  // 保存済み科目の修得単位数を集計する
  const savedEarnedCredits = savedCourses.reduce((total, course) => {
    if (course.status === 'PASSED') {
      return total + Number(course.credits)
    }
    return total
  }, 0)

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6">
      {/* ページタイトル */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">
          履修済み科目
        </h1>

        <p className="mt-2 text-sm text-muted-foreground">
          成績表のPDFをアップロードして、科目名・単位数・成績・取得状況を自動抽出・整理し、データベースに保存・管理できます。
        </p>
      </div>

      {/* ① PDF選択エリア */}
      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="mb-4 flex items-center gap-2 font-semibold">
          <Upload className="size-5" />
          ① PDFファイルを選択
        </h2>

        <label
          htmlFor="pdf-file"
          className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/30 p-8 transition hover:bg-muted/60"
        >
          <FileText className="mb-3 size-10 text-muted-foreground" />

          <span className="text-sm font-medium">
            クリックしてPDFを選択
          </span>

          <span className="mt-2 text-xs text-muted-foreground">
            PDF形式・10MB以下（再読み込みで既存科目の更新・新規科目の追加が可能）
          </span>

          <input
            id="pdf-file"
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        {file && (
          <div className="mt-4 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
            <FileText className="size-5 shrink-0 text-primary" />

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {file.name}
              </p>

              <p className="text-xs text-muted-foreground">
                {(file.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleExtract}
          disabled={!file || loading}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <LoaderCircle className="size-4 animate-spin" />
              科目情報を抽出しています...
            </>
          ) : (
            <>
              <FileText className="size-4" />
              PDFから科目情報を抽出
            </>
          )}
        </button>
      </section>

      {/* 完了メッセージ */}
      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <Check className="mt-0.5 size-5 shrink-0" />
          <p>{successMessage}</p>
        </div>
      )}

      {/* エラーメッセージ */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 size-5 shrink-0" />
          <p className="whitespace-pre-wrap">{error}</p>
        </div>
      )}

      {/* ② 科目情報の確認とDB保存 */}
      {result && (
        <section className="rounded-xl border border-border bg-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-semibold">
                <Check className="size-5" />
                ② 抽出した科目情報（編集・DB保存）
              </h2>

              <p className="mt-2 text-sm text-muted-foreground">
                {result.fileName} ・ {result.pages}ページ
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyOrganized(totalEarnedCredits)}
                disabled={result.courses.length === 0}
                className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm transition hover:bg-muted disabled:opacity-50"
              >
                {copiedOrganized ? (
                  <>
                    <Check className="size-4" />
                    整理済み一覧をコピーしました
                  </>
                ) : (
                  <>
                    <Copy className="size-4" />
                    整理済み一覧をコピー
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleSaveToDb}
                disabled={result.courses.length === 0 || saving}
                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" />
                    保存中...
                  </>
                ) : (
                  <>
                    <Save className="size-4" />
                    DBに保存する
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 抽出状況 */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-4">
              <p className="text-xs text-muted-foreground">
                抽出した科目数
              </p>

              <p className="mt-1 text-xl font-bold">
                {result.courses.length} 件
              </p>
            </div>

            <div className="rounded-lg bg-muted/40 p-4">
              <p className="text-xs text-muted-foreground">
                要確認の科目
              </p>

              <p className="mt-1 text-xl font-bold">
                {needsReviewCount} 件
              </p>
            </div>

            <div className="rounded-lg bg-muted/40 p-4">
              <p className="text-xs text-muted-foreground">
                修得単位数（集計）
              </p>

              <p className="mt-1 text-xl font-bold">
                {totalEarnedCredits} 単位
              </p>
            </div>
          </div>

          {/* 科目一覧 */}
          {result.courses.length > 0 ? (
            <div className="mt-5 overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-3 py-3 font-semibold">No.</th>
                    <th className="px-3 py-3 font-semibold">科目名</th>
                    <th className="px-3 py-3 font-semibold">単位数</th>
                    <th className="px-3 py-3 font-semibold">成績</th>
                    <th className="px-3 py-3 font-semibold">取得状況</th>
                    <th className="px-3 py-3 font-semibold">修得単位数</th>
                  </tr>
                </thead>

                <tbody>
                  {result.courses.map((course, index) => (
                    <tr
                      key={course.id}
                      className={`border-t border-border ${
                        course.status === '要確認' ? 'bg-amber-50/60' : ''
                      }`}
                    >
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {index + 1}
                      </td>

                      <td className="min-w-[260px] px-3 py-3">
                        <input
                          type="text"
                          value={course.courseName}
                          aria-label={`${course.courseName}の科目名`}
                          onChange={(event) =>
                            updateCourse(course.id, {
                              courseName: event.target.value,
                            })
                          }
                          className="w-full rounded-md border border-border bg-background px-2 py-2"
                        />

                        {course.note && (
                          <p className="mt-1 text-xs text-amber-700">
                            {course.note}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <input
                          type="number"
                          min={1}
                          max={8}
                          value={course.credits ?? ''}
                          aria-label={`${course.courseName}の単位数`}
                          onChange={(event) =>
                            handleCreditsChange(
                              course,
                              event.target.value
                            )
                          }
                          className="w-20 rounded-md border border-border bg-background px-2 py-2"
                        />
                      </td>

                      <td className="px-3 py-3">
                        <select
                          value={course.grade ?? ''}
                          aria-label={`${course.courseName}の成績`}
                          onChange={(event) =>
                            handleGradeChange(
                              course,
                              event.target.value
                            )
                          }
                          className="rounded-md border border-border bg-background px-2 py-2"
                        >
                          <option value="">未読取</option>

                          {GRADES.map((grade) => (
                            <option key={grade} value={grade}>
                              {grade}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-3">
                        <select
                          value={course.status}
                          aria-label={`${course.courseName}の取得状況`}
                          onChange={(event) =>
                            updateCourse(course.id, {
                              status: event.target.value as CourseStatus,
                            })
                          }
                          className="rounded-md border border-border bg-background px-2 py-2"
                        >
                          {STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-3 font-medium">
                        {course.status === '修得済み' &&
                        course.credits !== null
                          ? `${course.credits} 単位`
                          : '0 単位'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">
              科目情報を特定できませんでした。元の抽出文字列を確認してください。
            </p>
          )}

          <p className="mt-3 text-xs text-muted-foreground">
            ※ 「要確認」の科目は保存前に単位数・成績・取得状況を確認してください。保存時は同一ユーザー・同名科目であれば更新、新規科目であれば追加されます。
          </p>
        </section>
      )}

      {/* ③ 元の抽出文字列 */}
      {result && (
        <section className="rounded-xl border border-border bg-card p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-semibold">
                <FileText className="size-5" />
                ③ 元の抽出文字列
              </h2>

              <p className="mt-2 text-sm text-muted-foreground">
                科目情報が正しく読み取れていない場合は、こちらを確認してください。
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              disabled={!result.text}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm transition hover:bg-muted disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="size-4" />
                  コピーしました
                </>
              ) : (
                <>
                  <Copy className="size-4" />
                  文字列をコピー
                </>
              )}
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border-2 border-blue-300 bg-white">
            <div className="border-b border-blue-200 bg-blue-50 px-4 py-3">
              <p className="text-sm font-semibold text-blue-900">
                ▼ PDFから抽出したデータ
              </p>
            </div>

            <div className="max-h-[600px] overflow-auto p-4">
              <pre className="whitespace-pre-wrap break-words font-mono text-sm leading-7 text-gray-800">
                {result.text || '抽出できる文字列がありません。'}
              </pre>
            </div>
          </div>
        </section>
      )}

      {/* ④ 保存済み科目一覧（DB連携） */}
      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <Database className="size-5" />
              ④ 保存済み科目一覧
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              データベースに保存されているあなたの履修科目です。後から編集・削除できます。
            </p>
          </div>

          <div className="flex items-center gap-4 text-sm">
            <span className="rounded-lg bg-muted/50 px-3 py-1.5">
              登録数: <strong>{savedCourses.length}</strong> 件
            </span>
            <span className="rounded-lg bg-muted/50 px-3 py-1.5">
              保存済み修得単位: <strong>{savedEarnedCredits}</strong> 単位
            </span>
          </div>
        </div>

        {loadingSaved ? (
          <div className="mt-5 flex items-center gap-2 rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            保存済み科目を読み込んでいます...
          </div>
        ) : savedCourses.length === 0 ? (
          <p className="mt-5 rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">
            まだ保存されている科目はありません。PDFから抽出した科目を保存するか、後から追加してください。
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-3 font-semibold">No.</th>
                  <th className="px-3 py-3 font-semibold">科目名</th>
                  <th className="px-3 py-3 font-semibold">単位数</th>
                  <th className="px-3 py-3 font-semibold">成績</th>
                  <th className="px-3 py-3 font-semibold">履修状況</th>
                  <th className="px-3 py-3 font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {savedCourses.map((course, index) => {
                  const isEditing = editingId === course.id
                  const isBusy =
                    updatingId === course.id || deletingId === course.id

                  return (
                    <tr key={course.id} className="border-t border-border">
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {index + 1}
                      </td>

                      <td className="min-w-[240px] px-3 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.name}
                            aria-label="編集中の科目名"
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                name: e.target.value,
                              }))
                            }
                            className="w-full rounded-md border border-border bg-background px-2 py-1.5"
                          />
                        ) : (
                          <span className="font-medium">{course.name}</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            max={16}
                            value={editForm.credits}
                            aria-label="編集中の単位数"
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                credits: e.target.value,
                              }))
                            }
                            className="w-20 rounded-md border border-border bg-background px-2 py-1.5"
                          />
                        ) : (
                          <span>{course.credits} 単位</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.grade}
                            aria-label="編集中の成績"
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                grade: e.target.value,
                              }))
                            }
                            className="w-20 rounded-md border border-border bg-background px-2 py-1.5"
                          />
                        ) : (
                          <span>{course.grade}</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {isEditing ? (
                          <select
                            value={editForm.status}
                            aria-label="編集中の履修状況"
                            onChange={(e) =>
                              setEditForm((prev) => ({
                                ...prev,
                                status: e.target.value as DbCourseStatus,
                              }))
                            }
                            className="rounded-md border border-border bg-background px-2 py-1.5"
                          >
                            {DB_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>{toDisplayStatus(course.status)}</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleUpdateSavedCourse(course.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
                            >
                              {updatingId === course.id ? (
                                <LoaderCircle className="size-3.5 animate-spin" />
                              ) : (
                                <Check className="size-3.5" />
                              )}
                              更新
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={cancelEditSavedCourse}
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs transition hover:bg-muted disabled:opacity-50"
                            >
                              <X className="size-3.5" />
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => startEditSavedCourse(course)}
                              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs transition hover:bg-muted disabled:opacity-50"
                            >
                              <Pencil className="size-3.5" />
                              編集
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteSavedCourse(course)}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                            >
                              {deletingId === course.id ? (
                                <LoaderCircle className="size-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="size-3.5" />
                              )}
                              削除
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}