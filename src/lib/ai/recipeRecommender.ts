// SECURITY: server-only — dipanggil dari route handler /api/ai/recipes
import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { callGeminiJSON } from './gemini'

// ————————————————————————————————————————————————————————————
// Tipe data
// ————————————————————————————————————————————————————————————
export interface StockProduct {
  id: string
  name: string
  unit: string
  price: number
  category: string | null
}

export interface RecipeIngredient {
  name: string
  qty: string
  productId: string | null // id produk KITANI (null bila tidak tersedia di stok)
  available: boolean
}

export interface AiRecipe {
  id: string
  name: string
  desc: string
  difficulty: 'Mudah' | 'Sedang' | 'Sulit'
  durationMin: number
  ingredients: RecipeIngredient[]
  steps: string[]
}

export interface RecipeResult {
  recipes: AiRecipe[]
  cached: boolean
  generatedAt: string
}

// Bentuk mentah dari Gemini (sebelum divalidasi)
interface RawRecipe {
  name: string
  desc: string
  difficulty?: string
  durationMin?: number
  ingredients?: { name: string; qty?: string; productId?: string }[]
  steps?: string[]
}

// ————————————————————————————————————————————————————————————
// Skema JSON yang dipaksakan ke Gemini (REST → tipe huruf besar)
// ————————————————————————————————————————————————————————————
const RECIPE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      name: { type: 'STRING' },
      desc: { type: 'STRING' },
      difficulty: { type: 'STRING', enum: ['Mudah', 'Sedang', 'Sulit'] },
      durationMin: { type: 'INTEGER' },
      ingredients: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            qty: { type: 'STRING' },
            productId: { type: 'STRING' },
          },
          required: ['name', 'qty'],
        },
      },
      steps: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['name', 'desc', 'ingredients', 'steps'],
  },
}

