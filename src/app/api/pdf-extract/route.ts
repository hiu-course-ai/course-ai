import { NextResponse } from 'next/server'
import pdfParse from 'pdf-parse'
import { createClient } from '@/utils/supabase/server'

export const runtime = 'nodejs'

const MAX_FILE_SIZE = 4 * 1024 * 1024 // 4MB
const MULTIPART_OVERHEAD_BYTES = 512 * 1024 // multipart境界・ヘッダー等の余裕分 0.5MB
const MAX_PDF_PAGES = 50
const MAX_EXTRACTED_TEXT_LENGTH = 200_000
const MAX_FILE_NAME_LENGTH = 255
const PDF_SIGNATURE = Buffer.from('%PDF-', 'ascii')

export async function POST(request: Request) {
  try {
    // 1. ログインユーザーの認証チェック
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

    // 2. Content-Type / Content-Length の事前チェック（過大なボディのパースを防止）
    const contentType = request.headers.get('content-type') ?? ''
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json(
        { error: 'リクエスト形式が不正です。' },
        { status: 400 }
      )
    }

    const contentLengthHeader = request.headers.get('content-length')
    if (contentLengthHeader !== null) {
      const contentLength = Number(contentLengthHeader)
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_FILE_SIZE + MULTIPART_OVERHEAD_BYTES
      ) {
        return NextResponse.json(
          { error: 'ファイルサイズは4MB以下にしてください。' },
          { status: 413 }
        )
      }
    }

    // 3. multipart/form-data のパース
    let formData: FormData
    try {
      formData = await request.formData()
    } catch {
      return NextResponse.json(
        { error: 'リクエストボディの読み取りに失敗しました。' },
        { status: 400 }
      )
    }

    const file = formData.get('file')

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'PDFファイルを選択してください。' },
        { status: 400 }
      )
    }

    // 4. 拡張子・MIMEタイプ検証（MIMEが空でない場合は application/pdf 必須）
    const safeFileName = file.name
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, MAX_FILE_NAME_LENGTH)
    const hasPdfExtension = file.name.toLowerCase().endsWith('.pdf')
    const hasValidMime = file.type === '' || file.type === 'application/pdf'

    if (!hasPdfExtension || !hasValidMime) {
      return NextResponse.json(
        { error: 'PDFファイルを選択してください。' },
        { status: 400 }
      )
    }

    // 5. ファイルサイズ検証（空ファイル・上限超過を拒否）
    if (file.size === 0) {
      return NextResponse.json(
        { error: '空のファイルは読み取れません。' },
        { status: 400 }
      )
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'ファイルサイズは4MB以下にしてください。' },
        { status: 413 }
      )
    }

    // 6. 実データのバイト長およびマジックバイト (%PDF-) 検証
    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    if (buffer.byteLength === 0) {
      return NextResponse.json(
        { error: '空のファイルは読み取れません。' },
        { status: 400 }
      )
    }

    if (buffer.byteLength > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'ファイルサイズは4MB以下にしてください。' },
        { status: 413 }
      )
    }

    if (
      buffer.byteLength < PDF_SIGNATURE.byteLength ||
      !buffer.subarray(0, PDF_SIGNATURE.byteLength).equals(PDF_SIGNATURE)
    ) {
      return NextResponse.json(
        { error: '有効なPDFファイルを選択してください。' },
        { status: 400 }
      )
    }

    // 7. ページ数上限付きで PDF を解析
    const result = await pdfParse(buffer, { max: MAX_PDF_PAGES })

    if (typeof result.numpages === 'number' && result.numpages > MAX_PDF_PAGES) {
      return NextResponse.json(
        { error: `PDFのページ数は${MAX_PDF_PAGES}ページ以下にしてください。` },
        { status: 400 }
      )
    }

    const extractedText = typeof result.text === 'string' ? result.text : ''
    if (extractedText.length > MAX_EXTRACTED_TEXT_LENGTH) {
      return NextResponse.json(
        { error: '抽出されたテキストが長すぎます。必要なページのみ含めたPDFを使用してください。' },
        { status: 400 }
      )
    }

    return NextResponse.json({
      text: extractedText,
      pages: result.numpages,
      fileName: safeFileName,
    })
  } catch (error) {
    console.error('PDF解析エラー:', error)

    return NextResponse.json(
      {
        error:
          'PDFの読み取りに失敗しました。ファイルが破損していないか確認してください。',
      },
      { status: 500 }
    )
  }
}