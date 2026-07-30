// SECURITY: server-only — API key Gemini TIDAK boleh bocor ke client.
import 'server-only'

const GEMINI_MODEL = process.env.GEMINI_MODEL ||  'gemini-3.6-flash'

const endpoint = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`

/**
 * Panggil Gemini dan minta output JSON terstruktur sesuai responseSchema.
 * Memakai REST generateContent langsung (tanpa SDK) supaya dependency repo tetap ringan.
 *
 * Catatan: gemini-2.0-flash sudah dipensiunkan (Juni 2026).
 * Default model = gemini-2.5-flash. Ganti lewat env GEMINI_MODEL bila perlu.
 */
export async function callGeminiJSON<T>(
  prompt: string,
  responseSchema: object,
  opts?: { temperature?: number }
): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error('GEMINI_API_KEY belum diset di environment')
  
  console.log("MODEL:", GEMINI_MODEL)
  console.log("URL:", endpoint(GEMINI_MODEL))
  
  const res = await fetch(endpoint(GEMINI_MODEL), {
    
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: opts?.temperature ?? 0.7,
       
      },
    }),
    // jangan sampai di-cache oleh fetch Next
    cache: 'no-store',
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`Gemini error ${res.status}: ${detail.slice(0, 300)}`)
  }

  const data = await res.json()
  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!text) throw new Error('Gemini tidak mengembalikan konten')

  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('Output Gemini bukan JSON valid')
  }
}