// ————————————————————————————————————————————————————————————
// Util
// ————————————————————————————————————————————————————————————
function normalize(s?: string): string {
  if (!s) {
    console.error("normalize() menerima nilai:", s)
    return ""
  }

  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function slugify(s: string): string {
  return normalize(s).replace(/\s+/g, '-').slice(0, 60) || 'resep'
}

// hash sederhana (djb2) untuk tanda tangan komposisi stok
function signatureOf(ids: string[]): string {
  const joined = [...ids].sort().join(',')
  let h = 5381
  for (let i = 0; i < joined.length; i++) h = (h * 33) ^ joined.charCodeAt(i)
  return (h >>> 0).toString(36)
}

// Cari produk yang cocok dengan nama bahan dari model
function matchProduct(name: string, stock: StockProduct[], byNorm: Map<string, StockProduct>): StockProduct | null {
  const n = normalize(name)
  if (byNorm.has(n)) return byNorm.get(n)!
  // substring dua arah: "wortel" cocok dgn "wortel lokal kiloan", dst.
  let best: StockProduct | null = null
  for (const p of stock) {
    const pn = normalize(p.name)
    if (pn.includes(n) || n.includes(pn)) {
      if (!best || p.name.length < best.name.length) best = p
    }
  }
  return best
}

function buildPrompt(stock: StockProduct[], max: number): string {
  const daftar = stock
    .map((p) => `- id=${p.id} | nama="${p.name}" | satuan=${p.unit} | kategori=${p.category ?? '-'}`)
    .join('\n')

  return `Kamu adalah asisten kuliner untuk aplikasi marketplace hasil tani "KITANI".
Buatkan ${max} rekomendasi resep masakan rumahan khas Indonesia yang HANYA menggunakan bahan dari daftar stok yang tersedia berikut.

ATURAN WAJIB:
1. Setiap bahan pada resep HARUS berasal dari daftar di bawah. Dilarang menambah bahan utama yang tidak ada di daftar (bumbu dasar umum seperti garam/minyak boleh disebut tanpa productId).
2. Untuk setiap bahan yang berasal dari daftar, isi "productId" persis sama dengan id pada daftar.
3. Satu resep minimal memakai 2 bahan dari daftar.
4. Tulis dalam bahasa Indonesia yang natural. Langkah 3-6 poin, ringkas dan jelas.
5. "durationMin" perkiraan waktu masak dalam menit (angka).
6. Field "name" WAJIB berisi nama masakan Indonesia yang nyata dan sesuai dengan bahan yang digunakan.

Contoh nama yang benar:
- Sop Ayam Sayur
- Capcay Sayuran
- Tumis Bayam Jagung
- Tumis Daging Paprika
- Oseng Jamur Buncis
- Sayur Bening Bayam

Jangan menggunakan nama seperti:
- Resep
- Resep 1
- Resep 2
- Menu
- Menu Hari Ini
DAFTAR STOK TERSEDIA:
${daftar}

Kembalikan HANYA JSON array sesuai skema, tanpa teks lain.`
}

// ————————————————————————————————————————————————————————————
// Fungsi utama
// ————————————————————————————————————————————————————————————
export async function getRecipeRecommendations(
  opts?: { refresh?: boolean; max?: number }
): Promise<RecipeResult> {
  const max = opts?.max ?? 4
  const admin = createAdminClient()
  const today = new Date().toISOString().slice(0, 10)

  // 1) Ambil stok yang tersedia (produk aktif & stok > 0)
  const supabase = await createClient()
  const { data: products } = await supabase
    .from('products')
    .select('id, name, unit, price, categories(name)')
    .eq('is_active', true)
    .gt('stock', 0)
    .limit(60)

  const stock: StockProduct[] = (products ?? []).map((p: any) => ({
    id: p.id,
    name: p.name,
    unit: p.unit,
    price: p.price,
    category: Array.isArray(p.categories) ? p.categories[0]?.name ?? null : p.categories?.name ?? null,
  }))

  // Butuh minimal beberapa bahan supaya resep masuk akal
  if (stock.length < 3) {
    return { recipes: [], cached: false, generatedAt: new Date().toISOString() }
  }

  const signature = signatureOf(stock.map((p) => p.id))

  // 2) Cek cache harian (hemat kuota — tidak panggil AI tiap request)
  if (!opts?.refresh) {
    const { data: cache } = await admin
      .from('ai_recipe_cache')
      .select('payload, stock_signature, created_at')
      .eq('recipe_date', today)
      .maybeSingle()

    if (cache && cache.stock_signature === signature) {
      return { recipes: cache.payload as AiRecipe[], cached: true, generatedAt: cache.created_at }
    }
  }

  // 3) Panggil Gemini
  const raw = await callGeminiJSON<RawRecipe[]>(buildPrompt(stock, max), RECIPE_SCHEMA)

  // 4) Validasi & petakan bahan ke produk asli (buang resep yang mengarang bahan)
  const idSet = new Set(stock.map((p) => p.id))
  const byNorm = new Map<string, StockProduct>()
  for (const p of stock) byNorm.set(normalize(p.name), p)

  const recipes: AiRecipe[] = []
  for (const r of raw ?? []) {
    const ingredients: RecipeIngredient[] = (r.ingredients ?? []).map((ing) => {
      let productId = ing.productId && idSet.has(ing.productId) ? ing.productId : null
      if (!productId) {
        const m = matchProduct(ing.name, stock, byNorm)
        if (m) productId = m.id
      }
      return {
        name: ing.name ?? "Bahan",
        qty: ing.qty || 'secukupnya',
        productId,
        available: !!productId,
      }
    })

    // Minimal 2 bahan yang benar-benar ada di stok, kalau tidak → dibuang
    if (ingredients.filter((i) => i.available).length < 2) continue

    const diff = (['Mudah', 'Sedang', 'Sulit'] as const).includes(r.difficulty as any)
      ? (r.difficulty as AiRecipe['difficulty'])
      : 'Mudah'

    recipes.push({
      id: slugify(r.name ?? `resep-${recipes.length + 1}`),
      name: r.name ?? `Resep ${recipes.length + 1}`,
      desc: r.desc,
      difficulty: diff,
      durationMin: Number(r.durationMin) > 0 ? Number(r.durationMin) : 30,
      ingredients,
      steps: (r.steps ?? []).slice(0, 8),
    })
  }

  // 5) Simpan ke cache (upsert per tanggal)
  if (recipes.length) {
    await admin.from('ai_recipe_cache').upsert(
      {
        recipe_date: today,
        stock_signature: signature,
        payload: recipes,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'recipe_date' }
    )
  }

  return { recipes, cached: false, generatedAt: new Date().toISOString() }
}